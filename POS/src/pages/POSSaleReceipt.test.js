import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

// Static checks (the vitest environment is node, there is no DOM), spec 098.
const sale = readFileSync(fileURLToPath(new URL("./POSSale.vue", import.meta.url)), "utf8").replace(
	/\r\n/g,
	"\n",
)
const tr = (text) => text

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
	const to = sale.indexOf(end, from)
	expect(to, end).not.toBe(-1)
	return sale.slice(from, to + end.length)
}

describe("the register and the receipt choice", () => {
	it("G1 the choice reaches the window and the slip setting is loaded and retried", () => {
		expect(block("<PaymentDialog", "/>")).toContain(':receipt-choice="receiptChoice"')

		const source = block("const receiptChoice = computed(", "\n);")
		const build = new Function(
			"computed",
			"shiftStore",
			"posSettingsStore",
			"cartStore",
			`${source}\nreturn receiptChoice;`,
		)
		const choice = (autoPrint, silent, doctype) =>
			build(
				(fn) => fn(),
				{ autoPrintEnabled: autoPrint },
				{ silentPrint: silent },
				{ targetDoctype: doctype },
			)
		expect(choice(true, true, "Sales Invoice")).toBeTruthy()
		expect(choice(false, true, "Sales Invoice")).toBeFalsy()
		expect(choice(true, false, "Sales Invoice")).toBeFalsy()
		expect(choice(true, true, "Sales Order")).toBeFalsy()

		expect(sale).toMatch(/const drawerSlip = useDrawerSlipStore\(\);/)
		expect(sale).toMatch(
			/watch\(\s*\(\) => shiftStore\.profileName,\s*\(profile\) => drawerSlip\.load\(profile\),\s*\{ immediate: true \}/,
		)
		expect(body("tick")).toMatch(/if \(!offlineStore\.isOffline\) drawerSlip\.retry\(\);/)
		expect(body("tick")).not.toContain("await drawerSlip")
	})

	it("G2 without receipt goes before auto print, after the cart is cleared, and prints no receipt", () => {
		const handler = body("handlePaymentCompleted")
		const online = handler.slice(handler.indexOf("await cartStore.submitInvoice()"))
		const without = online.indexOf("if (paymentData.print_receipt === false) {")
		const withIt = online.indexOf("} else if (shiftStore.autoPrintEnabled) {")
		expect(online.indexOf("cartStore.clearCart();")).toBeGreaterThan(-1)
		expect(without).toBeGreaterThan(online.indexOf("cartStore.clearCart();"))
		expect(withIt).toBeGreaterThan(without)
		const branch = online.slice(without, withIt)
		expect(branch).toContain("await finishWithoutReceipt({")
		expect(branch).toContain("payments: paymentData.payments,")
		expect(branch).toContain("slip: drawerSlip.setup,")
		expect(branch).toContain("print: printDrawerSlip,")
		expect(branch).toContain("success: showSuccess,")
		expect(branch).toContain("warn: showWarning,")
		expect(branch).not.toContain("handlePrintInvoice")
		expect(handler).not.toContain("invoiceData.print_receipt")
	})

	it("G3 offline the notice follows the button", () => {
		const source = block("if (autoPrint && paymentData.print_receipt", "\n\t\t\t}\n")
		const run = new Function("autoPrint", "paymentData", "showWarning", "showSuccess", "__", source)
		const notice = (autoPrint, paymentData) => {
			const shown = []
			run(
				autoPrint,
				paymentData,
				(text) => shown.push(["warning", text]),
				(text) => shown.push(["success", text]),
				tr,
			)
			return shown
		}
		const noReceipt = [["warning", "Invoice saved offline. No receipt was printed."]]
		const willSync = [["success", "Invoice saved offline. Will sync when online"]]
		expect(notice(true, {})).toEqual(noReceipt)
		expect(notice(true, { print_receipt: true })).toEqual(noReceipt)
		expect(notice(true, { print_receipt: false })).toEqual(willSync)
		expect(notice(false, {})).toEqual(willSync)
	})

	it("G4 Checkout does not open the window while the last sale is being saved", () => {
		const run = new Function(
			"scansPending",
			"scanQueue",
			"cartStore",
			"shiftStore",
			"uiStore",
			"pendingPaymentAfterCustomer",
			"showWarning",
			"requestPayment",
			"__",
			body("handleProceedToPayment"),
		)
		const proceed = (holds) => {
			const events = []
			run(
				() => false,
				{ holds },
				{ isEmpty: false, customer: "C" },
				{},
				{},
				{},
				(text) => events.push(text),
				() => events.push("payment"),
				tr,
			)
			return events
		}
		expect(proceed(1)).toEqual(["The last sale is still being saved. Wait a moment."])
		expect(proceed(0)).toEqual(["payment"])
	})
})
