// @vitest-environment jsdom
import { readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { enableAutoUnmount, mount } from "@vue/test-utils"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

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

// Spec 085b. The last step of the window: extras with their price and a place for the detail.
const SOURCE = resolve(dirname(fileURLToPath(import.meta.url)), "ItemOptionsDialog.vue")
const ITEM = { item_code: "DISH-A", item_name: "Dish A" }
const SIDE = {
	id: "side",
	label: "Side",
	alt_label: "",
	family: "Side",
	choices: [
		{ id: "rice", label: "Rice", alt_label: "" },
		{ id: "beans", label: "Beans", alt_label: "" },
	],
}
const EXTRAS = [
	{ code: "EXTRA-A", name: "Extra A", price: 2 },
	{ code: "EXTRA-B", name: "Extra B", price: 1.5 },
]
const DETAILS = [
	{ label: "Toasted", alt_label: "" },
	{ label: "No onion", alt_label: "" },
]
const LAST_STEP = { extras: EXTRAS, details: DETAILS }
const NOTHING = { extras: [], details: [], typed: "" }

const mountDialog = (props = {}) =>
	mount(ItemOptionsDialog, {
		props: { modelValue: true, item: ITEM, groups: [], lastStep: LAST_STEP, initial: null, ...props },
		global: { mocks: { __: tr } },
	})

const main = (w) => w.find('[data-test="options-done"]')
const fixedButton = (w, label) => w.findAll("button").find((b) => b.text() === label)
// A choice, extra or detail button (never the three of the footer)
const option = (w, label) =>
	w
		.findAll("button")
		.find(
			(b) =>
				b.attributes("data-test") !== "options-done" &&
				!["Back", "Cancel"].includes(b.text()) &&
				b.text().includes(label),
		)
const marked = (w, label) => option(w, label).attributes("aria-pressed") === "true"

// The guard drops taps closer than 250 ms: every helper tap lets the clock pass first.
async function press(button) {
	vi.advanceTimersByTime(300)
	await button.trigger("click")
}
async function tap(w, label) {
	const button = option(w, label)
	expect(button, `button ${label}`).toBeDefined()
	await press(button)
}

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"] })
	vi.setSystemTime(new Date("2026-12-14T12:00:00Z"))
})

afterEach(() => {
	vi.useRealTimers()
})

describe("ItemOptionsDialog: extras and details", () => {
	it("D1: without groups, one tap on No extras confirms nothing", async () => {
		const w = mountDialog({ lastStep: { extras: EXTRAS, details: null } })
		expect(w.text()).toContain("Dish A")
		expect(w.text()).toContain("Extras and details")
		expect(option(w, "Extra A").text()).toContain("2.00")
		expect(option(w, "Extra B").text()).toContain("1.50")
		expect(w.find("input").exists()).toBe(false)
		expect(main(w).text()).toBe("No extras")

		await press(main(w))
		expect(w.emitted("confirm")).toEqual([[{}, NOTHING]])
		expect(w.emitted("update:modelValue").at(-1)).toEqual([false])

		// a dish with details only
		const details = mountDialog({ lastStep: { extras: [], details: DETAILS } })
		expect(main(details).text()).toBe("No details")
		expect(details.find("input").exists()).toBe(true)
		expect(details.html()).toContain("Details (no names or phone numbers)")
	})

	it("D2: two extras and one detail give one confirm, with the sum on screen", async () => {
		// not the default currency: the prices and the sum follow the one of the register
		const w = mountDialog({ currency: "EUR" })
		expect(w.text()).not.toMatch(/Extras: /)
		expect(option(w, "Extra A").text()).toContain("€ 2.00")
		expect(option(w, "Extra B").text()).toContain("€ 1.50")

		await tap(w, "Extra A")
		expect(marked(w, "Extra A")).toBe(true)
		expect(marked(w, "Extra B")).toBe(false)
		expect(main(w).text()).toBe("Done")
		await tap(w, "Extra B")
		await tap(w, "Toasted")
		expect(marked(w, "Toasted")).toBe(true)
		expect(w.text()).toContain("Extras: € 3.50")
		expect(w.emitted("confirm")).toBeUndefined()

		// a second tap takes the mark away
		await tap(w, "Extra B")
		expect(marked(w, "Extra B")).toBe(false)
		expect(w.text()).toContain("Extras: € 2.00")
		await tap(w, "Extra B")

		await press(main(w))
		expect(w.emitted("confirm")).toEqual([
			[{}, { extras: ["EXTRA-A", "EXTRA-B"], details: ["Toasted"], typed: "" }],
		])
	})

	it("D3: the choice comes first and the main button waits for the last step", async () => {
		const w = mountDialog({ groups: [SIDE] })
		expect(w.text()).toContain("Step 1 of 2")
		expect(option(w, "Extra A")).toBeUndefined()

		// its place is kept, but it cannot be tapped
		const reserved = main(w)
		expect(reserved.exists()).toBe(true)
		expect(
			reserved.attributes("disabled") !== undefined || reserved.classes().includes("invisible"),
		).toBe(true)
		await press(reserved)
		expect(w.emitted("confirm")).toBeUndefined()

		await tap(w, "Rice")
		expect(w.emitted("confirm")).toBeUndefined()
		expect(w.text()).toContain("Step 2 of 2")
		expect(w.text()).toContain("Extras and details")

		await tap(w, "Extra A")
		await press(main(w))
		expect(w.emitted("confirm")).toEqual([
			[{ side: "rice" }, { extras: ["EXTRA-A"], details: [], typed: "" }],
		])
	})

	it("D4: going back keeps what was marked and typed", async () => {
		const w = mountDialog({ groups: [SIDE] })
		await tap(w, "Rice")
		await tap(w, "Extra A")
		await tap(w, "Toasted")
		await w.find("input").setValue("crispy")

		await press(fixedButton(w, "Back"))
		expect(w.text()).toContain("Step 1 of 2")
		await tap(w, "Beans")
		expect(marked(w, "Extra A")).toBe(true)
		expect(marked(w, "Toasted")).toBe(true)
		expect(w.find("input").element.value).toBe("crispy")

		await press(main(w))
		expect(w.emitted("confirm")).toEqual([
			[{ side: "beans" }, { extras: ["EXTRA-A"], details: ["Toasted"], typed: "crispy" }],
		])
	})

	it("D5: a second tap within 250 ms does not count", async () => {
		const w = mountDialog()
		await tap(w, "Extra A")
		// the double tap does not unmark it, nor reach another button
		vi.advanceTimersByTime(100)
		await option(w, "Extra A").trigger("click")
		expect(marked(w, "Extra A")).toBe(true)
		await option(w, "Extra B").trigger("click")
		expect(marked(w, "Extra B")).toBe(false)
		await main(w).trigger("click")
		expect(w.emitted("confirm")).toBeUndefined()
		await fixedButton(w, "Cancel").trigger("click")
		expect(w.emitted("update:modelValue")).toBeUndefined()

		await press(main(w))
		vi.advanceTimersByTime(50)
		await main(w).trigger("click")
		expect(w.emitted("confirm")).toHaveLength(1)

		// the last choice followed by a double tap does not skip the last step
		const other = mountDialog({ groups: [SIDE] })
		await tap(other, "Rice")
		vi.advanceTimersByTime(100)
		await main(other).trigger("click")
		expect(other.emitted("confirm")).toBeUndefined()
	})

	it("D6: the window opens with what initial brings", async () => {
		const initial = { extras: ["EXTRA-B"], details: ["Toasted"], typed: "crispy" }
		const w = mountDialog({ modelValue: false, initial })
		await w.setProps({ modelValue: true })
		expect(marked(w, "Extra B")).toBe(true)
		expect(marked(w, "Extra A")).toBe(false)
		expect(marked(w, "Toasted")).toBe(true)
		expect(marked(w, "No onion")).toBe(false)
		expect(w.find("input").element.value).toBe("crispy")
		expect(main(w).text()).toBe("Done")
		expect(w.text()).toMatch(/Extras: [^0-9]*1\.50/)

		await press(main(w))
		expect(w.emitted("confirm")).toEqual([[{}, initial]])

		// the next opening without initial starts clean
		await w.setProps({ modelValue: false, initial: null })
		await w.setProps({ modelValue: true })
		expect(marked(w, "Extra B")).toBe(false)
		expect(w.find("input").element.value).toBe("")
		expect(main(w).text()).toBe("No extras")
	})

	it("D7: the typed text has a limit and Enter does nothing", async () => {
		const w = mountDialog()
		const input = () => w.find("input")
		await input().setValue("a".repeat(200))
		expect(input().element.value).toHaveLength(80)

		await input().trigger("keydown", { key: "Enter" })
		await input().trigger("keyup", { key: "Enter" })
		expect(w.emitted("confirm")).toBeUndefined()
		expect(w.emitted("update:modelValue")).toBeUndefined()

		await press(main(w))
		expect(w.emitted("confirm")[0][1].typed).toBe("a".repeat(80))

		// a marked detail takes room from the text
		const marking = mountDialog()
		await tap(marking, "Toasted")
		await marking.find("input").setValue("a".repeat(200))
		const length = marking.find("input").element.value.length
		expect(length).toBeGreaterThanOrEqual(71)
		expect(length).toBeLessThanOrEqual(73)

		// and a detail that no longer fits is off
		const full = mountDialog()
		expect(option(full, "Toasted").attributes("disabled")).toBeUndefined()
		await full.find("input").setValue("a".repeat(75))
		expect(option(full, "Toasted").attributes("disabled")).toBeDefined()
	})

	it("D8: the body has one height, and without lastStep confirm has one argument", async () => {
		const source = readFileSync(SOURCE, "utf8").replace(/[\s_]/g, "")
		expect(source).toContain("max(min(44rem,calc(100dvh-12rem)),min(27rem,calc(100dvh-8rem)))")

		// Back and Cancel are under the main button in every step
		const stepped = mountDialog({ groups: [SIDE] })
		const footer = () =>
			stepped
				.findAll("button")
				.filter(
					(b) =>
						b.attributes("data-test") === "options-done" || ["Back", "Cancel"].includes(b.text()),
				)
				.map((b) => b.attributes("data-test") ?? b.text())
		expect(footer()).toEqual(["options-done", "Back", "Cancel"])
		await tap(stepped, "Rice")
		expect(footer()).toEqual(["options-done", "Back", "Cancel"])

		const w = mountDialog({ groups: [SIDE], lastStep: null })
		expect(main(w).exists()).toBe(false)
		expect(w.text()).toContain("Step 1 of 1")
		await tap(w, "Rice")
		expect(w.emitted("confirm")).toHaveLength(1)
		expect(w.emitted("confirm")[0]).toEqual([{ side: "rice" }])
		expect(w.emitted("confirm")[0]).toHaveLength(1)
	})

	it("D9: the characters left show from 20 down", async () => {
		const w = mountDialog()
		const left = () => w.find('[data-test="options-left"]')
		expect(left().exists()).toBe(false)
		await w.find("input").setValue("a".repeat(59))
		expect(left().exists()).toBe(false)
		await w.find("input").setValue("a".repeat(60))
		expect(left().text()).toBe("20")
		await w.find("input").setValue("a".repeat(200))
		expect(left().text()).toBe("0")
	})

	it("D10: Enter closes the keyboard and nothing else, in a box that does not zoom", async () => {
		const w = mountDialog()
		const input = w.find("input")
		expect(input.attributes("enterkeyhint")).toBe("done")
		expect(input.classes()).toContain("text-lg")
		const blur = vi.spyOn(input.element, "blur")
		await input.trigger("keydown", { key: "Enter" })
		await input.trigger("keyup", { key: "Enter" })
		expect(blur).toHaveBeenCalledTimes(1)
		expect(w.emitted("confirm")).toBeUndefined()
	})

	it("D11: a big main button and marks that stand out in the last step only", async () => {
		const w = mountDialog()
		const classes = main(w).attributes("class")
		expect(classes).toContain("text-xl")
		expect(classes).toContain("font-semibold")
		for (const label of ["Extra A", "Toasted"]) {
			expect(option(w, label).classes()).toContain("border-gray-500")
			await tap(w, label)
			for (const name of ["bg-blue-200", "ring-2", "ring-inset", "ring-blue-700"]) {
				expect(option(w, label).classes()).toContain(name)
			}
		}
		const choices = mountDialog({ groups: [SIDE] })
		expect(option(choices, "Rice").classes()).toContain("border-gray-400")
	})

	it("D12: screen readers get the two labels apart and the top line announced", () => {
		const w = mountDialog({
			lastStep: { extras: [], details: [{ label: "Toasted", alt_label: "Tostado" }] },
		})
		expect(option(w, "Toasted").text()).toMatch(/Toasted\s+Tostado/)
		expect(w.find('[aria-live="polite"]').exists()).toBe(true)
	})

	it("D13: the top line repeats the sum, the details and the text, and clips", async () => {
		const top = (w) => w.find('[aria-live="polite"]')
		const w = mountDialog({ currency: "EUR" })
		await tap(w, "Extra A")
		await tap(w, "Toasted")
		await w.find("input").setValue("  crispy  ")
		expect(top(w).text()).toBe("Extras: € 2.00 · Toasted, crispy")
		for (const name of [
			"h-[4.5rem]",
			"sm:h-12",
			"overflow-hidden",
			"break-words",
			"line-clamp-3",
			"sm:line-clamp-2",
		]) {
			expect(top(w).classes()).toContain(name)
		}

		// the choice goes first
		const chosen = mountDialog({ currency: "EUR", groups: [SIDE] })
		await tap(chosen, "Rice")
		await tap(chosen, "Extra A")
		await tap(chosen, "No onion")
		await tap(chosen, "Toasted")
		// the details follow the order of the list, not the order of the taps
		expect(top(chosen).text()).toBe("Rice · Extras: € 2.00 · Toasted, No onion")
	})

	it("D14: the grids of the last step, and marks that move nothing", async () => {
		const w = mountDialog()
		const has = (node, names) => {
			for (const name of names.split(" ")) expect(node.classes(), name).toContain(name)
		}
		const grid = (label) => option(w, label).element.parentElement.className
		expect(grid("Extra A")).toBe("grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4")
		expect(grid("Toasted")).toBe("mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3")
		has(option(w, "Extra A"), "min-h-[72px] lg:min-h-[56px]")
		expect(option(w, "Toasted").attributes("data-test")).toBe("options-detail")
		has(option(w, "Toasted"), "relative flex min-h-[44px] flex-col items-center justify-center px-6")
		expect(w.find('[data-test="options-middle"]').exists()).toBe(true)
		for (const label of ["Back", "Cancel"]) has(fixedButton(w, label), "lg:!h-11")
		has(main(w), "!h-14 lg:mt-2")

		await tap(w, "Extra A")
		const [name, price] = option(w, "Extra A").element.children
		expect(name.textContent).toBe("Extra A")
		expect(price.textContent).toContain("✓")
		await tap(w, "Toasted")
		const mark = option(w, "Toasted").find('[aria-hidden="true"]')
		expect(mark.text()).toBe("✓")
		has(mark, "absolute start-2")

		// without a last step nothing changes at any width
		const plain = mountDialog({ groups: [SIDE], lastStep: null })
		expect(plain.html()).not.toContain("lg:")
	})
})
