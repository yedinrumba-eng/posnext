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

// Spec 084. Names in the language of the register: the dialog is mounted, the rest of the screens are read as text.
const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "../..")
const read = (relative) => readFileSync(resolve(SRC, relative), "utf8").replace(/\r\n/g, "\n")

const ITEM = { item_code: "DISH-A", item_name: "Plato A" }
const GROUPS = [
	{
		id: "g-a",
		label: "Opción A",
		alt_label: "Choice A",
		family: "Fam A",
		choices: [
			{ id: "x", label: "Opción X", alt_label: "Choice X" },
			{ id: "y", label: "Opción Y", alt_label: "Choice Y" },
		],
	},
	{
		id: "g-b",
		label: "Lado A",
		alt_label: "Side A",
		family: "Fam B",
		choices: [{ id: "z", label: "Lado Z", alt_label: "Side Z" }],
	},
]
const DICTIONARY = {
	"Plato A:POS Item": "Dish A",
	"Opción A:POS Choice": "Choice A",
	"Opción X:POS Choice": "Choice X",
	"Opción Y:POS Choice": "Choice Y",
	"Lado A:POS Choice": "Side A",
	"Lado Z:POS Choice": "Side Z",
}

const mountDialog = () =>
	mount(ItemOptionsDialog, {
		props: { modelValue: true, item: ITEM, groups: GROUPS },
		global: { mocks: { __: tr } },
	})

const FIXED = new Set(["Back", "Cancel"])
const choiceButton = (w, label) =>
	w.findAll("button").find((b) => !FIXED.has(b.text()) && b.text().startsWith(label))

// The guard drops taps closer than 250 ms: every helper tap lets the clock pass first.
async function tap(w, label) {
	vi.advanceTimersByTime(300)
	const button = choiceButton(w, label)
	expect(button, `choice button ${label}`).toBeDefined()
	await button.trigger("click")
}

// `first` is what must be big and `second` the small one: the big one comes first in the text
const before = (text, first, second) => {
	const a = text.indexOf(first)
	const b = text.indexOf(second)
	expect(a, `${first} in ${text}`).toBeGreaterThanOrEqual(0)
	expect(b, `${second} in ${text}`).toBeGreaterThanOrEqual(0)
	expect(a).toBeLessThan(b)
}

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"] })
	vi.setSystemTime(new Date("2026-12-14T12:00:00Z"))
})

afterEach(() => {
	vi.useRealTimers()
	delete globalThis.translatedMessages
})

describe("names in the register language", () => {
	it("V1: with a dictionary the title and the big labels are translated, the small one is the other, and confirm sends the same ids", async () => {
		globalThis.translatedMessages = DICTIONARY
		const w = mountDialog()
		expect(w.text()).toContain("Dish A")
		expect(w.text()).not.toContain("Plato A")
		before(w.find("h3").text(), "Choice A", "Opción A")
		before(choiceButton(w, "Choice X").text(), "Choice X", "Opción X")

		await tap(w, "Choice X")
		// what was picked so far is shown in the language of the register too
		expect(w.text()).toContain("Choice X")
		expect(w.text()).not.toContain("Opción X")
		before(w.find("h3").text(), "Side A", "Lado A")
		expect(w.emitted("confirm")).toBeUndefined()

		await tap(w, "Side Z")
		expect(w.emitted("confirm")).toEqual([[{ "g-a": "x", "g-b": "z" }]])
	})

	it("V2: without a dictionary it is as in 083b", async () => {
		const w = mountDialog()
		expect(w.text()).toContain("Plato A")
		before(w.find("h3").text(), "Opción A", "Choice A")
		before(choiceButton(w, "Opción X").text(), "Opción X", "Choice X")

		await tap(w, "Opción X")
		expect(w.text()).toContain("Opción X")
		before(w.find("h3").text(), "Lado A", "Side A")

		await tap(w, "Lado Z")
		expect(w.emitted("confirm")).toEqual([[{ "g-a": "x", "g-b": "z" }]])
	})

	// V3: how many times each screen asks for the name in the register language
	it("V3: each file of the table has exactly its calls to itemLabel", () => {
		const EXPECTED = {
			"components/sale/ItemsSelector.vue": 9,
			"components/sale/InvoiceCart.vue": 4,
			"components/sale/EditItemDialog.vue": 4,
			"components/sale/ReturnInvoiceDialog.vue": 4,
			"components/sale/ItemSelectionDialog.vue": 3,
			"components/sale/BatchSerialDialog.vue": 2,
			"components/invoices/InvoiceDetailDialog.vue": 2,
			"components/sale/WeightDialog.vue": 1,
			"components/sale/PaymentDialog.vue": 1,
			"components/sale/DraftInvoicesDialog.vue": 1,
			"components/sale/OfflineInvoicesDialog.vue": 1,
			"components/sale/ItemOptionsDialog.vue": 2,
			"components/invoices/InvoiceManagement.vue": 1,
			"stores/posCart.js": 1,
		}
		for (const [file, count] of Object.entries(EXPECTED)) {
			const calls = read(file).match(/\bitemLabel\(/g) || []
			expect(calls.length, file).toBe(count)
		}
	})

	it("V4: the group button asks for the group context and its click still sends the stored group", () => {
		const source = read("components/sale/ItemsSelector.vue")
		expect(source).toMatch(/__\(\s*group\.item_group\s*,\s*undefined\s*,\s*["']POS Item Group["']\s*\)/)
		expect(source).not.toMatch(/__\(\s*group\.item_group\s*\)/)
		expect(source).toMatch(/@click="itemStore\.setSelectedItemGroup\(group\.item_group\)"/)
	})

	it("V5: what is saved, queued, printed or sent to the kitchen never names itemLabel", () => {
		for (const file of [
			"composables/useInvoice.js",
			"stores/posDrafts.js",
			"utils/printInvoice.js",
			"utils/kitchenOrder.js",
			"utils/offline/sync.js",
		]) {
			expect(read(file), file).not.toMatch(/itemLabel/)
		}
	})

	it("V6: no v-html and no :inner receives itemLabel", () => {
		const files = [
			"components/sale/ItemsSelector.vue",
			"components/sale/InvoiceCart.vue",
			"components/sale/EditItemDialog.vue",
			"components/sale/ReturnInvoiceDialog.vue",
			"components/sale/ItemSelectionDialog.vue",
			"components/sale/BatchSerialDialog.vue",
			"components/invoices/InvoiceDetailDialog.vue",
			"components/sale/WeightDialog.vue",
			"components/sale/PaymentDialog.vue",
			"components/sale/DraftInvoicesDialog.vue",
			"components/sale/OfflineInvoicesDialog.vue",
			"components/sale/ItemOptionsDialog.vue",
			"components/invoices/InvoiceManagement.vue",
		]
		const rawHtml = /(?:v-html|:inner)\s*=\s*(?:"([^"]*)"|'([^']*)')/g
		let seen = 0
		for (const file of files) {
			for (const match of read(file).matchAll(rawHtml)) {
				seen++
				expect(match[1] ?? match[2], `${file}: ${match[0]}`).not.toMatch(/itemLabel\(/)
			}
		}
		// the check is not empty: ItemSelectionDialog has an :inner today
		expect(seen).toBeGreaterThan(0)
	})
})
