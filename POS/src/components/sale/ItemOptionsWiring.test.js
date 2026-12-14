import { readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

// Spec 083b. Static checks on the sources: the wiring of the dish options in the page, the cart and the store.
// They read the text, so they ignore spaces and line breaks and never look at how a name is displayed.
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

// The text between the parens of a call; `open` is the index of its "(". Skips quoted text.
function argsAt(source, open) {
	let depth = 0
	let quote = null
	for (let i = open; i < source.length; i++) {
		const ch = source[i]
		if (quote) {
			if (ch === "\\") i++
			else if (ch === quote) quote = null
		} else if (ch === '"' || ch === "'" || ch === "`") {
			quote = ch
		} else if (ch === "(") {
			depth++
		} else if (ch === ")") {
			depth--
			if (depth === 0) return source.slice(open + 1, i)
		}
	}
	return source.slice(open + 1)
}

// Every call that `pattern` finds; its first "(" is the one of the call
function callsOf(source, pattern) {
	const found = []
	for (const match of source.matchAll(new RegExp(pattern.source, "g"))) {
		found.push(argsAt(source, match.index + match[0].indexOf("(")))
	}
	return found
}

const sale = read("pages/POSSale.vue")
const nextTopFunction = /\n(?:async )?function /

describe("item options wiring", () => {
	it("W1: the window opens after the stock check and before Auto-add mode", () => {
		const fn = section(sale, /function handleItemSelected\(/, nextTopFunction)
		const stock = fn.indexOf("shouldEnforceStockValidation")
		const options = fn.search(/groupsFor\(/)
		const auto = fn.indexOf("// Auto-add mode")
		expect(stock).toBeGreaterThanOrEqual(0)
		expect(options).toBeGreaterThanOrEqual(0)
		expect(auto).toBeGreaterThanOrEqual(0)
		expect(stock).toBeLessThan(options)
		expect(options).toBeLessThan(auto)
		const block = fn.slice(options, auto).replace(/\s+/g, " ")
		expect(block).toMatch(/optionsDialogOpen\.value = true/)
		expect(block).toMatch(/return/)
		expect(block).toContain("has_variants")
		expect(block).toContain("has_batch_no")
		expect(block).toContain("has_serial_no")
	})

	it("W2: the scan queue waits while the window is open", () => {
		const blocked = section(sale, /isBlocked:/, /\n\}\);/)
		expect(blocked).toContain("optionsDialogOpen.value")
	})

	it("W3: saveDraft and submitInvoice send the choice only when the line has one", () => {
		const source = read("composables/useInvoice.js")
		const functionStart = /\n\t(?:async )?function |\n\treturn \{/
		for (const name of ["saveDraft", "submitInvoice"]) {
			const fn = section(source, new RegExp(`async function ${name}\\(`), functionStart)
			expect(fn, name).toMatch(/lineKey\(/)
			expect(fn, name).toMatch(/korvex_choices\b/)
			// the text is written by the server, it never travels
			expect(fn, name).not.toContain("korvex_choices_text")
		}
	})

	it("W4: every cart route passes the key of the line", () => {
		const cart = read("components/sale/InvoiceCart.vue")
		const removes = callsOf(cart, /emit\(\s*["']remove-item["']/)
		const updates = callsOf(cart, /emit\(\s*["']update-quantity["']/)
		const uoms = callsOf(cart, /emit\(\s*["']update-uom["']/)
		expect(removes.length).toBeGreaterThanOrEqual(4)
		expect(updates.length).toBeGreaterThanOrEqual(4)
		expect(uoms.length).toBeGreaterThanOrEqual(1)
		const stores = [
			...callsOf(cart, /\bchangeItemUOM\(/),
			...callsOf(cart, /\bupdateItemDetails\(/),
		]
		expect(stores.length).toBeGreaterThanOrEqual(2)
		for (const args of [...removes, ...updates, ...uoms, ...stores]) {
			expect(args).toMatch(/lineKey\(/)
		}

		// the page removes by key and edits by key
		const pageRemoves = callsOf(sale, /cartStore\.removeItem\(/)
		expect(pageRemoves.length).toBeGreaterThanOrEqual(1)
		for (const args of pageRemoves) expect(args).toMatch(/\bkey\b/)
		const edit = section(sale, /async function handleEditItem\(/, nextTopFunction)
		const edits = callsOf(edit, /updateItemDetails\(/)
		expect(edits.length).toBe(1)
		expect(edits[0]).toMatch(/lineKey\(/)
	})

	it("W5: changeItemChoices merges into the twin line", () => {
		const store = read("stores/posCart.js")
		const fn = section(store, /function changeItemChoices\(/, /\n\t(?:async )?function |\n\treturn \{/)
		expect(fn).toMatch(/findCartItem\(/)
		expect(fn).toMatch(/findTwin\(/)
		expect(fn).toMatch(/mergeItems\(/)
		// it is exported with the other actions
		expect(store).toMatch(/\bchangeItemChoices,/)
	})

	it("W6: the correction is guarded and the other routes never open the window", () => {
		const attr = sale.match(/@change-options="([^"]*)"/)
		expect(attr, "@change-options is wired").not.toBeNull()
		const value = attr[1].trim()
		let handler = value
		if (/^[A-Za-z_$][\w$]*$/.test(value)) {
			handler = section(
				sale,
				new RegExp(`(?:async )?function ${value}\\(|\\bconst ${value}\\s*=`),
				/\n(?:async )?function |\nconst |\nlet |\n\/\/ /,
			)
		}
		expect(handler).toMatch(/groupsFor\(/)
		expect(handler).toMatch(/appOrder/)

		const charger = section(sale, /createAppOrderCharger\(\{/, /\n\}\);/)
		expect(charger).toContain("withChoices")
		expect(charger).not.toContain("optionsDialogOpen")

		const draft = section(sale, /(?:async )?function handleLoadDraft\(/, nextTopFunction)
		expect(draft.length).toBeGreaterThan(0)
		expect(draft).not.toContain("optionsDialogOpen")
		const offline = section(sale, /(?:async )?function handleEditOfflineInvoice\(/, nextTopFunction)
		expect(offline.length).toBeGreaterThan(0)
		expect(offline).not.toContain("optionsDialogOpen")
	})

	it("W7: the return dialog shows the text of the choice", () => {
		const dialog = read("components/sale/ReturnInvoiceDialog.vue")
		expect(dialog).toContain("item.korvex_choices_text")
	})

	it("W8: the options window never renders HTML from data", () => {
		const dialog = read("components/sale/ItemOptionsDialog.vue")
		expect(dialog.length).toBeGreaterThan(0)
		expect(dialog).not.toContain("v-html")
	})
})
