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
			too_many_open: "There are too many open phone orders. Charge or void one first.",
			no_kitchen_lines: "Nothing in this order is for the kitchen.",
			not_sellable: "One product cannot go in a phone order. Remove it and try again.",
			no_price: "One product cannot go in a phone order. Remove it and try again.",
			first_not_sent:
				"The first order has not reached the kitchen yet. Wait or tell them in person.",
			not_open: "That order is no longer open.",
			off: "Phone orders are turned off.",
			shift_closed: "The shift is closed. Open it and try again.",
			below_minimum:
				"This order is below the delivery minimum. Add something or choose Pick up.",
			already_left: "That order already left. Make a new order.",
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
