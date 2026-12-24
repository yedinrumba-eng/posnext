import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

// Static checks (the vitest environment is node, there is no DOM), spec 090b.
const sale = readFileSync(fileURLToPath(new URL("./POSSale.vue", import.meta.url)), "utf8").replace(
	/\r\n/g,
	"\n",
)

// Body of `function NAME(`: from its opening brace to the first closing brace at column 0.
function body(name) {
	const start = sale.search(new RegExp(`function ${name}\\(`))
	if (start === -1) throw new Error(`function ${name} not found`)
	const open = sale.indexOf("{", start)
	return sale.slice(open + 1, sale.indexOf("\n}", open))
}

// From `start` to the first `end` after it
function block(start, end) {
	const from = sale.indexOf(start)
	expect(from, start).not.toBe(-1)
	return sale.slice(from, sale.indexOf(end, from))
}

describe("the register asks for ID before the payment", () => {
	it("G1 the payment window is opened in one place only", () => {
		expect(sale.split("uiStore.showPaymentDialog = true;")).toHaveLength(2)
		expect(body("handleProceedToPayment").trimEnd().endsWith("requestPayment();")).toBe(true)
	})

	it("G2 completing a payment checks the confirmation before anything else", () => {
		expect(body("handlePaymentCompleted")).toMatch(
			/try \{\s*(?:\/\/[^\n]*\n\s*)*if \(stopCompletion\(\)\) return;/,
		)
	})

	it("G3 an offline sale carries the confirmation only when there is one", () => {
		const offline = block("if (offlineStore.isOffline) {", "saveInvoiceOffline(invoiceData)")
		const found = offline.match(
			/if \(([^{]*)\) \{\s*invoiceData\.korvex_age_claim = JSON\.stringify\(cartStore\.ageClaim\);\s*\}/,
		)
		expect(found).not.toBe(null)
		expect(found[1]).toContain("cartStore.ageClaim")
		expect(found[1]).toContain('cartStore.targetDoctype === "Sales Invoice"')
		expect(sale.split("invoiceData.korvex_age_claim")).toHaveLength(2)
	})

	it("G4 loading a held sale drops the confirmation right after its lines", () => {
		expect(body("handleLoadDraft")).toMatch(
			/cartStore\.invoiceItems = draftData\.items;\s*(?:\/\/[^\n]*\n\s*)*cartStore\.setAgeClaim\(null\);/,
		)
	})

	it("G5 the window blocks the scanner and the product window, and the cart gets both props", () => {
		const dialog = block("<AgeCheckDialog", "/>")
		const shown = dialog.match(/\s(?::model-value|v-model)="([^"]+)"/)
		expect(shown).not.toBe(null)
		const name = shown[1].replace(/\.value$/, "")
		for (const start of ["createScanQueue({", "createQuickItemFlow({"]) {
			const config = block(start, "\n});")
			expect(config.slice(config.indexOf("isBlocked:")), start).toContain(name)
		}
		const cart = block("<InvoiceCart", "/>")
		expect(cart).toContain(":is-age-restricted=")
		expect(cart).toContain(":minimum-age=")
	})

	it("G6 the window is wired to the flow, and the list is loaded, polled and watched", () => {
		const dialog = block("<AgeCheckDialog", "/>")
		expect(dialog).toContain('@confirm="confirmAge"')
		expect(dialog).toContain('@remove="removeRestricted"')
		expect(dialog).toContain(":app-order=")
		expect(sale).toMatch(
			/watch\(\s*\(\) => shiftStore\.profileName,\s*\(profile\) => ageCheck\.load\(profile/,
		)
		expect(body("tick")).toContain("ageCheck.poll(")
		expect(sale).toMatch(
			/watch\(\s*\(\) => ageRestrictedLines\.value\.length > 0,\s*dropStaleClaim,\s*\{ flush: "sync" \}/,
		)
	})
})
