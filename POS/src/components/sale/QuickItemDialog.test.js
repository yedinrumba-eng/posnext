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

import { formatCurrency } from "@/utils/currency"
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

	it("D7 the size is required, is sent trimmed and is empty when opened again", async () => {
		const w = mountDialog({ sizeMax: 40 })
		const size = () => w.get('[data-test="quick-size"]')
		expect(size().attributes("maxlength")).toBe("40")
		expect(size().attributes("tabindex")).toBe("-1")

		await nameInput(w).setValue("Test soda")
		await button(w, "Group A").trigger("click")
		await tapKeys(w, "1", "2", "9")
		expect(saveButton(w).attributes("disabled")).toBeDefined()
		await size().setValue("   ")
		expect(saveButton(w).attributes("disabled")).toBeDefined()
		vi.advanceTimersByTime(300)
		await saveButton(w).trigger("click")
		expect(w.emitted("save")).toBeUndefined()

		await size().setValue(" 12 oz ")
		expect(saveButton(w).attributes("disabled")).toBeUndefined()
		await saveButton(w).trigger("click")
		expect(w.emitted("save")).toEqual([[{ name: "Test soda", size: "12 oz", group: "Group A", cents: 129 }]])

		await w.setProps({ errorText: "Write a valid size, or tap No size." })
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

	// Spec 095
	const noSize = (w) => w.get('[data-test="quick-no-size"]')
	const AMBER = "Size: write it or tap No size"
	const label = (w, text) => w.findAll("span").find((s) => s.text() === text)
	const over = (w) => w.find('[data-test="quick-over"]')

	it("D11 every category is shown at once, in the order received", () => {
		const groups = ["C", "A", "L", "B", "K", "D", "J", "E", "I", "F", "H", "G"].map((x) => `Group ${x}`)
		const w = mountDialog({ groups })
		const box = w.get('[data-test="quick-groups"]')
		expect(box.findAll("button").map((b) => b.text())).toEqual(groups)
		expect(box.classes()).toContain("grid-cols-3")
		expect(box.classes().filter((c) => /(^|:)(max-h|overflow)/.test(c))).toEqual([])
	})

	it("D12 a category shows its translation and saves the stored name", async () => {
		const rows = { "Group A": "Grupo A" }
		const translate = (text, values, context) =>
			context === "POS Item Group" && rows[text] ? rows[text] : tr(text, values)
		globalThis.__ = translate
		try {
			const w = mount(QuickItemDialog, { props: { ...PROPS }, global: { mocks: { __: translate } } })
			const labels = w.get('[data-test="quick-groups"]').findAll("button").map((b) => b.text())
			expect(labels).toEqual(["Grupo A", "Group B"])

			await nameInput(w).setValue("Test soda")
			await button(w, "Grupo A").trigger("click")
			expect(button(w, "Grupo A").attributes("aria-pressed")).toBe("true")
			await tapKeys(w, "1", "2", "9")
			vi.advanceTimersByTime(300)
			await saveButton(w).trigger("click")
			expect(w.emitted("save")).toEqual([[{ name: "Test soda", group: "Group A", cents: 129 }]])
		} finally {
			globalThis.__ = tr
		}
	})

	it("D13 No size unblocks Save, touching the box takes it back, and the label says what is missing", async () => {
		const w = mountDialog({ sizeMax: 40 })
		const size = () => w.get('[data-test="quick-size"]')
		expect(noSize(w).text()).toBe("No size")
		expect(noSize(w).attributes("type")).toBe("button")
		expect(noSize(w).attributes("aria-pressed")).toBe("false")

		// with something else missing the label stays as it was
		expect(label(w, AMBER)).toBeUndefined()
		await nameInput(w).setValue("Test soda")
		await button(w, "Group A").trigger("click")
		expect(label(w, AMBER)).toBeUndefined()
		expect(label(w, "Size")).toBeDefined()
		await tapKeys(w, "1", "2", "9")
		expect(label(w, AMBER).classes()).toContain("text-amber-700")
		expect(label(w, "Size")).toBeUndefined()

		await size().setValue("12 oz")
		expect(label(w, AMBER)).toBeUndefined()
		await noSize(w).trigger("click")
		expect(noSize(w).attributes("aria-pressed")).toBe("true")
		expect(size().element.value).toBe("")
		expect(label(w, AMBER)).toBeUndefined()
		expect(saveButton(w).attributes("disabled")).toBeUndefined()
		vi.advanceTimersByTime(300)
		await saveButton(w).trigger("click")
		expect(w.emitted("save")).toEqual([[{ name: "Test soda", group: "Group A", cents: 129 }]])
		expect(w.emitted("save")[0][0]).not.toHaveProperty("size")

		await size().trigger("click")
		expect(noSize(w).attributes("aria-pressed")).toBe("false")
		expect(saveButton(w).attributes("disabled")).toBeDefined()
		await size().setValue("2 L")
		expect(saveButton(w).attributes("disabled")).toBeUndefined()

		// writing in the box also takes the choice back
		await noSize(w).trigger("click")
		await size().setValue("1 L")
		expect(noSize(w).attributes("aria-pressed")).toBe("false")

		await noSize(w).trigger("click")
		await w.setProps({ modelValue: false })
		await w.setProps({ modelValue: true })
		expect(noSize(w).attributes("aria-pressed")).toBe("false")
	})

	it("D14 a suggestion does not undo No size, and one without a size leaves it missing", async () => {
		const chosen = mountDialog({ sizeMax: 40, suggestion: null })
		await noSize(chosen).trigger("click")
		await chosen.setProps({ suggestion: { ...SUGGESTION } })
		expect(noSize(chosen).attributes("aria-pressed")).toBe("true")
		expect(nameInput(chosen).element.value).toBe("")
		expect(chosen.get('[data-test="quick-size"]').element.value).toBe("")
		expect(notice(chosen).exists()).toBe(false)

		const w = mountDialog({ sizeMax: 40, suggestion: null })
		await w.setProps({ suggestion: { name: "Test Soda", size: "" } })
		expect(nameInput(w).element.value).toBe("Test Soda")
		await button(w, "Group A").trigger("click")
		await tapKeys(w, "1", "2", "9")
		expect(saveButton(w).attributes("disabled")).toBeDefined()
		expect(label(w, AMBER)).toBeDefined()
	})

	it("D15 a price over the limit can be typed, warns and blocks Save", async () => {
		const warning = (cents) =>
			`The highest price here is ${formatCurrency(cents / 100, "USD")}. Tell the owner.`
		const redBorder = (w) => w.get('[data-test="quick-price"]').classes().some((c) => c.startsWith("border-red"))

		for (const [maxPriceCents, exact, above, shown] of [
			[20000, "20000", "20001", "200.01"],
			[5000, "5000", "5001", "50.01"],
		]) {
			const w = mountDialog({ maxPriceCents })
			await nameInput(w).setValue("Test soda")
			await button(w, "Group A").trigger("click")

			await tapKeys(w, ...exact)
			expect(over(w).exists()).toBe(false)
			expect(redBorder(w)).toBe(false)
			expect(saveButton(w).attributes("disabled")).toBeUndefined()

			await tapKeys(w, "Clear", ...above)
			expect(price(w)).toContain(shown)
			expect(over(w).text()).toBe(warning(maxPriceCents))
			expect(over(w).attributes("role")).toBe("alert")
			expect(redBorder(w)).toBe(true)
			expect(saveButton(w).attributes("disabled")).toBeDefined()
			vi.advanceTimersByTime(300)
			await saveButton(w).trigger("click")
			expect(w.emitted("save")).toBeUndefined()

			await tapKeys(w, "⌫")
			expect(over(w).exists()).toBe(false)
			expect(saveButton(w).attributes("disabled")).toBeUndefined()
		}

		// pricing a product that already exists warns the same way
		const item = { item_code: "A", item_name: "Old product", uom: "Box" }
		const existing = mountDialog({ mode: "price", item })
		await tapKeys(existing, "5", "0", "0", "1")
		expect(over(existing).text()).toBe(warning(5000))
		expect(saveButton(existing).attributes("disabled")).toBeDefined()
	})
})
