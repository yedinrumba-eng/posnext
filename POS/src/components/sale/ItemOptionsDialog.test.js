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

import ItemOptionsDialog from "./ItemOptionsDialog.vue"

enableAutoUnmount(afterEach)
const tr = (text, values) => (values ? text.replace(/{(\d+)}/g, (_, n) => values[n]) : text)
globalThis.__ = tr

// Spec 083b. The window of dish options: one step per group, one tap per choice.
const ITEM = { item_code: "DISH-A", item_name: "Dish A" }
const GROUPS = [
	{
		id: "meat-1",
		label: "Meat 1",
		alt_label: "Alt Meat 1",
		family: "Meat",
		choices: [
			{ id: "beef", label: "Beef", alt_label: "Alt Beef" },
			{ id: "chicken", label: "Chicken", alt_label: "Alt Chicken" },
		],
	},
	{
		id: "meat-2",
		label: "Meat 2",
		alt_label: "Alt Meat 2",
		family: "Meat",
		choices: [
			{ id: "beef", label: "Beef", alt_label: "Alt Beef" },
			{ id: "chicken", label: "Chicken", alt_label: "Alt Chicken" },
		],
	},
	{
		id: "side",
		label: "Side",
		alt_label: "Alt Side",
		family: "Side",
		choices: [
			{ id: "rice", label: "Rice", alt_label: "Alt Rice" },
			{ id: "beans", label: "Beans", alt_label: "Alt Beans" },
		],
	},
]

const mountDialog = (props = {}) =>
	mount(ItemOptionsDialog, {
		props: { modelValue: true, item: ITEM, groups: GROUPS, ...props },
		global: { mocks: { __: tr } },
	})

const FIXED = new Set(["Back", "Cancel"])
const choiceButton = (w, label) =>
	w.findAll("button").find((b) => !FIXED.has(b.text()) && b.text().startsWith(label))
const fixedButton = (w, label) => w.findAll("button").find((b) => b.text() === label)

// The guard drops taps closer than 250 ms: every helper tap lets the clock pass first.
async function tap(w, label) {
	vi.advanceTimersByTime(300)
	const button = choiceButton(w, label)
	expect(button, `choice button ${label}`).toBeDefined()
	await button.trigger("click")
}

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"] })
	vi.setSystemTime(new Date("2026-12-14T12:00:00Z"))
})

afterEach(() => {
	vi.useRealTimers()
})

describe("ItemOptionsDialog", () => {
	it("G1: three taps give one confirm with the three, and none before the last", async () => {
		const w = mountDialog()
		expect(w.text()).toContain("Dish A")
		expect(w.text()).toContain("Step 1 of 3")
		expect(w.text()).toContain("Meat 1")
		expect(w.text()).toContain("Alt Meat 1")

		await tap(w, "Beef")
		expect(w.emitted("confirm")).toBeUndefined()
		expect(w.text()).toContain("Step 2 of 3")
		expect(w.text()).toContain("Meat 2")

		await tap(w, "Chicken")
		expect(w.emitted("confirm")).toBeUndefined()
		expect(w.text()).toContain("Step 3 of 3")

		await tap(w, "Rice")
		expect(w.emitted("confirm")).toEqual([[{ "meat-1": "beef", "meat-2": "chicken", side: "rice" }]])
		const updates = w.emitted("update:modelValue")
		expect(updates.at(-1)).toEqual([false])
	})

	it("G2: Back goes one step and drops its pick, Cancel closes without confirm", async () => {
		const w = mountDialog()
		// step 1: nothing to go back to
		expect(fixedButton(w, "Back").attributes("disabled")).toBeDefined()

		await tap(w, "Beef")
		expect(w.text()).toContain("Step 2 of 3")
		expect(fixedButton(w, "Back").attributes("disabled")).toBeUndefined()
		vi.advanceTimersByTime(300)
		await fixedButton(w, "Back").trigger("click")
		expect(w.text()).toContain("Step 1 of 3")
		expect(fixedButton(w, "Back").attributes("disabled")).toBeDefined()

		// the second try wins: Chicken, then Beef, then Rice
		await tap(w, "Chicken")
		await tap(w, "Beef")
		await tap(w, "Rice")
		expect(w.emitted("confirm")).toEqual([[{ "meat-1": "chicken", "meat-2": "beef", side: "rice" }]])

		const other = mountDialog()
		await tap(other, "Beef")
		vi.advanceTimersByTime(300)
		await fixedButton(other, "Cancel").trigger("click")
		expect(other.emitted("confirm")).toBeUndefined()
		expect(other.emitted("update:modelValue").at(-1)).toEqual([false])
	})

	it("G3: the same choice can be taken twice", async () => {
		const w = mountDialog()
		await tap(w, "Beef")
		const again = choiceButton(w, "Beef")
		expect(again).toBeDefined()
		expect(again.attributes("disabled")).toBeUndefined()
		await tap(w, "Beef")
		await tap(w, "Beans")
		expect(w.emitted("confirm")).toEqual([[{ "meat-1": "beef", "meat-2": "beef", side: "beans" }]])
	})

	it("G4: opening again starts empty at step 1, and an alt_label equal to the label is not repeated", async () => {
		const w = mountDialog()
		await tap(w, "Beef")
		expect(w.text()).toContain("Step 2 of 3")

		await w.setProps({ modelValue: false })
		await w.setProps({ modelValue: true })
		expect(w.text()).toContain("Step 1 of 3")
		expect(w.text()).toContain("Meat 1")

		await tap(w, "Chicken")
		await tap(w, "Chicken")
		await tap(w, "Beans")
		expect(w.emitted("confirm")).toEqual([[{ "meat-1": "chicken", "meat-2": "chicken", side: "beans" }]])

		const same = mountDialog({
			groups: [
				{
					id: "side",
					label: "Side",
					alt_label: "Alt Side",
					family: "Side",
					choices: [
						{ id: "rice", label: "Rice", alt_label: "Rice" },
						{ id: "beans", label: "Beans", alt_label: "Alt Beans" },
					],
				},
			],
		})
		const rice = choiceButton(same, "Rice")
		expect(rice.text().split("Rice").length - 1).toBe(1)
		const beans = choiceButton(same, "Beans")
		expect(beans.text()).toContain("Alt Beans")
	})

	it("G5: a second tap within 250 ms does not count", async () => {
		const w = mountDialog()
		vi.advanceTimersByTime(300)
		await choiceButton(w, "Beef").trigger("click")
		expect(w.text()).toContain("Step 2 of 3")

		// a double tap lands on the same place of the next step: it must not pick the second meat
		vi.advanceTimersByTime(100)
		await choiceButton(w, "Chicken").trigger("click")
		expect(w.text()).toContain("Step 2 of 3")
		expect(w.emitted("confirm")).toBeUndefined()

		await tap(w, "Chicken")
		expect(w.text()).toContain("Step 3 of 3")

		// and a double tap on the last step confirms once
		vi.advanceTimersByTime(300)
		await choiceButton(w, "Rice").trigger("click")
		vi.advanceTimersByTime(50)
		const last = choiceButton(w, "Beans")
		if (last) await last.trigger("click")
		expect(w.emitted("confirm")).toEqual([[{ "meat-1": "beef", "meat-2": "chicken", side: "rice" }]])
	})

	it("G6: a tap within 250 ms of opening does not count", async () => {
		const w = mountDialog({ modelValue: false })
		await w.setProps({ modelValue: true })
		expect(w.text()).toContain("Step 1 of 3")

		vi.advanceTimersByTime(100)
		await choiceButton(w, "Beef").trigger("click")
		expect(w.text()).toContain("Step 1 of 3")
		expect(w.emitted("confirm")).toBeUndefined()

		await tap(w, "Beef")
		expect(w.text()).toContain("Step 2 of 3")
	})

	it("G7: after the last choice closes the window, a layer takes the taps for 400 ms", async () => {
		vi.useRealTimers()
		vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] })
		const shield = () => document.body.querySelector('[data-test="options-shield"]')

		const w = mountDialog()
		await tap(w, "Beef")
		await tap(w, "Chicken")
		await tap(w, "Rice")
		expect(w.emitted("update:modelValue").at(-1)).toEqual([false])
		expect(shield()).toBeNull()

		await w.setProps({ modelValue: false })
		expect(shield()).not.toBeNull()

		vi.advanceTimersByTime(399)
		await nextTick()
		expect(shield()).not.toBeNull()

		vi.advanceTimersByTime(1)
		await nextTick()
		expect(shield()).toBeNull()
	})

	it("G8: a tap outside the window does not close it", () => {
		const w = mountDialog()
		expect(w.find(".dialog").attributes("disable-outside-click-to-close")).toBe("true")
	})

	it("G9: Cancel and Back share the 250 ms guard with the choices", async () => {
		const w = mountDialog()
		await tap(w, "Beef")
		// a double tap that lands on Cancel right after a pick does not close the window
		vi.advanceTimersByTime(100)
		await fixedButton(w, "Cancel").trigger("click")
		expect(w.emitted("update:modelValue")).toBeUndefined()
		// the same Cancel after 300 ms does
		vi.advanceTimersByTime(300)
		await fixedButton(w, "Cancel").trigger("click")
		expect(w.emitted("update:modelValue").at(-1)).toEqual([false])

		const other = mountDialog()
		await tap(other, "Beef")
		vi.advanceTimersByTime(300)
		await fixedButton(other, "Back").trigger("click")
		expect(other.text()).toContain("Step 1 of 3")
		// a choice within 250 ms of Back does not count
		vi.advanceTimersByTime(100)
		await choiceButton(other, "Chicken").trigger("click")
		expect(other.text()).toContain("Step 1 of 3")
		// after 300 ms it does
		await tap(other, "Chicken")
		expect(other.text()).toContain("Step 2 of 3")
		// and Back right after a pick is ignored too
		vi.advanceTimersByTime(100)
		await fixedButton(other, "Back").trigger("click")
		expect(other.text()).toContain("Step 2 of 3")
	})

	it("G10: the grid has the same height variables in every step and the shield avoids inset-0", async () => {
		const many = Array.from({ length: 10 }, (_, i) => ({ id: `c${i}`, label: `Choice ${i}`, alt_label: "" }))
		const few = many.slice(0, 3)
		const groups = [
			{ id: "big", label: "Big", alt_label: "", family: "Big", choices: many },
			{ id: "small", label: "Small", alt_label: "", family: "Small", choices: few },
		]
		const w = mountDialog({ groups })
		const vars = () => {
			const style = w.get('[data-test="options-grid"]').element.style
			return [style.getPropertyValue("--rows-2"), style.getPropertyValue("--rows-3")]
		}
		// 10 choices: 5 rows of 2, 4 rows of 3
		expect(vars()).toEqual(["5", "4"])
		await tap(w, "Choice 0")
		expect(w.text()).toContain("Step 2 of 2")
		expect(vars()).toEqual(["5", "4"])

		vi.useRealTimers()
		vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] })
		const shield = () => document.body.querySelector('[data-test="options-shield"]')
		await w.setProps({ modelValue: false })
		expect(shield()).not.toBeNull()
		expect(shield().classList.contains("inset-0")).toBe(false)
	})
})
