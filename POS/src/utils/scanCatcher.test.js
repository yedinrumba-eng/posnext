// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { useDialog } from "@/composables/useDialogState"
import { createScanCatcher, isWindowOpen } from "./scanCatcher"

// Spec 073h. Real KeyboardEvents go through a real window listener in the capture phase, as in ItemsSelector.
let catcher
let calls
let clock
let nowValue
let win
let searchEl
let button
let other

const mount = (tag, attrs = {}) => {
	const el = document.createElement(tag)
	for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value)
	document.body.appendChild(el)
	return el
}

// Sends one key to `target`, `dt` ms after the previous one. Returns the event.
function press(target, key, dt = 20, init = {}) {
	clock += dt
	const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init })
	Object.defineProperty(event, "timeStamp", { value: clock })
	target.dispatchEvent(event)
	return event
}

// Types the digits of `text` into `target`, `dt` ms after the previous key and 20 ms apart; in the search box the text grows too.
function typeDigits(target, text, dt = 20) {
	const events = []
	for (const [index, ch] of [...text].entries()) {
		events.push(press(target, ch, index === 0 ? dt : 20))
		if (target === searchEl) searchEl.value += ch
	}
	return events
}

beforeEach(() => {
	document.body.innerHTML = ""
	calls = { enqueue: [], notAdded: [], empty: 0 }
	clock = 100000
	nowValue = 0
	win = { open: false }
	searchEl = mount("input", { id: "item-search" })
	button = mount("button")
	other = mount("input", { id: "other" })
	catcher = createScanCatcher({
		searchInput: () => searchEl,
		emptySearchBox: () => {
			calls.empty += 1
			searchEl.value = ""
		},
		isWindowOpen: () => win.open,
		enqueue: (code) => calls.enqueue.push(code),
		notAdded: (code) => calls.notAdded.push(code),
		now: () => nowValue,
	})
	window.addEventListener("keydown", catcher.onKeydown, true)
})

afterEach(() => {
	window.removeEventListener("keydown", catcher.onKeydown, true)
	document.body.innerHTML = ""
})

describe("scan catcher", () => {
	it("K1 focus on body: digits and Enter enter once, Enter blocked, digits not", () => {
		const digits = typeDigits(document.body, "1234")
		const enter = press(document.body, "Enter")
		expect(calls.enqueue).toEqual(["1234"])
		expect(enter.defaultPrevented).toBe(true)
		expect(digits.some((event) => event.defaultPrevented)).toBe(false)
		expect(calls.notAdded).toEqual([])
	})

	it("K2 focus on a button: the Enter does not reach the button; an Enter without digits is untouched", () => {
		const onButton = vi.fn()
		button.addEventListener("keydown", onButton)
		typeDigits(button, "1234")
		const enter = press(button, "Enter")
		expect(calls.enqueue).toEqual(["1234"])
		expect(enter.defaultPrevented).toBe(true)
		expect(onButton.mock.calls.filter(([event]) => event.key === "Enter")).toHaveLength(0)
		const lone = press(button, "Enter", 1000)
		expect(lone.defaultPrevented).toBe(false)
		expect(onButton.mock.calls.filter(([event]) => event.key === "Enter")).toHaveLength(1)
		expect(calls.enqueue).toEqual(["1234"])
	})

	it("K3 a second Enter of the same scan is blocked; after 251 ms it is untouched", () => {
		typeDigits(button, "1234")
		press(button, "Enter")
		const second = press(button, "Enter", 100)
		expect(second.defaultPrevented).toBe(true)
		expect(calls.enqueue).toEqual(["1234"])
		typeDigits(button, "5678")
		press(button, "Enter")
		const late = press(button, "Enter", 251)
		expect(late.defaultPrevented).toBe(false)
		expect(calls.enqueue).toEqual(["1234", "5678"])
	})

	it("K4 two codes keep their order and the same code twice enters twice", () => {
		typeDigits(button, "1111")
		press(button, "Enter")
		typeDigits(button, "2222")
		press(button, "Enter")
		expect(calls.enqueue).toEqual(["1111", "2222"])
		typeDigits(button, "3333")
		press(button, "Enter")
		typeDigits(button, "3333")
		press(button, "Enter")
		expect(calls.enqueue).toEqual(["1111", "2222", "3333", "3333"])
	})

	it("K5 a code typed whole in the search box is left to 073g", () => {
		const digits = typeDigits(searchEl, "1234")
		const enter = press(searchEl, "Enter")
		expect(enter.defaultPrevented).toBe(false)
		expect(digits.some((event) => event.defaultPrevented)).toBe(false)
		for (const ch of "ab12") press(searchEl, ch)
		const enterLetters = press(searchEl, "Enter")
		expect(enterLetters.defaultPrevented).toBe(false)
		expect(calls.enqueue).toEqual([])
		expect(calls.notAdded).toEqual([])
		expect(calls.empty).toBe(0)
	})

	it("K6 from the search box to a button: whole code once, box emptied at the first digit outside", () => {
		typeDigits(searchEl, "12")
		press(button, "3")
		expect(calls.empty).toBe(1)
		press(button, "4")
		expect(calls.empty).toBe(1)
		const enter = press(button, "Enter")
		expect(calls.enqueue).toEqual(["1234"])
		expect(enter.defaultPrevented).toBe(true)
		expect(calls.empty).toBe(2)

		typeDigits(searchEl, "5678")
		const enterOut = press(button, "Enter")
		expect(calls.enqueue).toEqual(["1234", "5678"])
		expect(enterOut.defaultPrevented).toBe(true)
		expect(calls.empty).toBe(3)

		typeDigits(searchEl, "9012")
		searchEl.value = ""
		const enterEmpty = press(button, "Enter")
		expect(enterEmpty.defaultPrevented).toBe(true)
		expect(calls.enqueue).toEqual(["1234", "5678"])
	})

	it("K7 from a button to the search box: whole code once and the Enter does not reach the input", () => {
		const onInput = vi.fn()
		searchEl.addEventListener("keydown", onInput)
		typeDigits(button, "12")
		typeDigits(searchEl, "34")
		const enter = press(searchEl, "Enter")
		expect(calls.enqueue).toEqual(["1234"])
		expect(enter.defaultPrevented).toBe(true)
		expect(onInput.mock.calls.filter(([event]) => event.key === "Enter")).toHaveLength(0)
		expect(calls.empty).toBe(1)
	})

	it("K8 other fields keep their keys untouched", () => {
		const textarea = mount("textarea")
		const select = mount("select")
		const editable = mount("div", { contenteditable: "true" })
		for (const target of [other, textarea, select, editable]) {
			const events = [...typeDigits(target, "1234"), press(target, "Enter")]
			expect(events.some((event) => event.defaultPrevented)).toBe(false)
		}
		expect(calls.enqueue).toEqual([])
		expect(calls.notAdded).toEqual([])
		const locked = mount("div", { contenteditable: "false" })
		typeDigits(locked, "1234")
		const enter = press(locked, "Enter")
		expect(enter.defaultPrevented).toBe(true)
		expect(calls.enqueue).toEqual(["1234"])
	})

	it("K9 250 ms joins, 251 ms cuts, and a cut burst goes to notAdded; the event time decides, not now()", () => {
		typeDigits(button, "12")
		typeDigits(button, "34", 250)
		press(button, "Enter")
		expect(calls.enqueue).toEqual(["1234"])

		typeDigits(button, "12", 1000)
		typeDigits(button, "34", 251)
		press(button, "Enter")
		expect(calls.enqueue).toEqual(["1234", "34"])
		expect(calls.notAdded).toEqual([])

		typeDigits(button, "1234", 1000)
		press(button, "5", 251)
		expect(calls.notAdded).toEqual(["1234"])
		press(button, "Enter")
		expect(calls.enqueue).toEqual(["1234", "34", "5"])

		typeDigits(button, "12", 1000)
		nowValue += 100000
		typeDigits(button, "34")
		nowValue += 100000
		press(button, "Enter")
		expect(calls.enqueue.at(-1)).toBe("1234")
	})

	it("K10 rule 1 keys do not count, rule 5 keys dirty the run", () => {
		typeDigits(button, "12")
		const ignored = [
			press(button, "9", 20, { isComposing: true }),
			press(button, "9", 20, { keyCode: 229 }),
			press(button, "9", 20, { ctrlKey: true }),
			press(button, "9", 20, { altKey: true }),
			press(button, "9", 20, { metaKey: true }),
			press(button, "9", 20, { repeat: true }),
			press(button, "Shift", 20),
			press(button, "CapsLock", 20),
			press(button, "NumLock", 20),
		]
		typeDigits(button, "34")
		const enter = press(button, "Enter")
		expect(ignored.some((event) => event.defaultPrevented)).toBe(false)
		expect(calls.enqueue).toEqual(["1234"])
		expect(enter.defaultPrevented).toBe(true)

		typeDigits(button, "12", 1000)
		const letter = press(button, "a")
		typeDigits(button, "34")
		const enterDirty = press(button, "Enter")
		expect(letter.defaultPrevented).toBe(false)
		expect(enterDirty.defaultPrevented).toBe(false)
		expect(calls.enqueue).toEqual(["1234"])

		typeDigits(button, "1234", 1000)
		press(button, "x")
		expect(calls.notAdded).toEqual(["1234"])
	})

	it("K11 with a window open and the focus on a button, a burst is swallowed and shown", () => {
		win.open = true
		const onButton = vi.fn()
		button.addEventListener("keydown", onButton)
		typeDigits(button, "1234")
		const enter = press(button, "Enter")
		expect(enter.defaultPrevented).toBe(true)
		expect(calls.notAdded).toEqual(["1234"])
		expect(calls.enqueue).toEqual([])
		expect(onButton.mock.calls.filter(([event]) => event.key === "Enter")).toHaveLength(0)

		typeDigits(button, "12", 1000)
		typeDigits(button, "34", 101)
		expect(press(button, "Enter").defaultPrevented).toBe(false)

		typeDigits(button, "123", 1000)
		expect(press(button, "Enter").defaultPrevented).toBe(false)

		expect(press(button, "Enter", 1000).defaultPrevented).toBe(false)

		typeDigits(button, "1234", 1000)
		expect(press(button, "Enter", 101).defaultPrevented).toBe(false)
		expect(calls.notAdded).toEqual(["1234"])

		typeDigits(searchEl, "5678", 1000)
		expect(press(button, "Enter").defaultPrevented).toBe(true)
		expect(calls.notAdded).toEqual(["1234", "5678"])
		expect(calls.empty).toBe(1)
		expect(calls.enqueue).toEqual([])
	})

	it("K12 with a window open and the focus on its input, the input gets its keys", () => {
		win.open = true
		const events = [...typeDigits(other, "1234"), press(other, "Enter")]
		expect(events.some((event) => event.defaultPrevented)).toBe(false)
		expect(calls.notAdded).toEqual([])
		expect(calls.enqueue).toEqual([])
	})

	it("K13 unfinished covers every branch", () => {
		expect(catcher.unfinished()).toBe(false)

		typeDigits(button, "12")
		press(button, "a")
		expect(catcher.unfinished()).toBe(false)

		typeDigits(searchEl, "1234", 1000)
		searchEl.value = ""
		expect(catcher.unfinished()).toBe(false)
		expect(calls.notAdded).toEqual([])

		nowValue = 5000
		typeDigits(button, "12", 1000)
		expect(catcher.unfinished()).toBe(true)
		nowValue = 6000
		expect(catcher.unfinished()).toBe(true)
		nowValue = 6001
		expect(catcher.unfinished()).toBe(false)
		expect(calls.notAdded).toEqual([])
		expect(catcher.unfinished()).toBe(false)

		nowValue = 10000
		typeDigits(searchEl, "1234", 1000)
		expect(catcher.unfinished()).toBe(true)
		expect(calls.notAdded).toEqual([])
		nowValue = 12000
		expect(catcher.unfinished()).toBe(true)
		expect(calls.notAdded).toEqual(["1234"])
		expect(calls.empty).toBe(1)
		expect(searchEl.value).toBe("")
		expect(catcher.unfinished()).toBe(false)
	})

	it("K14 isWindowOpen: dialog flag, full-screen layer and open dialog yes; toast, menu and install banner no", () => {
		expect(isWindowOpen()).toBe(false)
		const flag = useDialog("k14")
		flag.open()
		expect(isWindowOpen()).toBe(true)
		flag.close()
		expect(isWindowOpen()).toBe(false)

		const layer = mount("div", { class: "fixed inset-0 bg-black" })
		expect(isWindowOpen()).toBe(true)
		layer.remove()
		const dialog = mount("div", { role: "dialog", "data-state": "open" })
		expect(isWindowOpen()).toBe(true)
		dialog.remove()

		mount("div", { class: "fixed top-4 end-4 z-50", role: "status" })
		mount("div", { role: "menu", "data-state": "open" })
		mount("div", { role: "dialog", class: "fixed bottom-0 start-0" })
		expect(isWindowOpen()).toBe(false)
	})
})
