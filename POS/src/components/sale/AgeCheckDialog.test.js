// @vitest-environment jsdom
import { readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { enableAutoUnmount, mount } from "@vue/test-utils"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { nextTick } from "vue"

vi.mock("frappe-ui", () => ({
	Dialog: {
		props: ["modelValue", "options"],
		template:
			'<div v-if="modelValue" class="dialog"><slot name="body-header" /><slot name="body-content" /></div>',
	},
	Button: {
		props: ["variant", "disabled"],
		template: '<button type="button" :disabled="disabled"><slot /></button>',
	},
}))

import AgeCheckDialog from "./AgeCheckDialog.vue"

enableAutoUnmount(afterEach)
const tr = (text, values) => (values ? text.replace(/{(\d+)}/g, (_, n) => values[n]) : text)
globalThis.__ = tr

// Spec 090b. The window is answered by a touch only: nothing the scanner or a keyboard does counts.
const PROPS = {
	modelValue: true,
	minimumAge: 21,
	items: [
		{ item_code: "BEER-A", item_name: "Test Lager", uom: "Nos" },
		{ item_code: "BEER-B", item_name: "Test Cider", uom: "Nos" },
	],
	appOrder: false,
}

const mountDialog = (props = {}, options = {}) =>
	mount(AgeCheckDialog, {
		props: { ...PROPS, ...props },
		global: { mocks: { __: tr } },
		...options,
	})

const confirmButton = (w) => w.get('[data-test="age-confirm"]')
const removeButton = (w) => w.get('[data-test="age-remove"]')

// A click as the browser gives it: `detail` is 0 for a keyboard or a script
async function click(button, detail = 1) {
	button.element.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail }))
	await nextTick()
}

async function key(button, type, value) {
	const event = new KeyboardEvent(type, { key: value, bubbles: true, cancelable: true })
	button.element.dispatchEvent(event)
	await nextTick()
	return event
}

async function wait(ms) {
	vi.advanceTimersByTime(ms)
	await nextTick()
}

const answers = (w) => [w.emitted("confirm"), w.emitted("remove")]

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout", "performance"] })
	vi.setSystemTime(new Date("2026-12-24T12:00:00Z"))
})

afterEach(() => {
	vi.useRealTimers()
})

describe("AgeCheckDialog", () => {
	it("W1 shows the age, the products and two buttons, with nothing focused", async () => {
		const w = mountDialog({}, { attachTo: document.body })
		await nextTick()
		expect(w.text()).toContain("Check ID: 21+")
		expect(w.text()).toContain(
			"This sale has products for customers 21 or older. Ask for ID even if the customer looks older.",
		)
		expect(w.text()).toContain("Test Lager")
		expect(w.text()).toContain("Test Cider")
		expect(confirmButton(w).text()).toBe("I saw the ID, 21+")
		expect(removeButton(w).text()).toBe("No ID: remove the alcohol")

		// only the two answers: no X that would take the focus
		expect(w.findAll("button")).toHaveLength(2)
		for (const button of [confirmButton(w), removeButton(w)]) {
			expect(button.element.tagName).toBe("BUTTON")
			expect(button.attributes("type")).toBe("button")
			expect(button.attributes("tabindex")).toBe("-1")
			expect(button.classes()).toContain("w-full")
			expect(button.classes()).toContain("min-h-[64px]")
		}
		expect(w.find("[autofocus]").exists()).toBe(false)
		expect(document.activeElement).toBe(document.body)
	})

	it("W2 a scan, Enter, space and a click without detail answer nothing", async () => {
		const w = mountDialog()
		await wait(600)
		for (const button of [confirmButton(w), removeButton(w)]) {
			for (const digit of "0041331024808") await key(button, "keydown", digit)
			for (const value of ["Enter", " "]) {
				expect((await key(button, "keydown", value)).defaultPrevented, value).toBe(true)
				expect((await key(button, "keyup", value)).defaultPrevented, value).toBe(true)
			}
			await click(button, 0)
		}
		await wait(600)
		expect(answers(w)).toEqual([undefined, undefined])
		expect(w.emitted("update:modelValue")).toBeUndefined()
		expect(confirmButton(w).attributes("disabled")).toBeUndefined()
		expect(removeButton(w).attributes("disabled")).toBeUndefined()
	})

	it("W3 a touch in the first 500 ms does not count", async () => {
		const w = mountDialog({ modelValue: false })
		await wait(5000)
		await w.setProps({ modelValue: true })
		await wait(100)
		await click(confirmButton(w))
		await wait(400)
		expect(w.emitted("confirm")).toBeUndefined()
		expect(confirmButton(w).attributes("disabled")).toBeUndefined()

		await wait(100)
		await click(confirmButton(w))
		await wait(300)
		expect(w.emitted("confirm")).toHaveLength(1)
	})

	it("W4 one answer counts once, 300 ms later, and not if the window closed before", async () => {
		const w = mountDialog()
		await wait(600)
		await click(removeButton(w))
		expect(confirmButton(w).attributes("disabled")).toBeDefined()
		expect(removeButton(w).attributes("disabled")).toBeDefined()
		await click(removeButton(w))
		await click(confirmButton(w))
		await wait(299)
		expect(answers(w)).toEqual([undefined, undefined])
		await wait(1)
		await wait(1000)
		expect(w.emitted("remove")).toHaveLength(1)
		expect(w.emitted("confirm")).toBeUndefined()

		// opened again, both answer again
		await w.setProps({ modelValue: false })
		await w.setProps({ modelValue: true })
		expect(confirmButton(w).attributes("disabled")).toBeUndefined()
		expect(removeButton(w).attributes("disabled")).toBeUndefined()

		await wait(600)
		await click(confirmButton(w))
		await w.setProps({ modelValue: false })
		await wait(1000)
		expect(w.emitted("confirm")).toBeUndefined()
	})

	it("W5 an app order is not charged instead of emptied, and the five texts are in es.csv", () => {
		const w = mountDialog({ appOrder: true })
		expect(removeButton(w).text()).toBe("No ID: do not charge")

		const csv = readFileSync(
			resolve(dirname(fileURLToPath(import.meta.url)), "../../../../pos_next/translations/es.csv"),
			"utf8",
		).replace(/\r/g, "")
		for (const [english, spanish] of [
			["Check ID: {0}+", "Verifica la identificación: {0}+"],
			[
				"This sale has products for customers {0} or older. Ask for ID even if the customer looks older.",
				"Esta venta lleva productos para clientes de {0} años o más. Pide la identificación aunque el cliente se vea mayor.",
			],
			["I saw the ID, {0}+", "Vi la identificación, {0}+"],
			["No ID: remove the alcohol", "Sin identificación: quitar el alcohol"],
			["No ID: do not charge", "Sin identificación: no cobrar"],
		]) {
			expect(csv.includes(`\n"${english}","${spanish}",""`), english).toBe(true)
		}
	})
})
