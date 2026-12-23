// @vitest-environment jsdom
import { enableAutoUnmount, mount } from "@vue/test-utils"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { nextTick } from "vue"

vi.mock("frappe-ui", () => ({
	Dialog: {
		props: ["modelValue", "options"],
		template:
			'<div v-if="modelValue" class="dialog"><h2>{{ options && options.title }}</h2><slot name="body-content" /></div>',
	},
	Button: {
		props: ["variant", "disabled"],
		template: '<button type="button" :disabled="disabled"><slot /></button>',
	},
}))

import QuickItemDialog from "./QuickItemDialog.vue"

enableAutoUnmount(afterEach)
const tr = (text, values) => (values ? text.replace(/{(\d+)}/g, (_, n) => values[n]) : text)
globalThis.__ = tr

// Spec 086b. The window that adds a missing product: nothing the scanner types can end up saved.
const PROPS = {
	modelValue: true,
	mode: "form",
	code: "999999999994",
	groups: ["Group A", "Group B"],
	maxPriceCents: 5000,
	uom: "Nos",
	currency: "USD",
}

const mountDialog = (props = {}) =>
	mount(QuickItemDialog, { props: { ...PROPS, ...props }, global: { mocks: { __: tr } } })

const button = (w, label) => w.findAll("button").find((b) => b.text() === label)
const saveButton = (w) => button(w, "Save and add to cart")
const nameInput = (w) => w.get('[data-test="quick-name"]')
const price = (w) => w.get('[data-test="quick-price"]').text()

async function tapKeys(w, ...keys) {
	for (const key of keys) await button(w, key).trigger("click")
}

// One key on the name field, with the time the browser would give it.
async function press(input, key, timeStamp) {
	vi.advanceTimersByTime(10)
	const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })
	Object.defineProperty(event, "timeStamp", { value: timeStamp })
	input.element.dispatchEvent(event)
	if (!event.defaultPrevented && key.length === 1) {
		input.element.value += key
		input.element.dispatchEvent(new Event("input"))
	}
	await nextTick()
	return event
}

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"] })
	vi.setSystemTime(new Date("2026-12-22T12:00:00Z"))
})

afterEach(() => {
	vi.useRealTimers()
})

describe("QuickItemDialog", () => {
	it("D1 Save is blocked until there is a name, a category and a price", async () => {
		const w = mountDialog()
		expect(w.text()).toContain("999999999994")
		expect(saveButton(w).attributes("disabled")).toBeDefined()
		await nameInput(w).setValue("Test soda")
		expect(saveButton(w).attributes("disabled")).toBeDefined()
		await button(w, "Group A").trigger("click")
		expect(saveButton(w).attributes("disabled")).toBeDefined()
		await tapKeys(w, "1", "2", "9")
		expect(price(w)).toContain("1.29")
		expect(saveButton(w).attributes("disabled")).toBeUndefined()

		// nothing is saved in the first 250 ms
		vi.advanceTimersByTime(100)
		await saveButton(w).trigger("click")
		expect(w.emitted("save")).toBeUndefined()
		vi.advanceTimersByTime(200)
		await saveButton(w).trigger("click")
		expect(w.emitted("save")).toEqual([[{ name: "Test soda", group: "Group A", cents: 129 }]])

		await w.setProps({ saving: true })
		expect(saveButton(w).attributes("disabled")).toBeDefined()
		expect(w.findAll("button").every((b) => b.attributes("type") === "button")).toBe(true)
	})

	it("D2 price mode shows the product and its unit, without name or categories", async () => {
		const w = mountDialog({ mode: "price", item: { item_code: "A", item_name: "Old product", uom: "Box" } })
		expect(w.text()).toContain("Old product")
		expect(w.text()).toContain("Price per Box")
		expect(w.find('[data-test="quick-name"]').exists()).toBe(false)
		expect(button(w, "Group A")).toBeUndefined()
		expect(saveButton(w).attributes("disabled")).toBeDefined()
		await tapKeys(w, "5", "0")
		vi.advanceTimersByTime(300)
		await saveButton(w).trigger("click")
		expect(w.emitted("save")).toEqual([[{ name: "", group: "", cents: 50 }]])
	})

	it("D3 a scan with the cursor in the name leaves the name as it was and saves nothing", async () => {
		const w = mountDialog()
		const input = nameInput(w)
		await input.setValue("Coca ")
		await button(w, "Group A").trigger("click")
		await tapKeys(w, "9", "9")
		vi.advanceTimersByTime(300)
		const code = "0041331024808"
		for (let i = 0; i < code.length; i++) await press(input, code[i], 1000 + i * 10)
		const enter = await press(input, "Enter", 1000 + code.length * 10)
		expect(input.element.value).toBe("Coca ")
		expect(enter.defaultPrevented).toBe(true)
		expect(w.emitted("save")).toBeUndefined()
		expect(price(w)).toContain("0.99")
	})

	it("D4 digit keys and Enter do not change the price or save", async () => {
		const w = mountDialog()
		await nameInput(w).setValue("Test soda")
		await button(w, "Group B").trigger("click")
		await tapKeys(w, "2", "5")
		vi.advanceTimersByTime(300)
		const target = saveButton(w)
		for (const key of ["0", "4", "1", "3"]) await target.trigger("keydown", { key })
		vi.advanceTimersByTime(10)
		const event = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })
		target.element.dispatchEvent(event)
		await nextTick()
		expect(event.defaultPrevented).toBe(true)
		expect(price(w)).toContain("0.25")
		expect(w.emitted("save")).toBeUndefined()
	})

	it("D5 an error keeps what was written, and opening again starts empty", async () => {
		const w = mountDialog()
		await nameInput(w).setValue("Test soda")
		await button(w, "Group A").trigger("click")
		await tapKeys(w, "3", "0", "0")
		await w.setProps({ errorText: "Could not reach the server. Try again." })
		expect(w.text()).toContain("Could not reach the server. Try again.")
		expect(nameInput(w).element.value).toBe("Test soda")
		expect(price(w)).toContain("3.00")
		expect(saveButton(w).attributes("disabled")).toBeUndefined()

		await w.setProps({ modelValue: false })
		await w.setProps({ modelValue: true, errorText: "" })
		expect(nameInput(w).element.value).toBe("")
		expect(price(w)).toContain("0.00")
		expect(saveButton(w).attributes("disabled")).toBeDefined()
	})

	it("D6 there is no size box without sizeMax, or in price mode", () => {
		const item = { item_code: "A", item_name: "Old product", uom: "Box" }
		for (const props of [{}, { sizeMax: 0 }, { mode: "price", item, sizeMax: 40 }]) {
			const w = mountDialog(props)
			expect(w.find('[data-test="quick-size"]').exists()).toBe(false)
		}
	})

	it("D7 the size is optional, is sent trimmed and is empty when opened again", async () => {
		const w = mountDialog({ sizeMax: 40 })
		const size = () => w.get('[data-test="quick-size"]')
		expect(size().attributes("maxlength")).toBe("40")
		expect(size().attributes("tabindex")).toBe("-1")

		await nameInput(w).setValue("Test soda")
		await button(w, "Group A").trigger("click")
		await tapKeys(w, "1", "2", "9")
		expect(saveButton(w).attributes("disabled")).toBeUndefined()
		vi.advanceTimersByTime(300)
		await saveButton(w).trigger("click")
		expect(w.emitted("save")).toHaveLength(1)
		expect(w.emitted("save")[0][0]).not.toHaveProperty("size")

		await size().setValue(" 12 oz ")
		await saveButton(w).trigger("click")
		expect(w.emitted("save")[1]).toEqual([{ name: "Test soda", size: "12 oz", group: "Group A", cents: 129 }])

		await w.setProps({ errorText: "Write a valid size, or leave it empty." })
		expect(size().element.value).toBe(" 12 oz ")
		expect(nameInput(w).element.value).toBe("Test soda")

		await w.setProps({ modelValue: false })
		await w.setProps({ modelValue: true, errorText: "" })
		expect(size().element.value).toBe("")
	})

	it("D8 a scan with the cursor in the size leaves it as it was and saves nothing", async () => {
		const w = mountDialog({ sizeMax: 40 })
		await nameInput(w).setValue("Coca ")
		const input = w.get('[data-test="quick-size"]')
		await input.setValue("12 ")
		await button(w, "Group A").trigger("click")
		await tapKeys(w, "9", "9")
		vi.advanceTimersByTime(300)
		const code = "0041331024808"
		for (let i = 0; i < code.length; i++) await press(input, code[i], 1000 + i * 10)
		const enter = await press(input, "Enter", 1000 + code.length * 10)
		expect(input.element.value).toBe("12 ")
		expect(nameInput(w).element.value).toBe("Coca ")
		expect(enter.defaultPrevented).toBe(true)
		expect(w.emitted("save")).toBeUndefined()
		expect(price(w)).toContain("0.99")
	})

	const NOTICE = "Suggested. Compare with the label."
	const SUGGESTION = { name: "Test Soda", size: "12 oz" }
	const notice = (w) => w.find('[data-test="quick-suggested"]')

	it("D9 a suggestion fills the empty boxes with a notice, and opening again starts clean", async () => {
		const w = mountDialog({ sizeMax: 40, suggestion: null })
		const size = () => w.get('[data-test="quick-size"]')
		expect(notice(w).exists()).toBe(false)

		await w.setProps({ suggestion: { ...SUGGESTION } })
		expect(nameInput(w).element.value).toBe("Test Soda")
		expect(size().element.value).toBe("12 oz")
		expect(notice(w).text()).toBe(NOTICE)

		await w.setProps({ modelValue: false })
		await w.setProps({ modelValue: true, suggestion: null })
		expect(nameInput(w).element.value).toBe("")
		expect(size().element.value).toBe("")
		expect(notice(w).exists()).toBe(false)

		// without a size box only the name is filled, and no size is saved
		const plain = mountDialog({ suggestion: null })
		await plain.setProps({ suggestion: { ...SUGGESTION } })
		expect(nameInput(plain).element.value).toBe("Test Soda")
		expect(plain.find('[data-test="quick-size"]').exists()).toBe(false)
		expect(notice(plain).text()).toBe(NOTICE)
		await button(plain, "Group A").trigger("click")
		await tapKeys(plain, "1", "2", "9")
		vi.advanceTimersByTime(300)
		await saveButton(plain).trigger("click")
		expect(plain.emitted("save")).toEqual([[{ name: "Test Soda", group: "Group A", cents: 129 }]])
		expect(plain.emitted("save")[0][0]).not.toHaveProperty("size")
	})

	it("D10 with something already written in a box, a suggestion touches nothing", async () => {
		for (const [box, typed] of [
			["quick-name", "Coca "],
			["quick-size", "2 L"],
		]) {
			const w = mountDialog({ sizeMax: 40, suggestion: null })
			await w.get(`[data-test="${box}"]`).setValue(typed)
			await w.setProps({ suggestion: { ...SUGGESTION } })
			expect(nameInput(w).element.value).toBe(box === "quick-name" ? typed : "")
			expect(w.get('[data-test="quick-size"]').element.value).toBe(box === "quick-size" ? typed : "")
			expect(notice(w).exists()).toBe(false)
		}
	})
})
