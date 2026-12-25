import { readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

// Spec 085b. Static checks on the sources: the wiring of extras and details in the page, the cart,
// the store and the return dialog. They read the text, like ItemOptionsWiring.test.js.
const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "../..")
const read = (relative) => readFileSync(resolve(SRC, relative), "utf8").replace(/\r\n/g, "\n")

// The text from the first match of `start` up to the first match of `end` after it (or the end of the source)
function section(source, start, end) {
	const from = source.search(start)
	expect(from, `start not found: ${start}`).toBeGreaterThanOrEqual(0)
	const rest = source.slice(from + 1)
	const to = rest.search(end)
	return to === -1 ? source.slice(from) : source.slice(from, from + 1 + to)
}

const sale = read("pages/POSSale.vue")
const nextTopFunction = /\n(?:async )?function /
const nextInnerFunction = /\n\t(?:async )?function |\n\treturn \{/
const pageFunction = (name) => section(sale, new RegExp(`function ${name}\\(`), nextTopFunction)

describe("dish extras wiring", () => {
	it("W1: the window opens with groups or with a last step", () => {
		const fn = pageFunction("handleItemSelected")
		const from = fn.indexOf("shouldEnforceStockValidation")
		const to = fn.indexOf("// Auto-add mode")
		expect(from).toBeGreaterThanOrEqual(0)
		expect(to).toBeGreaterThan(from)
		const block = fn.slice(from, to)
		expect(block).toMatch(/groupsFor\(/)
		expect(block).toMatch(/lastStepFor\(/)
		expect(block).toMatch(/optionsDialogOpen\.value = true/)

		const lastStep = pageFunction("lastStepFor")
		expect(lastStep).toMatch(/extrasFor\(/)
		expect(lastStep).toMatch(/detailsFor\(/)
		expect(lastStep).toMatch(/extraItem\b/)

		expect(sale).toMatch(/:last-step=/)
		expect(sale).toMatch(/:initial=/)
	})

	it("W2: an app order line never opens the window to be corrected", () => {
		const fn = pageFunction("handleChangeOptions")
		expect(fn).toMatch(/cartStore\.appOrder/)
		expect(fn).toMatch(/groupsFor\(/)
		expect(fn).toMatch(/lastStepFor\(/)
		expect(fn).toMatch(/readAddons\(/)
	})

	it("W3: only an extra that the register can sell is offered", () => {
		const fn = pageFunction("extraItem")
		for (const word of [
			"allItems",
			"price_list_rate",
			"has_variants",
			"has_batch_no",
			"has_serial_no",
			"needsWeightPrompt(",
		]) {
			expect(fn, word).toContain(word)
		}
		// the ones not on screen are read from the local cache, a few at a time
		expect(sale).toMatch(/searchCachedItems\(\s*\w+\s*,\s*20\s*\)/)
	})

	it("W4: every route of the cart store moves the whole block", () => {
		const store = read("stores/posCart.js")
		const fn = (name) => section(store, new RegExp(`function ${name}\\(`), nextInnerFunction)

		for (const name of ["mergeItems", "updateItemDetails"]) {
			const body = fn(name)
			const settle = body.lastIndexOf("settleExtras(")
			expect(settle, name).toBeGreaterThanOrEqual(0)
			expect(settle, name).toBeLessThan(body.lastIndexOf("rebuildIncrementalCache("))
		}
		expect(fn("removeCartItem")).toMatch(/extrasOf\(|korvex_extra_of/)

		const add = fn("addDish")
		for (const call of [/addItem\(/, /findCartItem\(/, /lineKey\(/, /setDishExtras\(/]) {
			expect(add).toMatch(call)
		}
		const change = fn("changeItemChoices")
		expect(change).toMatch(/korvex_addons/)
		expect(change).toMatch(/korvex_line_note/)
		expect(change).toMatch(/setDishExtras\(/)
		// exported with the other actions
		expect(store).toMatch(/\baddDish,/)
	})

	it("W5: the window adds with addDish and the app order charger does not", () => {
		const confirmed = pageFunction("handleOptionsConfirmed")
		expect(confirmed).toMatch(/addonFields\(/)
		expect(confirmed).toMatch(/cartStore\.addDish\(/)
		expect(confirmed).toMatch(/changeItemChoices\(/)

		const charger = section(sale, /createAppOrderCharger\(\{/, /\n\}\);/)
		expect(charger).not.toContain("addDish")
	})

	it("W6: the cart draws one card per block", () => {
		const cart = read("components/sale/InvoiceCart.vue")
		expect(cart).toContain("cartBlocks(")
		expect(cart).toContain("Extras and details")
		expect(cart).toContain("korvex_line_note")
		expect(cart).toMatch(/\$emit\(\s*["']change-options["']/)
	})

	it("W7: the return dialog keeps the extras with their dish", () => {
		const dialog = read("components/sale/ReturnInvoiceDialog.vue")
		const sync = section(dialog, /function syncReturnExtras\(/, nextTopFunction)
		expect(sync).toMatch(/extrasOf\(/)
		expect(sync).toMatch(/\.selected\b/)
		expect(sync).toMatch(/\.return_qty\b/)

		for (const name of [
			"toggleItemSelection",
			"selectAllFilteredItems",
			"normalizeItemQuantity",
			"incrementReturnQuantity",
			"decrementReturnQuantity",
		]) {
			const fn = section(dialog, new RegExp(`function ${name}\\(`), nextTopFunction)
			expect(fn, name).toMatch(/syncReturnExtras\(/)
		}

		// both layouts: the checkbox and the detail under the choice
		const boxes = (dialog.match(/<input\b[^>]*>/g) || []).filter((tag) =>
			tag.includes('v-model="item.selected"'),
		)
		expect(boxes).toHaveLength(2)
		for (const tag of boxes) expect(tag).toMatch(/@change="syncReturnExtras\(item\)"/)
		expect(dialog.match(/<p v-if="item\.korvex_line_note"/g) || []).toHaveLength(2)
	})

	it("W9: correcting keeps the block, quantities keep the marks, and the button shares the rule", () => {
		const change = pageFunction("handleChangeOptions")
		expect(change).toMatch(/lineLastStep\(/)
		expect(change).toMatch(/opensWindow\(/)
		expect(change).toMatch(/extrasOf\(/)
		expect(pageFunction("lineLastStep")).toMatch(/lineStep\(/)
		expect(pageFunction("opensOptions")).toMatch(/opensWindow\(/)
		expect(pageFunction("opensOptions")).toMatch(/lineLastStep\(/)
		expect(sale).toMatch(/:opens-options="opensOptions"/)
		expect(read("components/sale/InvoiceCart.vue")).toMatch(/opensOptions\(item\)/)

		const dialog = read("components/sale/ReturnInvoiceDialog.vue")
		expect(section(dialog, /function syncReturnExtras\(/, nextTopFunction)).toMatch(/returnExtraState\(/)
		for (const name of [
			"normalizeItemQuantity",
			"incrementReturnQuantity",
			"decrementReturnQuantity",
		]) {
			const fn = section(dialog, new RegExp(`function ${name}\\(`), nextTopFunction)
			expect(fn, name).toMatch(/syncReturnExtras\(item, false\)/)
		}
	})

	it("W10: the page uses the tested rules of the window, the stock and the copy of the extras", () => {
		const confirmed = pageFunction("handleOptionsConfirmed")
		expect(confirmed).toMatch(/windowAnswer\(/)
		expect(confirmed).not.toMatch(/\.filter\(/)

		// one stock rule for a loose product and for an extra
		for (const name of ["handleItemSelected", "extraItem"]) {
			expect(pageFunction(name), name).toMatch(/blockedByStock\(/)
		}
		expect(pageFunction("handleItemSelected")).not.toMatch(/actualQty/)

		expect(sale).toMatch(/extraCache\(\{/)
		expect(sale).toMatch(/\.keepListed\(\)/)
		expect(sale).toMatch(/getCacheStats\(\)\.then\(/)
	})

	it("W11: a slow item cache never delays the next round", () => {
		const tick = pageFunction("tick")
		expect(tick).toMatch(/extraCopies\.read\(\)/)
		expect(tick).not.toMatch(/await extraCopies\.read\(\)/)
	})

	it("W12: a dish without a list leaves the cart button rule early", () => {
		const fn = pageFunction("opensOptions")
		const listed = fn.indexOf("detailsFor(")
		expect(listed).toBeGreaterThanOrEqual(0)
		expect(listed).toBeLessThan(fn.indexOf("lineLastStep("))
		expect(fn).toMatch(/listed \?/)
		expect(pageFunction("extraItem")).toMatch(/allItemsByCode\.value\.get\(/)
	})

	it("W8: no screen of the extras renders HTML from data", () => {
		const window = read("components/sale/ItemOptionsDialog.vue")
		expect(window).toContain("options-done")
		for (const source of [
			window,
			read("components/sale/InvoiceCart.vue"),
			read("components/sale/ReturnInvoiceDialog.vue"),
		]) {
			expect(source).not.toContain("v-html")
		}
	})
})
