import { describe, expect, it } from "vitest"

import {
	MAX_KITCHEN_NOTE,
	MAX_LINE_NOTE,
	SEPARATOR_LENGTH,
	addonFields,
	blockAmount,
	cartBlocks,
	cleanTyped,
	extrasOf,
	lineStep,
	normalizeExtras,
	noteRoom,
	opensWindow,
	quantityFixes,
	readAddons,
	returnExtraState,
	wireFields,
} from "./dishExtras"
import { lineKey } from "./itemOptions"

// Spec 085b. Pure rules of the extras and details of a dish.
const line = (item_code, quantity = 1, extra = {}) => ({ item_code, quantity, ...extra })
const linked = (item_code, dish, quantity = 1) => line(item_code, quantity, { korvex_extra_of: dish })

const CONFIG = {
	extras: ["EXTRA-A", "EXTRA-B"],
	details: [{ label: "Toasted" }, { label: "No onion" }],
}
const NOTHING = { extras: [], details: [], typed: "" }

describe("dish extras rules", () => {
	it("A1: normalizeExtras keeps only what is readable", () => {
		const raw = {
			extras: {
				"DISH-A": ["EXTRA-A", "EXTRA-A", "", 5, null, "EXTRA-B"],
				"DISH-B": ["", null],
				"DISH-C": "EXTRA-A",
			},
			details: {
				"DISH-A": [
					{ label: "Toasted", alt_label: 5 },
					{ label: "" },
					null,
					{ label: "No onion", alt_label: "Alt No onion" },
				],
				"DISH-D": [],
			},
		}
		expect(normalizeExtras(raw)).toEqual({
			extras: { "DISH-A": ["EXTRA-A", "EXTRA-B"] },
			details: {
				"DISH-A": [
					{ label: "Toasted", alt_label: "" },
					{ label: "No onion", alt_label: "Alt No onion" },
				],
				"DISH-D": [],
			},
		})

		const empty = { extras: {}, details: {} }
		for (const bad of [null, undefined, "text", {}, { extras: [], details: 5 }]) {
			expect(normalizeExtras(bad)).toEqual(empty)
		}
	})

	it("A2: noteRoom leaves the choice whole in the kitchen note", () => {
		expect(MAX_LINE_NOTE).toBe(80)
		expect(MAX_KITCHEN_NOTE).toBe(140)
		expect(SEPARATOR_LENGTH).toBe(3)

		expect(noteRoom("")).toBe(80)
		expect(noteRoom("x".repeat(10))).toBe(80)
		expect(noteRoom("x".repeat(57))).toBe(80)
		expect(noteRoom("x".repeat(58))).toBe(79)
		expect(noteRoom("x".repeat(137))).toBe(0)
		expect(noteRoom("x".repeat(200))).toBe(0)
	})

	it("A3: cleanTyped removes markup, controls and long digit groups, and cuts to the room", () => {
		expect(cleanTyped("  well   <done>  ", 80)).toBe("well done")
		expect(cleanTyped("cris\u0007py\u0000", 80)).toBe("crispy")

		expect(cleanTyped("call 809-555-1234 now", 80)).toBe("call now")
		expect(cleanTyped("ref 1234567", 80)).toBe("ref")
		expect(cleanTyped("12.34.56.78 ok", 80)).toBe("ok")
		expect(cleanTyped("12 34 56 7 ok", 80)).toBe("ok")
		// six digits or less stay
		expect(cleanTyped("2 eggs, 123456", 80)).toBe("2 eggs, 123456")

		expect(cleanTyped("abcdef", 3)).toBe("abc")
		expect(cleanTyped("abcdef", 0)).toBe("")
		// a surrogate pair is never split
		expect(cleanTyped("ab\u{1F600}", 3)).toBe("ab")
		expect(cleanTyped("ab\u{1F600}", 4)).toBe("ab\u{1F600}")
	})

	it("A4: addonFields keeps the order of the list, drops strangers and cuts the note", () => {
		const addons = {
			extras: ["EXTRA-B", "EXTRA-Z", "EXTRA-A"],
			details: ["No onion", "Not in the list", "Toasted"],
			typed: "  extra <crispy>  ",
		}
		expect(addonFields(addons, CONFIG, 80)).toEqual({
			korvex_addons: JSON.stringify({
				x: ["EXTRA-A", "EXTRA-B"],
				d: ["Toasted", "No onion"],
				n: "extra crispy",
			}),
			korvex_line_note: "Toasted, No onion, extra crispy",
		})

		// only extras: no note at all
		expect(addonFields({ extras: ["EXTRA-A"], details: [], typed: "" }, CONFIG, 80)).toStrictEqual({
			korvex_addons: JSON.stringify({ x: ["EXTRA-A"], d: [], n: "" }),
		})
		// only typed text
		expect(addonFields({ extras: [], details: [], typed: "crispy" }, CONFIG, 80)).toEqual({
			korvex_addons: JSON.stringify({ x: [], d: [], n: "crispy" }),
			korvex_line_note: "crispy",
		})
		// nothing left
		expect(addonFields({ extras: [], details: [], typed: "   " }, CONFIG, 80)).toEqual({})
		expect(addonFields({ extras: ["EXTRA-Z"], details: ["Other"], typed: "" }, CONFIG, 80)).toEqual({})
		// the note is cut to the room
		const cut = addonFields({ extras: [], details: ["Toasted"], typed: "abcdefghij" }, CONFIG, 12)
		expect(cut.korvex_line_note).toBe("Toasted, abc")
	})

	it("A5: readAddons reads back what addonFields wrote, and junk gives empties", () => {
		const addons = { extras: ["EXTRA-A"], details: ["Toasted"], typed: "crispy" }
		expect(readAddons(addonFields(addons, CONFIG, 80))).toEqual(addons)

		for (const text of [undefined, "", "{bad", "null", "5", "[1]"]) {
			expect(readAddons({ korvex_addons: text })).toEqual(NOTHING)
		}
		expect(readAddons({})).toEqual(NOTHING)
	})

	it("A6: the signature of a dish, a linked extra and a loose one", () => {
		const choices = JSON.stringify([{ group: "side", choice: "rice" }])
		const addons = JSON.stringify({ x: ["EXTRA-A"], d: [], n: "" })

		// without extras nor detail it is the signature of 083b
		expect(lineKey({ item_code: "DISH-A" })).toBe("")
		expect(lineKey({ item_code: "DISH-A", korvex_choices: choices })).toBe(choices)
		expect(lineKey({ item_code: "DISH-A", korvex_addons: "" })).toBe("")

		expect(lineKey({ item_code: "DISH-A", korvex_addons: addons })).toBe(`#${addons}`)
		expect(lineKey({ item_code: "DISH-A", korvex_choices: choices, korvex_addons: addons })).toBe(
			`${choices}#${addons}`,
		)

		expect(lineKey({ item_code: "EXTRA-A", korvex_extra_of: "DISH-A" })).toBe("+DISH-A")
		expect(lineKey({ item_code: "EXTRA-A", korvex_extra_of: "" })).toBe("")
		expect(lineKey({ item_code: "EXTRA-A" })).toBe("")
	})

	it("A7: extrasOf gives the block under a dish and cartBlocks shows every line once", () => {
		const dish = line("DISH-A")
		const first = linked("EXTRA-A", "DISH-A")
		const second = linked("EXTRA-B", "DISH-A")
		const loose = line("EXTRA-A")
		const afterLoose = linked("EXTRA-B", "DISH-A")
		const wrongDish = linked("EXTRA-A", "DISH-B")
		const other = line("DISH-A")
		const third = linked("EXTRA-B", "DISH-A")
		const lines = [dish, first, second, loose, afterLoose, wrongDish, other, third]

		const block = extrasOf(lines, dish)
		expect(block).toHaveLength(2)
		expect(block[0]).toBe(first)
		expect(block[1]).toBe(second)
		expect(extrasOf(lines, other)).toEqual([third])
		expect(extrasOf(lines, loose)).toEqual([])
		expect(extrasOf(lines, first)).toEqual([])
		expect(extrasOf(lines, line("DISH-A"))).toEqual([])

		const blocks = cartBlocks(lines)
		expect(blocks).toEqual([
			{ item: dish, extras: [first, second] },
			{ item: loose, extras: [] },
			{ item: afterLoose, extras: [] },
			{ item: wrongDish, extras: [] },
			{ item: other, extras: [third] },
		])
		const shown = blocks.flatMap((entry) => [entry.item, ...entry.extras])
		expect(shown).toHaveLength(lines.length)
		lines.forEach((entry, index) => expect(shown[index]).toBe(entry))
		expect(cartBlocks([])).toEqual([])
	})

	it("A8: quantityFixes points at the extras to move and wireFields says what travels", () => {
		const dish = line("DISH-A", 3)
		const behind = linked("EXTRA-A", "DISH-A", 1)
		const fine = linked("EXTRA-B", "DISH-A", 3)
		const loose = line("EXTRA-A", 1)
		const orphan = linked("EXTRA-B", "DISH-B", 7)

		const fixes = quantityFixes([dish, behind, fine, loose, orphan])
		expect(fixes).toHaveLength(1)
		expect(fixes[0].line).toBe(behind)
		expect(fixes[0].quantity).toBe(3)
		expect(quantityFixes([dish, fine])).toEqual([])

		expect(wireFields(behind)).toStrictEqual({ korvex_extra_of: "DISH-A" })
		expect(
			wireFields({ item_code: "DISH-A", korvex_line_note: "Toasted", korvex_addons: "{}" }),
		).toStrictEqual({ korvex_line_note: "Toasted" })
		expect(wireFields(loose)).toStrictEqual({})
		expect(wireFields({ item_code: "DISH-A", korvex_line_note: "" })).toStrictEqual({})
	})

	const cartExtra = (item_code, price) => ({
		...linked(item_code, "DISH-A"),
		item_name: item_code,
		price_list_rate: price,
		rate: price,
	})
	const offer = (code, price) => ({ code, name: code, price, item: { item_code: code } })

	it("A9: correcting a line offers every extra it already has, and the key matches the block", () => {
		// EXTRA-B has no price in the register now, EXTRA-C left the list
		const block = [cartExtra("EXTRA-C", 3), cartExtra("EXTRA-B", 1.5)]
		const offeredA = offer("EXTRA-A", 2)
		const step = lineStep(
			{ extras: [offeredA], details: null },
			{ listed: ["EXTRA-B", "EXTRA-A"], details: null, block, saved: NOTHING },
		)

		expect(step.details).toBeNull()
		// the order of the list, then what is not in it
		expect(step.extras.map((extra) => extra.code)).toEqual(["EXTRA-B", "EXTRA-A", "EXTRA-C"])
		expect(step.extras.map((extra) => extra.price)).toEqual([1.5, 2, 3])
		// the item of an extra the line has is the line itself
		expect(step.extras[0].item).toBe(block[1])
		expect(step.extras[1]).toBe(offeredA)
		expect(step.extras[2].item).toBe(block[0])

		// what stays marked is what the key says
		const kept = step.extras.filter((extra) => extra.code !== "EXTRA-A")
		const codes = kept.map((extra) => extra.code)
		const fields = addonFields(
			{ extras: codes, details: [], typed: "" },
			{ extras: codes, details: [] },
			80,
		)
		expect(readAddons(fields).extras).toEqual(kept.map((extra) => extra.item.item_code))

		// nothing offerable any more, but the list still asks: the block is offered alone
		const alone = lineStep(null, { listed: ["EXTRA-B"], details: null, block: [block[1]], saved: NOTHING })
		expect(alone.extras.map((extra) => extra.code)).toEqual(["EXTRA-B"])
	})

	it("A10: a detail that left the list stays offered, and a list that asks nothing gives no step", () => {
		const toasted = { label: "Toasted", alt_label: "" }
		const saved = { extras: [], details: ["Toasted", "Old detail"], typed: "crispy" }
		const step = lineStep(
			{ extras: [], details: [toasted] },
			{ listed: [], details: [toasted], block: [], saved },
		)
		expect(step.details).toEqual([toasted, { label: "Old detail", alt_label: "" }])

		// the dish takes no detail any more but its extras are still listed: the detail is kept
		const gone = lineStep(null, { listed: ["EXTRA-A"], details: null, block: [], saved })
		expect(gone.details.map((detail) => detail.label)).toEqual(["Toasted", "Old detail"])
		const typedOnly = lineStep(null, {
			listed: ["EXTRA-A"],
			details: null,
			block: [],
			saved: { ...NOTHING, typed: "crispy" },
		})
		expect(typedOnly).toEqual({ extras: [], details: [] })

		// the list asks nothing: no step, the line keeps its fields
		const block = [cartExtra("EXTRA-A", 2)]
		expect(lineStep(null, { listed: [], details: null, block, saved })).toBeNull()
		// nothing to offer and nothing on the line
		expect(lineStep(null, { listed: ["EXTRA-A"], details: null, block: [], saved: NOTHING })).toBeNull()
	})

	it("A11: in a return the quantity of the dish never marks an extra again", () => {
		const dish = { selected: true, return_qty: 2 }
		const takenOut = { selected: false, return_qty: 1, quantity: 3 }

		expect(returnExtraState(dish, takenOut, false)).toEqual({ selected: false, return_qty: 2 })
		// the mark of the dish changed: the extra follows it
		expect(returnExtraState(dish, takenOut, true)).toEqual({ selected: true, return_qty: 2 })
		expect(
			returnExtraState({ selected: false, return_qty: 2 }, { ...takenOut, selected: true }, true),
		).toEqual({ selected: false, return_qty: 2 })
		// never above what was sold, never below 1
		expect(returnExtraState({ selected: true, return_qty: 5 }, takenOut, false).return_qty).toBe(3)
		expect(returnExtraState({ selected: true, return_qty: 0 }, takenOut, false).return_qty).toBe(1)
	})

	it("A12: the window opens only when there is something to ask, never for an app order", () => {
		const step = { extras: [], details: [] }
		expect(opensWindow(null, [], null)).toBe(false)
		expect(opensWindow(null, [{ id: "side" }], null)).toBe(true)
		expect(opensWindow(null, [], step)).toBe(true)
		expect(opensWindow({ order_id: "A" }, [{ id: "side" }], step)).toBe(false)
	})

	it("A13: blockAmount adds the dish and its extras, each with its own amount", () => {
		const priced = (item_code, rate, quantity = 1, extra = {}) =>
			line(item_code, quantity, { rate, amount: rate * quantity, ...extra })
		const under = { korvex_extra_of: "DISH-A" }
		const block = (quantity) => ({
			item: priced("DISH-A", 16, quantity),
			extras: [priced("EXTRA-A", 2, quantity, under), priced("EXTRA-B", 4, quantity, under)],
		})
		expect(blockAmount(block(1))).toBe(22)
		expect(blockAmount(block(2))).toBe(44)
		// without an amount: rate by its own quantity
		expect(blockAmount({ item: line("DISH-A", 2, { rate: 16 }), extras: [] })).toBe(32)
		// an extra without its dish above gives only its own money
		const orphan = priced("EXTRA-A", 2, 1, under)
		expect(blockAmount(cartBlocks([orphan])[0])).toBe(2)

		const lines = [block(2).item, ...block(2).extras, priced("DISH-B", 5), orphan]
		const total = cartBlocks(lines).reduce((sum, entry) => sum + blockAmount(entry), 0)
		expect(total).toBe(lines.reduce((sum, entry) => sum + entry.amount, 0))
	})

	it("A14: the digit cases shared with the server (DIGIT_CASES)", () => {
		const DIGIT_CASES = [
			["llamar 347/555/1234", "llamar"],
			["347.555.1234 ya", "ya"],
			["347 555 1234", ""],
			["(347) 555-1234 ok", "( ok"],
			["347_555_1234", ""],
			["347*555#1234", ""],
			["tel \uff18\uff10\uff19\uff15\uff15\uff15\uff11 ya", "tel ya"],
			["\u0663\u0664\u0667\u0665\u0665\u0665\u0661", ""],
			["1/2, 1/2, 1/2, 1/2", ""],
			["1/2 y 1/2", "1/2 y 1/2"],
			["2 huevos, 3 tostadas", "2 huevos, 3 tostadas"],
			["mesa 123456", "mesa 123456"],
			["recoger 12/26 5:30", "recoger 12/26 5:30"],
			["347:555:1234", "347:555:1234"],
			["1\u00f12\u00f13\u00f14\u00f15\u00f16\u00f17", "1\u00f12\u00f13\u00f14\u00f15\u00f16\u00f17"],
			["2\u00bd tazas", "2 1/2 tazas"],
			["\uff1cb\uff1esal", "bsal"],
		]
		expect(DIGIT_CASES).toHaveLength(17)
		for (const [input, expected] of DIGIT_CASES) {
			const clean = cleanTyped(input, 80)
			expect(clean, input).toBe(expected)
			expect(cleanTyped(clean, 80), `twice: ${input}`).toBe(expected)
		}
	})
})
