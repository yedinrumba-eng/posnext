import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

// Static checks (the vitest environment is node, there is no DOM), spec 073b.
const read = (relative) =>
	readFileSync(fileURLToPath(new URL(relative, import.meta.url)), "utf8").replace(/\r\n/g, "\n")
const count = (source, text) => source.split(text).length - 1

// Body of `function NAME(`: from its opening brace to the first closing brace at column 0.
function body(source, name) {
	const start = source.search(new RegExp(`function ${name}\\(`))
	if (start === -1) throw new Error(`function ${name} not found`)
	const open = source.indexOf("{", start)
	return source.slice(open + 1, source.indexOf("\n}", open))
}

describe("returns follow allow_return", () => {
	it("the printer icon is titled Invoice History", () => {
		const header = read("../components/pos/POSHeader.vue")
		expect(header).toContain(":title=\"__('Invoice History')\"")
		expect(header).not.toContain("__('Print Invoice')")
	})

	it("POSSale gates every way into a return on allowReturn", () => {
		const sale = read("./POSSale.vue")
		expect(body(sale, "openReturnDialog")).toContain("posSettingsStore.allowReturn")
		expect(sale).toContain('v-if="posSettingsStore.allowReturn"')
		expect(sale).toContain('@show-return="openReturnDialog"')
		expect(count(sale, ':allow-return="posSettingsStore.allowReturn"')).toBe(2)
		expect(body(sale, "handleCreateReturnFromHistory").trimStart()).toMatch(
			/^if \(!posSettingsStore\.allowReturn\) return;/,
		)
		expect(count(sale, "uiStore.showReturnDialog = true")).toBe(2)
	})

	it("the cart and the history dialog take the prop and hide their return buttons", () => {
		const cart = read("../components/sale/InvoiceCart.vue")
		const history = read("../components/sale/InvoiceHistoryDialog.vue")
		for (const source of [cart, history]) {
			expect(source).toContain("allowReturn: { type: Boolean, default: false }")
		}
		expect(cart).toMatch(/<button[^>]*v-if="allowReturn"[^>]*@click="\$emit\('show-return'\)"|<button[^>]*@click="\$emit\('show-return'\)"[^>]*v-if="allowReturn"/)
		expect(history).toContain('v-if="allowReturn && invoice.docstatus === 1 && !invoice.is_return"')
	})
})
