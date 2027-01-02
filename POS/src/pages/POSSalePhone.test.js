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

describe("the register charges a phone order (spec 099c3)", () => {
	it("G3 the window charges, the strip puts it back and an empty cart drops the link", () => {
		expect(sale).toContain('@charge="handleChargePhoneOrder"')
		const list = readFileSync(
			fileURLToPath(new URL("../components/sale/PhoneOrdersDialog.vue", import.meta.url)),
			"utf8",
		)
		expect(list).toContain(`@click="emit('charge', order)"`)
		expect(body("handleChargePhoneOrder").trimStart()).toMatch(/^if \(scansPending\(\)\) return;/)
		expect(sale).toContain('{{ __("Charging phone order {0}", [phoneOrderLabel]) }}')
		expect(sale).toContain('@click="handlePutBack"')
		expect(body("handlePutBack")).toContain("cartStore.clearCart();")
		const start = sale.indexOf("() => cartStore.isEmpty")
		expect(sale.slice(start, start + 300)).toContain("cartStore.setPhoneOrder(null);")
	})

	it("G4 the payment window gets the order, and the list is read again after the sale", () => {
		expect(sale).toContain(':phone-order="cartStore.phoneOrder"')
		// without waiting for it
		const paid = body("handlePaymentCompleted")
		const read = paid.indexOf("phoneOrders.refreshNow(shiftStore.profileName, offlineStore.isOffline);")
		expect(read).toBeGreaterThan(paid.indexOf("await cartStore.submitInvoice()"))
		expect(paid).not.toContain("await phoneOrders.")
	})

	it("G4 an offline sale queues the id of the order, never its name", () => {
		const branch = sale.indexOf("if (offlineStore.isOffline) {", sale.indexOf("function handlePaymentCompleted("))
		const start = sale.indexOf("const invoiceData = {", branch)
		const end = sale.indexOf("await offlineStore.saveInvoiceOffline(invoiceData);", start)
		const build = new Function(
			"cartStore",
			"shiftStore",
			"paymentData",
			"customerValue",
			`${sale.slice(start, end)}\nreturn invoiceData;`,
		)
		const queued = (phoneOrder, targetDoctype = "Sales Invoice") =>
			build(
				{
					offerRows: () => [],
					offerClaimNow: () => null,
					payments: [],
					salesTeam: [],
					phoneOrder,
					targetDoctype,
				},
				{},
				{ kitchen_order_type: null },
				"CUST-A",
			)
		const data = queued({ request_id: "uuid-1", customer_name: "Person" })
		expect(data.korvex_phone_order).toBe("uuid-1")
		expect(data).not.toHaveProperty("korvex_order_type")
		expect(JSON.stringify(data)).not.toContain("Person")
		expect(queued(null)).not.toHaveProperty("korvex_phone_order")
		expect(queued({ request_id: "uuid-1" }, "Sales Order")).not.toHaveProperty("korvex_phone_order")
	})

	it("G5 no Hold with a phone order, and a draft replaces it without keeping it", async () => {
		const page = (phoneOrder) => {
			const deps = {
				scansPending: () => false,
				cartStore: {
					phoneOrder,
					isEmpty: false,
					invoiceItems: [],
					setAppOrder: vi.fn(),
					setPhoneOrder: vi.fn(),
					setAgeClaim: vi.fn(),
					setCustomer: vi.fn(),
					rebuildIncrementalCache: vi.fn(),
				},
				draftsStore: {
					saveDraftInvoice: vi.fn(async () => null),
					loadDraft: vi.fn(async () => ({ items: [] })),
				},
				appOrders: { missing: [] },
				handlePutBack: vi.fn(() => {
					deps.cartStore.isEmpty = true
				}),
				showWarning: vi.fn(),
				showError: vi.fn(),
				__: (text) => text,
				computeCartHash: () => "",
				uiStore: {},
				log: { error: vi.fn() },
			}
			const code = ["handleSaveDraft", "handleLoadDraft"].map(source).join("\n")
			const handlers = new Function(
				...Object.keys(deps),
				`let previousCartHash = ""\n${code}\nreturn { hold: handleSaveDraft, load: handleLoadDraft }`,
			)(...Object.values(deps))
			return { ...deps, ...handlers }
		}

		const held = page({ request_id: "r1" })
		await held.hold()
		expect(held.draftsStore.saveDraftInvoice).not.toHaveBeenCalled()
		expect(held.showWarning).toHaveBeenCalledWith(
			"This phone order is already saved. Tap Put back instead.",
		)

		const loaded = page({ request_id: "r1" })
		await loaded.load({ draft_id: "d1" })
		expect(loaded.handlePutBack).toHaveBeenCalledTimes(1)
		expect(loaded.draftsStore.saveDraftInvoice).not.toHaveBeenCalled()
		expect(loaded.draftsStore.loadDraft).toHaveBeenCalled()
		expect(loaded.log.error).not.toHaveBeenCalled()
	})
})

describe("the link of a phone order on the register (spec 099c3)", () => {
	const run = (names, deps, result) =>
		new Function(
			...Object.keys(deps),
			`let previousCartHash = ""\n${names.map(source).join("\n")}\nreturn ${result}`,
		)(...Object.values(deps))

	it("G6 editing a queued sale brings its order back, listed or only by its id", async () => {
		const LISTED_ORDER = { request_id: "r1", tickets: [] }
		for (const [queuedId, found, expected] of [
			["r1", LISTED_ORDER, [[LISTED_ORDER]]],
			["r1", null, [[{ request_id: "r1" }]]],
			[undefined, null, []],
		]) {
			const deps = {
				posSettingsStore: { allowDeleteOfflineInvoice: true },
				cartStore: {
					clearCart: vi.fn(),
					setCustomer: vi.fn(),
					addItem: vi.fn(),
					setPhoneOrder: vi.fn(),
				},
				shiftStore: {},
				phoneOrders: { find: vi.fn(() => found) },
				phoneMissing: { value: ["old"] },
				offlineStore: { deleteOfflineInvoice: vi.fn(async () => {}) },
				computeCartHash: () => "",
				showSuccess: vi.fn(),
				__: (text) => text,
				log: { error: vi.fn() },
			}
			const edit = run(["handleEditOfflineInvoice"], deps, "handleEditOfflineInvoice")
			await edit({ id: 1, data: { items: [{ quantity: 1 }], korvex_phone_order: queuedId } })
			expect(deps.log.error).not.toHaveBeenCalled()
			expect(deps.cartStore.setPhoneOrder.mock.calls).toEqual(expected)
			expect(deps.phoneMissing.value).toEqual([])
			expect(deps.offlineStore.deleteOfflineInvoice).toHaveBeenCalledWith(1)
		}
	})

	it("G7 no Sales Order with a phone order, and no phone order into a Sales Order", () => {
		const cart = readFileSync(
			fileURLToPath(new URL("../components/sale/InvoiceCart.vue", import.meta.url)),
			"utf8",
		)
		expect(cart.split(':disabled="Boolean(cartStore.phoneOrder)"')).toHaveLength(3)
		expect(sale).toContain(`:can-charge="cartStore.targetDoctype === 'Sales Invoice'"`)
		expect(body("handleChargePhoneOrder")).toContain(
			'if (cartStore.targetDoctype !== "Sales Invoice") return;',
		)
	})

	it("G8 closing the shift puts the order back; a queued sale is followed", () => {
		for (const phoneOrder of [{ request_id: "r1" }, null]) {
			const deps = {
				cartStore: { phoneOrder },
				handlePutBack: vi.fn(),
				uiStore: {},
				showSuccess: vi.fn(),
				__: (text) => text,
				logoutAfterClose: { value: false },
				setTimeout: vi.fn(),
				openShiftDialog: vi.fn(),
			}
			run(["handleShiftClosed"], deps, "handleShiftClosed")()
			expect(deps.handlePutBack).toHaveBeenCalledTimes(phoneOrder ? 1 : 0)
		}
		expect(sale).toContain(
			"phoneOrders.followQueue(pending, shiftStore.profileName, offlineStore.isOffline)",
		)
	})
})

describe("the register says when an emptied cart lets a phone order go (spec 099c3)", () => {
	it("G9 only an order still linked is warned about; after a sale or a clear it is silent", () => {
		const start = sale.indexOf("(empty) => {", sale.indexOf("() => cartStore.isEmpty,"))
		const callback = sale.slice(start, sale.indexOf("\n);", start))
		for (const phoneOrder of [{ request_id: "r1" }, null]) {
			const deps = {
				cartStore: { phoneOrder, setAppOrder: vi.fn(), setPhoneOrder: vi.fn() },
				appOrders: {},
				phoneMissing: { value: [] },
				showWarning: vi.fn(),
				__: (text) => text,
			}
			new Function(...Object.keys(deps), `return ${callback}`)(...Object.values(deps))(true)
			expect(deps.cartStore.setPhoneOrder).toHaveBeenCalledWith(null)
			expect(deps.showWarning.mock.calls).toEqual(
				phoneOrder
					? [["The order went back to Phone orders. To charge it, load it again. Do not add it by hand."]]
					: [],
			)
		}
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
