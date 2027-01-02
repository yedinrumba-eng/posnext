import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import {
	PHONE_METHOD,
	addableOrders,
	canSendPhone,
	deliveryShort,
	listCents,
	orderNumber,
	phoneLines,
	phoneNotices,
	phoneReasonKey,
} from "./phoneOrders"

const csv = readFileSync(
	fileURLToPath(new URL("../../../pos_next/translations/es.csv", import.meta.url)),
	"utf8",
)

const dish = (extra = {}) => ({
	item_code: "DISH",
	item_group: "Kitchen",
	quantity: 1,
	uom: "Nos",
	rate: 5,
	price_list_rate: 5,
	...extra,
})
const soda = (extra = {}) => dish({ item_code: "SODA", item_group: "Drinks", ...extra })
const open = (code, extra = {}) => ({ left_at: null, tickets: [{ short_code: code }], ...extra })

describe("phone order rules", () => {
	it("P1: one row per cart line with the options, the note and the extra, never a price", () => {
		const rows = phoneLines([
			dish({ quantity: 2, korvex_choices: '[{"c":"a"}]', korvex_line_note: "no onion" }),
			soda({ korvex_extra_of: "DISH", korvex_line_note: "", korvex_choices: undefined }),
		])
		expect(rows).toEqual([
			{
				item_code: "DISH",
				qty: 2,
				uom: "Nos",
				korvex_choices: '[{"c":"a"}]',
				korvex_line_note: "no onion",
			},
			{ item_code: "SODA", qty: 1, uom: "Nos", korvex_extra_of: "DISH" },
		])
		expect(PHONE_METHOD).toBe("korvexcio.bodega.phone_order_api.")
	})

	it("P2: when the button shows, and which orders take more", () => {
		const base = {
			enabled: true,
			items: [dish()],
			groups: ["Kitchen"],
			targetDoctype: "Sales Invoice",
			appOrder: null,
			phoneOrder: null,
			orders: [],
		}
		const table = [
			[{}, true],
			[{ enabled: false }, false],
			[{ items: [] }, false],
			[{ items: [], orders: [open("014")] }, false],
			[{ targetDoctype: "Sales Order" }, false],
			[{ appOrder: { order_id: "a" } }, false],
			[{ phoneOrder: { request_id: "p" } }, false],
			[{ items: [soda()] }, false],
			[{ items: [soda()], orders: [open("014")] }, true],
			[{ items: [soda()], orders: [open(null)] }, false],
			[{ items: [soda()], orders: [open("014", { left_at: "2027-01-01 10:00:00" })] }, false],
			[{ groups: [] }, false],
		]
		for (const [change, expected] of table) {
			expect(canSendPhone({ ...base, ...change }), JSON.stringify(change)).toBe(expected)
		}

		const good = open("014")
		const late = { left_at: null, tickets: [{ short_code: null }, { short_code: "021" }] }
		const gone = open("015", { left_at: "2027-01-01 10:00:00" })
		expect(addableOrders([good, late, gone, { left_at: null, tickets: [] }])).toEqual([good])
	})

	it("P3: the kitchen numbers of the tickets", () => {
		expect(orderNumber(open("014"))).toBe("#014")
		expect(
			orderNumber({ tickets: [{ short_code: "014" }, { short_code: null }, { short_code: "021" }] }),
		).toBe("#014 + #021")
		expect(orderNumber(open(null))).toBe("")
		expect(orderNumber({})).toBe("")
	})

	it("P4: every reason has its text, in the Spanish file", () => {
		const other = "The order was not sent. Tell the kitchen in person."
		const table = {
			too_many_open: "There are too many orders to charge. Charge or void one first.",
			no_kitchen_lines: "Nothing in this order is for the kitchen.",
			not_sellable: "One product cannot go in an order to charge. Remove it and try again.",
			no_price: "One product cannot go in an order to charge. Remove it and try again.",
			first_not_sent:
				"The first order has not reached the kitchen yet. Wait or tell them in person.",
			not_open: "That order is no longer open.",
			off: "Orders to charge are turned off.",
			shift_closed: "The shift is closed. Open it and try again.",
			below_minimum:
				"This order is below the delivery minimum. Add something or choose Pick up.",
			already_left: "That order already left. Make a new order.",
			too_many_tickets: "This order cannot take more additions. Make a new order.",
			bad_request: other,
			failed: other,
			refused: other,
			constructor: other,
		}
		for (const [reason, key] of Object.entries(table)) {
			expect(phoneReasonKey(reason), reason).toBe(key)
			expect(csv, key).toContain(`\n"${key}","`)
		}
	})

	it("P5: the list total is the sum of the server, before offers and gift", () => {
		// the cases of `line_cents` in spec 099b
		const cases = [
			[9.99, 1, 999],
			[3.33, 3, 999],
			[6.495, 1, 650],
			[4.99, 0.5, 250],
			[4, 1.125, 450],
			[0, 3, 0],
		]
		for (const [price, quantity, cents] of cases) {
			const line = dish({ price_list_rate: price, rate: price, quantity })
			expect(listCents([line]), `${price} x ${quantity}`).toBe(cents)
		}
		// without a list price the rate counts
		expect(listCents([dish({ price_list_rate: undefined, rate: 2.5 })])).toBe(250)
		// an offer lowers the rate from 10.50 to 9.50: the list price still counts
		expect(listCents([dish({ price_list_rate: 10.5, rate: 9.5 })])).toBe(1050)
		expect(deliveryShort([dish({ price_list_rate: 10.5, rate: 9.5 })], 1000)).toBe(0)
		// a free gift counts at its list price
		expect(listCents([dish(), soda({ price_list_rate: 1.5, rate: 0 })])).toBe(650)
		expect(deliveryShort([dish({ price_list_rate: 9.99 })], 1000)).toBe(1)
		expect(deliveryShort([dish({ price_list_rate: 10 })], 1000)).toBe(0)
		expect(deliveryShort([], 0)).toBe(0)
	})
})

describe("notices before charging a phone order", () => {
	const asked = (item_code, qty, item_group = "Kitchen") => ({
		item_code,
		item_name: `Name ${item_code}`,
		item_group,
		qty,
	})
	const inCart = (item_code, quantity, item_group = "Kitchen") => ({
		item_code,
		item_name: `Name ${item_code}`,
		item_group,
		quantity,
	})
	const order = {
		quoted_cents: 1250,
		tickets: [
			{ status: "Enviado", items: [asked("DISH", 1)] },
			{ status: "Enviado", items: [asked("DISH", 1), asked("SODA", 1, "Drinks")] },
		],
	}
	const same = [inCart("DISH", 2), inCart("SODA", 1, "Drinks")]
	const notices = (items, total = 12.5) => phoneNotices({ order, items, groups: ["Kitchen"], total })

	it("N1: the total changed from one cent", () => {
		expect(notices(same)).toEqual({ totalChanged: false, sameItems: true, added: [], removed: [] })
		expect(notices(same, 12.500000001).totalChanged).toBe(false)
		expect(notices(same, 12.51).totalChanged).toBe(true)
		expect(notices(same, 12.49).totalChanged).toBe(true)
		expect(notices(same, 12.51).sameItems).toBe(true)
	})

	it("N2: an added dish is named; an added store item is not", () => {
		expect(notices([inCart("DISH", 3), same[1]]).added).toEqual(["Name DISH"])
		expect(notices([...same, inCart("OTHER", 1)]).added).toEqual(["Name OTHER"])
		const soda = notices([inCart("DISH", 2), inCart("SODA", 2, "Drinks")])
		expect(soda).toMatchObject({ sameItems: false, added: [], removed: [] })
	})

	it("N3: a removed dish is named", () => {
		expect(notices([inCart("DISH", 1), same[1]])).toMatchObject({
			sameItems: false,
			added: [],
			removed: ["Name DISH"],
		})
		expect(notices([same[1]]).removed).toEqual(["Name DISH"])
		expect(notices([same[0]])).toMatchObject({ sameItems: false, removed: [] })
	})

	it("N4: a ticket that never reached the kitchen goes with the charge, and a changed total stays apart", () => {
		const late = { ...order, tickets: [order.tickets[0], { ...order.tickets[1], status: "No aplica" }] }
		const found = phoneNotices({ order: late, items: same, groups: ["Kitchen"], total: 11 })
		expect(found).toEqual({
			totalChanged: true,
			sameItems: true,
			added: ["Name DISH"],
			removed: [],
		})
	})

	it("every text of spec 099c3 is in the Spanish file", () => {
		const keys = [
			"Clear the cart first to charge that order.",
			"That order to charge is no longer open. The list was updated.",
			"Charging order {0}",
			"Put back",
			"Not loaded: {0}. Add them by hand.",
			"This order is already saved. Tap Put back instead.",
			"The customer was told {0}. Today it is {1}. Charge {1}.",
			"New for the kitchen, it goes out when you charge: {0}",
			"Removed: {0}. Tell the kitchen in person.",
			"The bag slip said {0}. Today the system charges {1}. Charge {1}: the shift will close {2} off. The owner sees both totals.",
			"Orders still to charge: {0}. You can close the shift. They stay open for the next one.",
			"And {0} more",
			"Out for delivery, not charged: {0}. You can close the shift. The money goes to the shift that charges it.",
		]
		for (const key of keys) expect(csv, key).toContain(`\n"${key}","`)
	})

	it("the register calls them orders to charge, in both languages and once each", () => {
		const rows = [
			["In the store", "En la tienda"],
			["Pick up", "Recoger"],
			["By delivery", "Delivery"],
			["Orders to charge", "Órdenes por cobrar"],
			["No orders to charge.", "No hay órdenes por cobrar."],
			["Order to charge {0}", "Orden por cobrar {0}"],
			["Charging order {0}", "Cobrando la orden {0}"],
			["Orders to charge are turned off.", "Las órdenes por cobrar están apagadas."],
		]
		for (const [key, spanish] of rows) {
			expect(csv, key).toContain(`\n"${key}","${spanish}",""`)
			expect(csv.split(`\n"${key}",`), key).toHaveLength(2)
		}
		// no key of the old name stays behind
		expect(csv).not.toMatch(/^"[^"]*phone orders?\b/im)
	})
})
