import { describe, expect, it } from "vitest"
import data from "./giftOfferCases.json"
import {
	expandGift,
	giftClaim,
	normalizeGiftOffers,
	pickAppGift,
	pickGift,
	spentCents,
	toGiftLines,
	weekdayIn,
} from "./giftOffers"

// Spec 094b. The pure rules of the gift at the register; the vectors are the ones of the server.
const ZONE = "America/New_York"
const SAT = data.offers.SAT
const AT = Date.parse("2027-01-09T17:00:00Z")
const cents = (value) => Math.round(value * 100)

// What is missing on a line of the vectors (contract of spec 094)
const full = (line) => ({
	extra_of: null,
	list_cents: line.unit_cents,
	blocked: false,
	in_offer: false,
	...line,
})

const cartLine = (item_code, quantity, price, extra = {}) => ({
	item_code,
	quantity,
	rate: price,
	price_list_rate: price,
	unit_rate: price,
	amount: quantity * price,
	discount_amount: 0,
	discount_percentage: 0,
	uom: "Unit",
	stock_uom: "Unit",
	...extra,
})

describe("gift offer rules", () => {
	it("K1: every shared vector gives the same gift", () => {
		expect(data.cases).toHaveLength(24)
		for (const entry of data.cases) {
			const offers = entry.offers.map((name) => data.offers[name])
			const picked = pickGift(entry.lines.map(full), offers, entry.weekday)
			expect(picked, entry.name).toEqual(entry.expected)
		}
		expect(data.app_cases).toHaveLength(11)
		for (const entry of data.app_cases) {
			const picked = pickAppGift(entry.lines.map(full), entry.code, entry.triggers)
			expect(picked, entry.name).toEqual(entry.expected)
		}

		// by hand: G06 is 2x10.00 + 2x2.00 + 2x3.00; G16 is 1.335 x 22.47 = 29.99745, half up
		const spent = (prefix) =>
			spentCents(data.cases.find((entry) => entry.name.startsWith(prefix)).lines.map(full), SAT.triggers)
		expect(spent("G06")).toBe(3000)
		expect(spent("G07")).toBe(2500)
		expect(spent("G16")).toBe(3000)
		expect(spent("G17")).toBe(2800)
	})

	it("K2: expanding the picked line and picking again gives the same gift", () => {
		const cart = [
			cartLine("FRY-A", 2, 15),
			cartLine("SODA-A", 3, 4, { gift_offer: "SAT", gift_title: "Free soda", gift_saving: 4, amount: 8 }),
		]
		const expected = { position: 1, offer: "SAT", saving_cents: 400 }
		expect(pickGift(toGiftLines(cart), [SAT], 6)).toEqual(expected)

		const rows = expandGift(cart)
		expect(rows).toHaveLength(3)
		expect(pickGift(toGiftLines(rows), [SAT], 6)).toEqual(expected)
	})

	it("K3: the weekday is the one of the time zone of the server", () => {
		const day = (iso) => weekdayIn(ZONE, Date.parse(iso))
		expect(day("2027-01-09T04:59:59Z")).toBe(5)
		expect(day("2027-01-09T05:00:00Z")).toBe(6)
		expect(day("2027-01-10T04:59:59Z")).toBe(6)
		expect(day("2027-01-10T05:00:00Z")).toBe(7)
		// summer time: midnight is at 04:00 UTC
		expect(day("2027-03-20T04:00:00Z")).toBe(6)

		for (const zone of ["Nowhere/City", "", null, undefined]) {
			expect(weekdayIn(zone, AT), String(zone)).toBeNull()
		}
	})

	it("K4: the list of the server is cleaned, field by field", () => {
		const answer = { offers: [SAT], time_zone: ZONE, server_now: "2027-01-09T17:00:00Z" }
		expect(normalizeGiftOffers(answer)).toEqual(answer)

		const broken = [
			null,
			{},
			{ ...answer, offers: "x" },
			{ ...answer, time_zone: "Nowhere/City" },
			{ ...answer, time_zone: undefined },
			{ ...answer, server_now: "soon" },
			{ ...answer, server_now: undefined },
		]
		for (const raw of broken) expect(normalizeGiftOffers(raw), JSON.stringify(raw)).toBeNull()

		const many = Array.from({ length: 201 }, (_, i) => `FRY-${i}`)
		const bad = [
			{ name: 1 },
			{ title: null },
			{ weekday: 0 },
			{ weekday: 8 },
			{ weekday: "6" },
			{ min_cents: 0 },
			{ min_cents: 30.5 },
			{ gift_cents: 0 },
			{ gift_cents: "400" },
			{ triggers: [] },
			{ triggers: "FRY-A" },
			{ triggers: [1] },
			{ triggers: many },
			{ gifts: [] },
			{ gifts: null },
			{ gifts: ["FRY-A"] },
		]
		for (const change of bad) {
			const result = normalizeGiftOffers({ ...answer, offers: [{ ...SAT, ...change }, data.offers.TEA] })
			expect(result.offers, JSON.stringify(change).slice(0, 80)).toEqual([data.offers.TEA])
		}
		const limit = { ...SAT, triggers: many.slice(0, 200) }
		expect(normalizeGiftOffers({ ...answer, offers: [limit] }).offers).toEqual([limit])
	})

	it("K5: the cart lines carry price charged, list price, blocked and quantity offer", () => {
		const gift = (code, qty, unit_cents, list_cents, extra = {}) => ({
			code,
			extra_of: null,
			qty,
			unit_cents,
			list_cents,
			blocked: false,
			in_offer: false,
			...extra,
		})
		const lines = toGiftLines([
			cartLine("FRY-A", 2, 15, { unit_rate: 13.5, discount_percentage: 10, discount_amount: 3 }),
			cartLine("FRY-B", 1, 12),
			cartLine("TOP-A", 1, 2, { korvex_extra_of: "FRY-B" }),
			cartLine("SODA-A", 3, 4, { offer_pieces: [{ qty: 3, unitCents: 333, offer: "OFFER-S" }] }),
			cartLine("SODA-A", 1, 4),
			// the free unit of a split: it travels with rate 0 and its list price
			cartLine("SODA-B", 1, 4, { rate: 0, unit_rate: 0 }),
			{ item_code: "WATER-A", quantity: 1, rate: 1.25 },
		])
		expect(lines).toEqual([
			gift("FRY-A", 2, 1350, 1500, { blocked: true }),
			gift("FRY-B", 1, 1200, 1200, { blocked: true }),
			gift("TOP-A", 1, 200, 200, { extra_of: "FRY-B", blocked: true }),
			gift("SODA-A", 3, 400, 400, { in_offer: true }),
			gift("SODA-A", 1, 400, 400, { in_offer: true }),
			gift("SODA-B", 1, 0, 400),
			gift("WATER-A", 1, 125, 125),
		])
	})

	it("K6: the marked line travels as one free unit and the rest at the normal price", () => {
		const mark = { gift_offer: "SAT", gift_title: "Free soda", gift_saving: 4 }
		const dish = cartLine("FRY-A", 2, 15)
		const free = {
			item_code: "SODA-A",
			quantity: 1,
			unit_rate: 0,
			rate: 0,
			amount: 0,
			discount_amount: 0,
			discount_percentage: 0,
			price_list_rate: 4,
			korvex_gift_offer: "SAT",
		}
		const expectClean = (row) => {
			for (const field of ["gift_offer", "gift_title", "gift_saving"]) {
				expect(row).not.toHaveProperty(field)
			}
		}

		const one = expandGift([cartLine("SODA-A", 1, 4, { ...mark, amount: 0 }), dish])
		expect(one).toHaveLength(2)
		expect(one[0]).toMatchObject(free)
		expectClean(one[0])
		expect(one[1]).toEqual(dish)

		const marked = cartLine("SODA-A", 3, 4, { ...mark, amount: 8 })
		const before = JSON.stringify(marked)
		const three = expandGift([dish, marked])
		expect(three).toHaveLength(3)
		expect(three[0]).toEqual(dish)
		expect(three[1]).toMatchObject(free)
		expect(three[2]).toMatchObject({ item_code: "SODA-A", quantity: 2, rate: 4, price_list_rate: 4 })
		expect(cents(three[2].amount)).toBe(800)
		expect(three[2]).not.toHaveProperty("korvex_gift_offer")
		expectClean(three[1])
		expectClean(three[2])
		// the cart line is not changed
		expect(JSON.stringify(marked)).toBe(before)
	})

	it("K7: the claim names the offer, the hour and the saving in cents", () => {
		const marked = (gift_saving) => cartLine("SODA-A", 2, gift_saving, { gift_offer: "SAT", gift_saving })
		expect(giftClaim([cartLine("FRY-A", 2, 15), marked(4)], AT)).toBe(
			'{"offer":"SAT","at":"2027-01-09T17:00:00.000Z","saving_cents":400}',
		)
		expect(JSON.parse(giftClaim([marked(4.25)], AT)).saving_cents).toBe(425)
		expect(giftClaim([cartLine("FRY-A", 2, 15), cartLine("SODA-A", 1, 4)], AT)).toBeNull()
		expect(giftClaim([], AT)).toBeNull()
	})
})
