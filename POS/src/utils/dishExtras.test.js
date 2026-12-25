import { describe, expect, it } from "vitest"

import {
	MAX_KITCHEN_NOTE,
	MAX_LINE_NOTE,
	SEPARATOR_LENGTH,
	addonFields,
	cartBlocks,
	cleanTyped,
	extrasOf,
	normalizeExtras,
	noteRoom,
	quantityFixes,
	readAddons,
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
})
