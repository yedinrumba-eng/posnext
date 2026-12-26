import { describe, expect, it } from "vitest"

import {
	activeOffers,
	expandLines,
	normalizeOffers,
	offerClaim,
	planOffers,
	toOfferLines,
} from "./quantityOffers"
// The same table the server runs (spec 092), byte for byte
import CASES from "./quantityOfferCases.json"

// Spec 092b. Pure rules of the quantity offers at the register: the same cents as the server.
const offer = (name, size, price_cents, unit_cents, codes, extra = {}) => ({
	name,
	title: `${size} for ${price_cents}`,
	size,
	price_cents,
	unit_cents,
	valid_from: null,
	valid_upto: null,
	codes,
	...extra,
})

const CHIPS = ["CHIP-A", "CHIP-B", "CHIP-C"]
const OFFER_S = offer("OFFER-S", 3, 200, 79, CHIPS)
const OFFER_C = offer("OFFER-C", 6, 1300, 250, ["BEER-A", "BEER-B"])

const line = (code, qty, unitCents = 79, extra = {}) => ({
	code,
	qty,
	unitCents,
	snap: true,
	blocked: false,
	...extra,
})

const piece = (qty, unitCents, name = "OFFER-S") => ({ qty, unitCents, offer: name })

// A cart line as useInvoice.js leaves it: buildLine plus recalculateItem, without tax
const cartLine = (item_code, quantity, price = 0.79, extra = {}) => ({
	item_code,
	item_name: item_code,
	rate: price,
	price_list_rate: price,
	unit_rate: price,
	quantity,
	discount_amount: 0,
	discount_percentage: 0,
	tax_amount: 0,
	tax_rate: 0,
	amount: quantity * price,
	uom: "Unit",
	stock_uom: "Unit",
	conversion_factor: 1,
	batch_no: undefined,
	serial_no: undefined,
	snap_eligible: 1,
	...extra,
})

// The table is written with the names of the server
const caseLine = ({ unit_cents, ...rest }) => ({ ...rest, unitCents: unit_cents })
const casePieces = (pieces) =>
	pieces === null
		? null
		: pieces.map(({ unit_cents, ...rest }) => ({ ...rest, unitCents: unit_cents }))
const caseCartLine = (entry) =>
	cartLine(entry.code, entry.qty, entry.unit_cents / 100, {
		snap_eligible: entry.snap ? 1 : 0,
		// A discount is one way to block a line
		discount_percentage: entry.blocked ? 10 : 0,
	})

// What is charged, in order: [code, qty, unit cents, offer]
const priced = (lines, plan) =>
	lines.flatMap((entry, i) =>
		plan[i] === null
			? [[entry.code, entry.qty, entry.unitCents, null]]
			: plan[i].map((part) => [entry.code, part.qty, part.unitCents, part.offer]),
	)

const savingOf = (lines, plan) =>
	lines.reduce(
		(total, entry, i) =>
			total +
			(plan[i] ?? []).reduce(
				(sum, part) => sum + part.qty * (entry.unitCents - part.unitCents),
				0,
			),
		0,
	)

const totalOf = (lines, plan) =>
	priced(lines, plan).reduce((sum, [, qty, cents]) => sum + qty * cents, 0)

// Plans the cart and leaves on its lines the fields settleOffers puts there
const withPieces = (cartLines, offers) => {
	const plan = planOffers(toOfferLines(cartLines), offers)
	return cartLines.map((entry, i) => {
		if (plan[i] === null) return entry
		const normal = Math.round(entry.price_list_rate * 100)
		const sum = (cents) => plan[i].reduce((total, part) => total + part.qty * cents(part), 0)
		const name = plan[i].find((part) => part.offer !== null).offer
		return {
			...entry,
			offer_pieces: plan[i],
			offer_title: offers.find((candidate) => candidate.name === name).title,
			offer_saving: sum((part) => normal - part.unitCents) / 100,
			amount: sum((part) => part.unitCents) / 100,
		}
	})
}

describe("quantity offers rules", () => {
	it("Q1: every case of the table gives the pieces and the saving of the server", () => {
		expect(CASES.map((entry) => entry.name.split(":")[0])).toEqual(
			Array.from({ length: 14 }, (_, i) => `V${i + 1}`),
		)
		for (const { name, offers, lines, expected_pieces, expected_saving_cents } of CASES) {
			const input = lines.map(caseLine)
			const plan = planOffers(input, offers)
			expect(plan, name).toEqual(expected_pieces.map(casePieces))
			expect(savingOf(input, plan), name).toBe(expected_saving_cents)
		}

		// One line goes from the higher cent to the lower one and then to the normal price
		expect(planOffers([line("CHIP-A", 1), line("CHIP-B", 3)], [OFFER_S])).toEqual([
			[piece(1, 67)],
			[piece(1, 67), piece(1, 66), piece(1, 79, null)],
		])

		// Both sides of EBT fill a group: each one splits its own cents
		const mixed = [
			line("CHIP-A", 2),
			line("CHIP-B", 3, 79, { snap: false }),
			line("CHIP-C", 1),
		]
		expect(planOffers(mixed, [OFFER_S])).toEqual([
			[piece(2, 67)],
			[piece(2, 67), piece(1, 66)],
			[piece(1, 66)],
		])
		// Only the side that fills a group is touched
		const oneSide = [line("CHIP-A", 4), line("CHIP-B", 2, 79, { snap: false })]
		expect(planOffers(oneSide, [OFFER_S])).toEqual([
			[piece(2, 67), piece(1, 66), piece(1, 79, null)],
			null,
		])

		// Only the first offer that lists the code counts, even when its price does not match
		const first = offer("OFFER-X", 3, 250, 99, ["CHIP-A"])
		expect(planOffers([line("CHIP-A", 3)], [first, OFFER_S])).toEqual([null])
	})

	it("Q2: expanding the lines and planning again gives the same", () => {
		for (const { name, offers, lines } of CASES) {
			const cart = lines.map(caseCartLine)
			const before = toOfferLines(cart)
			const plan = planOffers(before, offers)
			const after = toOfferLines(expandLines(withPieces(cart, offers)))
			const again = planOffers(after, offers)
			expect(priced(after, again), name).toEqual(priced(before, plan))
			expect(savingOf(after, again), name).toBe(savingOf(before, plan))
		}

		const loose = cartLine("OTHER-A", 1, 1.25)
		const split = cartLine("CHIP-A", 4, 0.79, {
			offer_pieces: [piece(2, 67), piece(1, 66), piece(1, 79, null)],
			offer_title: OFFER_S.title,
			offer_saving: 0.37,
			amount: 2.79,
		})
		const last = cartLine("OTHER-B", 2, 2.5, { discount_percentage: 10, amount: 4.5 })
		const source = structuredClone([loose, split, last])
		const rows = expandLines(source)

		// The cart keeps one line per item
		expect(source).toEqual([loose, split, last])
		expect(rows).toHaveLength(5)
		expect(rows[0]).toEqual(loose)
		expect(rows[4]).toEqual(last)

		const expected = [
			{ quantity: 2, price: 0.67, amount: 1.34, korvex_offer: "OFFER-S" },
			{ quantity: 1, price: 0.66, amount: 0.66, korvex_offer: "OFFER-S" },
			{ quantity: 1, price: 0.79, amount: 0.79, korvex_offer: null },
		]
		expected.forEach(({ quantity, price, amount, korvex_offer }, i) => {
			const row = rows[i + 1]
			expect(row).toMatchObject({
				item_code: "CHIP-A",
				uom: "Unit",
				snap_eligible: 1,
				quantity,
				unit_rate: price,
				rate: price,
				price_list_rate: 0.79,
				discount_percentage: 0,
				discount_amount: 0,
			})
			expect(row.amount).toBeCloseTo(amount, 9)
			if (korvex_offer) expect(row.korvex_offer).toBe(korvex_offer)
			else expect(row).not.toHaveProperty("korvex_offer")
			for (const field of ["offer_pieces", "offer_saving", "offer_title"]) {
				expect(row).not.toHaveProperty(field)
			}
		})
	})

	it("Q3: seven units in three lines cost 479 in any order", () => {
		const splits = []
		for (let a = 1; a <= 5; a++) {
			for (let b = 1; a + b <= 6; b++) splits.push([a, b, 7 - a - b])
		}
		expect(splits).toHaveLength(15)

		const orders = [
			[0, 1, 2],
			[0, 2, 1],
			[1, 0, 2],
			[1, 2, 0],
			[2, 0, 1],
			[2, 1, 0],
		]
		for (const quantities of splits) {
			const cart = quantities.map((qty, i) => line(CHIPS[i], qty))
			for (const order of orders) {
				const lines = order.map((i) => cart[i])
				const plan = planOffers(lines, [OFFER_S])
				const label = JSON.stringify(lines.map((entry) => [entry.code, entry.qty]))
				expect(totalOf(lines, plan), label).toBe(479)
				expect(savingOf(lines, plan), label).toBe(74)
			}
		}
	})

	it("Q4: normalizeOffers keeps what is readable and the dates include both ends", () => {
		for (const bad of [null, undefined, "text", [], {}, { offers: {} }, { offers: "x" }]) {
			expect(normalizeOffers(bad)).toBeNull()
		}
		expect(normalizeOffers({ offers: [] })).toEqual([])

		const dated = offer("OFFER-D", 6, 1300, 250, ["BEER-A"], {
			valid_from: "2026-01-10",
			valid_upto: "2026-01-20",
		})
		const broken = [
			null,
			"text",
			{ ...OFFER_S, name: "" },
			{ ...OFFER_S, name: 5 },
			{ ...OFFER_S, title: 5 },
			{ ...OFFER_S, size: "3" },
			{ ...OFFER_S, size: 2.5 },
			{ ...OFFER_S, size: 0 },
			{ ...OFFER_S, price_cents: "200" },
			{ ...OFFER_S, price_cents: 200.5 },
			{ ...OFFER_S, unit_cents: null },
			{ ...OFFER_S, unit_cents: 0 },
			{ ...OFFER_S, valid_from: 5 },
			{ ...OFFER_S, valid_upto: "tomorrow" },
			{ ...OFFER_S, codes: "CHIP-A" },
			{ ...OFFER_S, codes: [5] },
		]
		expect(normalizeOffers({ offers: [OFFER_S, ...broken, dated] })).toEqual([OFFER_S, dated])

		const from = offer("OFFER-F", 3, 200, 79, CHIPS, { valid_from: "2026-01-10" })
		const upto = offer("OFFER-U", 3, 200, 79, CHIPS, { valid_upto: "2026-01-20" })
		const all = [OFFER_S, dated, from, upto]
		const names = (today) => activeOffers(all, today).map((entry) => entry.name)
		expect(names("2026-01-09")).toEqual(["OFFER-S", "OFFER-U"])
		expect(names("2026-01-10")).toEqual(["OFFER-S", "OFFER-D", "OFFER-F", "OFFER-U"])
		expect(names("2026-01-20")).toEqual(["OFFER-S", "OFFER-D", "OFFER-F", "OFFER-U"])
		expect(names("2026-01-21")).toEqual(["OFFER-S", "OFFER-F"])
	})

	it("Q5: toOfferLines reads the cart and marks every blocked line", () => {
		expect(
			toOfferLines([
				cartLine("CHIP-A", 4),
				cartLine("BEER-A", 1.5, 1.15, { snap_eligible: 0 }),
				// Without a list price the rate is the price
				cartLine("OTHER-A", 1, 1.25, { price_list_rate: 0 }),
			]),
		).toEqual([
			line("CHIP-A", 4),
			line("BEER-A", 1.5, 115, { snap: false }),
			line("OTHER-A", 1, 125),
		])

		const reasons = {
			discount: { discount_percentage: 10, discount_amount: 0.08 },
			choice: { korvex_choices: '[{"group":"g1","choice":"c1"}]' },
			detail: { korvex_line_note: "Toasted" },
			extra: { korvex_extra_of: "DISH-A" },
			batch: { batch_no: "BATCH-1" },
			serial: { serial_no: "SERIAL-1" },
			unit: { uom: "Box", conversion_factor: 12 },
		}
		for (const [reason, fields] of Object.entries(reasons)) {
			const [result] = toOfferLines([cartLine("CHIP-A", 3, 0.79, fields)])
			expect(result.blocked, reason).toBe(true)
		}
		// Empty values block nothing
		const empty = {
			korvex_choices: "",
			korvex_line_note: "",
			korvex_extra_of: "",
			batch_no: "",
			serial_no: "",
		}
		expect(toOfferLines([cartLine("CHIP-A", 3, 0.79, empty)])[0].blocked).toBe(false)

		// A dish with extras under it is blocked, and so are the extras
		const block = [
			cartLine("DISH-A", 1, 5),
			cartLine("EXTRA-A", 1, 1, { korvex_extra_of: "DISH-A" }),
			cartLine("EXTRA-B", 1, 1, { korvex_extra_of: "DISH-A" }),
			cartLine("CHIP-A", 3),
			// An extra of a dish that is not right above it does not block this line
			cartLine("EXTRA-A", 1, 1, { korvex_extra_of: "DISH-B" }),
		]
		expect(toOfferLines(block).map((entry) => entry.blocked)).toEqual([
			true,
			true,
			true,
			false,
			true,
		])
	})

	it("Q6: offerClaim names each offer once with the saving, or is null", () => {
		const now = Date.UTC(2026, 0, 15, 14, 30)
		expect(offerClaim([], now)).toBeNull()
		expect(offerClaim([cartLine("CHIP-A", 2), cartLine("OTHER-A", 1, 1.25)], now)).toBeNull()

		const cart = withPieces(
			[
				cartLine("CHIP-A", 4),
				cartLine("OTHER-A", 1, 1.25),
				cartLine("BEER-A", 6, 2.5),
				cartLine("CHIP-B", 2),
			],
			[OFFER_S, OFFER_C],
		)
		const raw = offerClaim(cart, now)
		expect(typeof raw).toBe("string")

		// The server takes exactly these three keys
		const claim = JSON.parse(raw)
		expect(Object.keys(claim).sort()).toEqual(["at", "offers", "saving_cents"])
		expect([...claim.offers].sort()).toEqual(["OFFER-C", "OFFER-S"])
		expect(claim.at).toBe("2026-01-15T14:30:00.000Z")
		// Two groups of chips save 37 each, one group of beers saves 200
		expect(claim.saving_cents).toBe(274)
	})
})
