import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it, vi } from "vitest"

// Static checks (the vitest environment is node, there is no DOM), spec 099c.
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

describe("the register sends a phone order to the kitchen", () => {
	it("G1 pending scans, a sale being saved or no internet stop before the window opens", () => {
		const open = body("handleSendToKitchen")
		expect(open.trimStart()).toMatch(/^if \(scansPending\(\)\) return;/)
		const order = [
			"scanQueue.holds > 0",
			"The last sale is still being saved. Wait a moment.",
			"offlineStore.isOffline",
			"No internet. This order cannot be sent or saved as pending. Tell the kitchen in person.",
			"phoneSendOpen.value = true;",
		].map((text) => open.indexOf(text))
		expect(order.every((index) => index !== -1)).toBe(true)
		expect(order).toEqual([...order].sort((a, b) => a - b))
		expect(open).not.toContain("phoneOrders.send(")
	})

	it("G2 only a confirmed send empties the cart; a reason keeps the window and the cart", () => {
		const send = body("handlePhoneSend")
		const reason = send.slice(send.indexOf('if (result.status !== "ok")'), send.indexOf("phoneSendOpen.value = false;"))
		expect(reason).toContain("phoneReasonKey(result.status)")
		expect(reason).toContain("return;")
		expect(reason).not.toContain("clearCart")
		expect(send.match(/cartStore\.clearCart\(\);/g)).toHaveLength(1)
		expect(send.indexOf("cartStore.clearCart();")).toBeGreaterThan(send.indexOf("phoneSendOpen.value = false;"))
		// the cart goes only when it is still what was sent, with its held draft
		expect(send).toContain("JSON.stringify(phoneLines(cartStore.invoiceItems)) === JSON.stringify(sent.lines)")
		expect(send).toContain("draftsStore.deleteDraft(")
		expect(send).toContain("quoted_cents: Math.round(cartStore.grandTotal * 100)")

		const cart = sale.slice(sale.indexOf("<InvoiceCart"), sale.indexOf("/>", sale.indexOf("<InvoiceCart")))
		expect(cart).toContain(':show-send-to-kitchen="showSendToKitchen"')
		expect(cart).toContain('@send-to-kitchen="handleSendToKitchen"')
		expect(body("tick")).toContain("phoneOrders.poll(shiftStore.profileName, offlineStore.isOffline)")
	})

	it("G3 a send not confirmed keeps the button, whatever the cart", () => {
		expect(sale).toContain("unsure: phoneOrders.pendingSend?.unsure === true,")
	})
})

describe("the register lists the open phone orders (spec 099c2)", () => {
	it("G4 the menu entry follows App orders and shows while there is something to charge", () => {
		expect(sale).toContain("phoneOrders.enabled || phoneOrders.orders.length > 0")
		const app = sale.indexOf('@click="uiStore.showAppOrdersDialog = true"')
		const phone = sale.indexOf('@click="uiStore.showPhoneOrdersDialog = true"')
		expect(phone).toBeGreaterThan(app)
		expect(phone).toBeLessThan(sale.indexOf('@click="uiStore.showHistoryDialog = true"'))
		expect(sale).toContain('v-if="showPhoneOrders"')
		expect(sale).toContain("{{ phoneOrders.orders.length }}")
		const cart = sale.slice(sale.indexOf("<InvoiceCart"), sale.indexOf("/>", sale.indexOf("<InvoiceCart")))
		expect(cart).toContain('@show-phone-orders="uiStore.showPhoneOrdersDialog = true"')

		const ui = readFileSync(fileURLToPath(new URL("../stores/posUI.js", import.meta.url)), "utf8")
		expect(ui).toContain('useDialog("phoneOrders")')
		expect(ui).toContain("showPhoneOrdersDialog.value = false")
	})

	it("G5 the band joins the phone rows and opening the window reads the list", () => {
		expect(sale).toContain("...phoneOrders.kitchenRows,")
		expect(sale).toContain('@phone-retry="handlePhoneRetry"')
		expect(sale).toContain('@phone-told="handlePhoneTold"')
		expect(sale).toContain(':phone-busy="phoneOrders.busy"')
		const start = sale.indexOf("() => uiStore.showPhoneOrdersDialog")
		expect(start).toBeGreaterThan(-1)
		expect(sale.slice(start, start + 200)).toContain(
			"phoneOrders.refreshNow(shiftStore.profileName, offlineStore.isOffline)",
		)
	})

	it("G6 the window gets back what the server said about a void", () => {
		expect(sale).toContain('@void="handlePhoneVoid"')
		expect(body("handlePhoneVoid")).toContain("done(await phoneOrders.voidOrder(order, reason, foodMade))")
	})
})

// The functions of the page, run with fakes (spec 099d)
function source(name) {
	const found = sale.match(new RegExp(`^(?:async )?function ${name}\\(`, "m"))
	if (!found) throw new Error(`function ${name} not found`)
	return sale.slice(found.index, sale.indexOf("\n}", found.index) + 2)
}

function register({ offline = false, answer = { status: "failed" }, fails = false } = {}) {
	const deps = {
		offlineStore: { isOffline: offline },
		phoneOrders: { markLeft: vi.fn(async () => answer) },
		printBagSlip: vi.fn(async () => {
			if (fails) throw new Error("Print view timed out")
		}),
		showWarning: vi.fn(),
		__: (text, values) => (values ? text.replace("{0}", values[0]) : text),
		orderNumber: (order) => order.number ?? "",
		formatCurrencyUtil: (amount, currency) => `${currency} ${amount.toFixed(2)}`,
		shiftStore: { profileCurrency: "USD" },
	}
	const code = ["bagTexts", "printBag", "handlePhoneOrderLeft", "handlePhoneOrderReprint"]
		.map(source)
		.join("\n")
	const handlers = new Function(
		...Object.keys(deps),
		`${code}\nreturn { left: handlePhoneOrderLeft, reprint: handlePhoneOrderReprint }`,
	)(...Object.values(deps))
	return { ...deps, ...handlers, warnings: () => deps.showWarning.mock.calls.map(([text]) => text) }
}

const LISTED = { request_id: "r1", quoted_cents: 1250, opened_at: "2027-01-01 11:05:00", left_at: null }
const OUT = { ...LISTED, left_at: "2027-01-01 11:40:00" }
const NOT_SAVED =
	"The slip was printed, but the system did not save that it left. Tap It left again when the internet is back."
const NOT_PRINTED = "It is marked as out, but the slip did not print. Tap Print slip again."
const NEITHER =
	"The slip did not print and the system did not save that it left. Tap It left again, or write the slip by hand."

describe("the register prints the bag slip (spec 099d)", () => {
	it("M3 without internet or without answer the bag does not wait", async () => {
		expect(sale).toContain('@left="handlePhoneOrderLeft"')
		expect(sale).toContain('@reprint="handlePhoneOrderReprint"')

		const off = register({ offline: true })
		await off.left(LISTED)
		expect(off.phoneOrders.markLeft).not.toHaveBeenCalled()
		expect(off.printBagSlip).toHaveBeenCalledWith(LISTED, {
			number: "No number yet",
			kind: "By delivery",
			time: "11:05",
			total: "Total: USD 12.50",
			address: "Address",
			phone: "Phone",
		})
		expect(off.warnings()).toEqual([NOT_SAVED])

		const lost = register()
		await lost.left(LISTED)
		expect(lost.phoneOrders.markLeft).toHaveBeenCalledWith("r1")
		expect(lost.printBagSlip.mock.calls[0][0]).toBe(LISTED)
		expect(lost.warnings()).toEqual([NOT_SAVED])

		const saved = register({ answer: { status: "ok", order: OUT } })
		await saved.left(LISTED)
		expect(saved.printBagSlip.mock.calls[0][0]).toBe(OUT)
		await saved.reprint(OUT)
		expect(saved.phoneOrders.markLeft).toHaveBeenCalledTimes(1)
		expect(saved.printBagSlip).toHaveBeenCalledTimes(2)
		expect(saved.warnings()).toEqual([])

		const closed = [
			["not_open", "That order was already charged or voided."],
			["not_delivery", "That order is not for delivery."],
			["busy", null],
		]
		for (const [status, text] of closed) {
			const page = register({ answer: { status } })
			await page.left(LISTED)
			expect(page.printBagSlip, status).not.toHaveBeenCalled()
			expect(page.warnings()).toEqual(text ? [text] : [])
		}
	})

	it("M6 a printer that fails says what was saved", async () => {
		const saved = register({ answer: { status: "ok", order: OUT }, fails: true })
		await saved.left(LISTED)
		await saved.reprint(OUT)
		expect(saved.warnings()).toEqual([NOT_PRINTED, NOT_PRINTED])

		for (const page of [register({ offline: true, fails: true }), register({ fails: true })]) {
			await page.left(LISTED)
			expect(page.warnings()).toEqual([NEITHER])
		}
	})
})
