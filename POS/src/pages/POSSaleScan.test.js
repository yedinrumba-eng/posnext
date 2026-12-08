import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

// Static checks (the vitest environment is node, there is no DOM), spec 073d.
const read = (relative) =>
	readFileSync(fileURLToPath(new URL(relative, import.meta.url)), "utf8").replace(/\r\n/g, "\n")

// Body of `function NAME(`: from its opening brace to the first closing brace at column 0.
function body(source, name) {
	const start = source.search(new RegExp(`function ${name}\\(`))
	if (start === -1) throw new Error(`function ${name} not found`)
	const open = source.indexOf("{", start)
	return source.slice(open + 1, source.indexOf("\n}", open))
}

describe("a scanned item without another unit goes straight to the cart", () => {
	it("handleItemSelected asks for a unit only through hasUomChoice", () => {
		const sale = read("./POSSale.vue")
		expect(sale).toContain('import { hasUomChoice } from "@/utils/uomChoice";')
		const handler = body(sale, "handleItemSelected")
		expect(handler).toContain("if (hasUomChoice(item)) {")
		expect(handler).not.toContain("item_uoms")
		const order = [
			"item.has_variants",
			"hasUomChoice(item)",
			"item.has_batch_no || item.has_serial_no",
			"cartStore.addItem(item, 1, false, shiftStore.currentProfile)",
		].map((text) => handler.indexOf(text))
		expect(order.every((index) => index !== -1)).toBe(true)
		expect(order).toEqual([...order].sort((a, b) => a - b))
	})
})

// Spec 073g: the scan queue lives in POSSale and gates the actions that would leave scanned items behind.
describe("scanned items are never left behind", () => {
	it("P1 four actions stop while scans are pending and two others do not open the payment", () => {
		const sale = read("./POSSale.vue")
		for (const name of [
			"handleProceedToPayment",
			"handleSaveDraft",
			"handleLoadDraft",
			"handleChargeAppOrder",
		]) {
			expect(body(sale, name).trimStart(), name).toMatch(/^if \(scansPending\(\)\) return;/)
		}
		for (const name of ["handleCustomerSelected", "handleErrorRetry"]) {
			expect(body(sale, name), name).toContain(
				"if (!scansPending()) uiStore.showPaymentDialog = true;",
			)
			expect(body(sale, name).split("uiStore.showPaymentDialog = true;"), name).toHaveLength(2)
		}
		const scansPending = body(sale, "scansPending")
		expect(scansPending).toContain("scanQueue.pending === 0")
		expect(scansPending).toContain(
			'showWarning(__("Wait until the scanned items are in the cart."));',
		)
	})

	it("P2 the selector gets the queue, clearCart and unmount empty it, and four windows block it", () => {
		const sale = read("./POSSale.vue")
		expect(sale).toContain('import { createScanQueue } from "@/utils/scanQueue";')
		expect(sale).toMatch(/<ItemsSelector[^>]*:scan-queue="scanQueue"/)
		expect(sale).toMatch(
			/cartStore\.\$onAction\(\(\{ name \}\) => \{\s*if \(name === "clearCart"\) scanQueue\.clear\(\);/,
		)
		expect(sale).toContain("onUnmounted(() => scanQueue.clear());")
		const start = sale.indexOf("const scanQueue = createScanQueue({")
		expect(start).not.toBe(-1)
		const config = sale.slice(start, sale.indexOf("\n});", start))
		const blocked = config.slice(config.indexOf("isBlocked:"))
		for (const window of [
			"weightDialogOpen.value",
			"uiStore.showItemSelectionDialog",
			"uiStore.showBatchSerialDialog",
			"uiStore.showPaymentDialog",
		]) {
			expect(blocked, window).toContain(window)
		}
	})

	it("P3 handlePaymentCompleted holds the queue from its first line and lets go after each clearCart and in a finally", () => {
		const handler = body(read("./POSSale.vue"), "handlePaymentCompleted")
		expect(handler.trimStart()).toMatch(/^const releaseScans = scanQueue\.hold\(\);\s*try \{/)
		expect(handler.match(/cartStore\.clearCart\(\);/g)).toHaveLength(2)
		expect(handler.match(/cartStore\.clearCart\(\);\n\s*releaseScans\(\);/g)).toHaveLength(2)
		expect(handler).toMatch(/\} finally \{\s*releaseScans\(\);\s*\}\s*$/)
	})

	it("P4 handleItemSelected checks stock before the Auto-add block, and that goes before the variants check", () => {
		const handler = body(read("./POSSale.vue"), "handleItemSelected")
		expect(handler.match(/\/\/ Auto-add mode/g)).toHaveLength(1)
		const stock = handler.indexOf("settingsStore.shouldEnforceStockValidation()")
		const autoAdd = handler.indexOf("// Auto-add mode")
		const variants = handler.indexOf("// Check for variants")
		expect(stock).not.toBe(-1)
		expect(autoAdd).not.toBe(-1)
		expect(variants).not.toBe(-1)
		expect(stock).toBeLessThan(autoAdd)
		expect(autoAdd).toBeLessThan(variants)
	})

	it("P5 scansPending also stops for a code that is still being scanned", () => {
		const scansPending = body(read("./POSSale.vue"), "scansPending")
		expect(scansPending).toContain("const unfinished = itemsSelectorRef.value?.scanUnfinished() === true;")
		expect(scansPending).toContain("if (scanQueue.pending === 0 && !unfinished) return false;")
	})
})
