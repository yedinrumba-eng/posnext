import { afterEach, describe, expect, it } from "vitest"
import { choiceLabel, choicesLabel, itemLabel, labelMatches, labelPair } from "./itemLabel"

// Spec 084. Names of dishes, extras and choices in the language of the register.
// The dictionary is the one of the register: key = "text:context", value = the translation.
const setDictionary = (dictionary) => {
	globalThis.translatedMessages = dictionary
}

afterEach(() => {
	delete globalThis.translatedMessages
})

describe("itemLabel", () => {
	it("L1: a name with a row is translated, a name without one stays as it came", () => {
		setDictionary({ "Plato A:POS Item": "Dish A" })
		expect(itemLabel("Plato A")).toBe("Dish A")
		expect(itemLabel("Plato B")).toBe("Plato B")
	})

	it("L2: a missing, null, numeric or empty name gives an empty string", () => {
		setDictionary({ "Plato A:POS Item": "Dish A" })
		expect(itemLabel(null)).toBe("")
		expect(itemLabel(undefined)).toBe("")
		expect(itemLabel(42)).toBe("")
		expect(itemLabel({})).toBe("")
		expect(itemLabel("")).toBe("")
	})

	it("L3: a {0} in the name is never replaced and the keys are not touched", () => {
		const dictionary = { "Plato {0}:POS Item": "Dish {0}" }
		setDictionary(dictionary)
		expect(itemLabel("Plato {0}")).toBe("Dish {0}")
		expect(itemLabel("Plato {1} {0}")).toBe("Plato {1} {0}")
		expect(dictionary).toEqual({ "Plato {0}:POS Item": "Dish {0}" })
	})

	it("L4: the bare key, another context or an empty row do not count", () => {
		setDictionary({
			"Plato A": "Wrong bare",
			"Plato A:POS Choice": "Wrong choice",
			"Plato A:POS Item Group": "Wrong group",
			"Plato B:POS Item": "",
			"Plato C:POS Item": 7,
			"Opción A:POS Item": "Wrong item",
		})
		expect(itemLabel("Plato A")).toBe("Plato A")
		expect(itemLabel("Plato B")).toBe("Plato B")
		expect(itemLabel("Plato C")).toBe("Plato C")
		expect(choiceLabel("Opción A")).toBe("Opción A")
	})

	it("L5: without a dictionary nothing throws and every name stays", () => {
		for (const missing of [undefined, null]) {
			setDictionary(missing)
			expect(itemLabel("Plato A")).toBe("Plato A")
			expect(choiceLabel("Opción A")).toBe("Opción A")
			expect(choicesLabel("Opción A + Opción B / Lado A")).toBe("Opción A + Opción B / Lado A")
			expect(labelPair({ label: "Opción A", alt_label: "Choice A" })).toEqual({ main: "Opción A", sub: "Choice A" })
			expect(labelMatches([{ item_code: "A", item_name: "Plato A" }], "dish")).toEqual([])
		}
	})

	it("L6: choicesLabel keeps its separators, translates the pieces it can, and labelPair picks main and sub", () => {
		setDictionary({
			"Opción A:POS Choice": "Choice A",
			"Opción B:POS Choice": "Choice B",
			"Lado A:POS Choice": "Side A",
			"Opción C:POS Choice": "Choice C",
		})
		expect(choiceLabel("Opción A")).toBe("Choice A")
		expect(choiceLabel("Opción X")).toBe("Opción X")
		// all pieces have a row
		expect(choicesLabel("Opción A + Opción B / Lado A")).toBe("Choice A + Choice B / Side A")
		// a piece without a row stays as it came and the rest is translated
		expect(choicesLabel("Opción A + Opción X / Lado A")).toBe("Choice A + Opción X / Side A")

		// with a row: the translation is big and the stored label is the small one
		expect(labelPair({ label: "Opción A", alt_label: "Alt A" })).toEqual({ main: "Choice A", sub: "Opción A" })
		// without a row: the label is big and the alt label is the small one
		expect(labelPair({ label: "Opción X", alt_label: "Alt X" })).toEqual({ main: "Opción X", sub: "Alt X" })
		// equal to main, or missing: no small label
		expect(labelPair({ label: "Opción Y", alt_label: "Opción Y" })).toEqual({ main: "Opción Y", sub: "" })
		expect(labelPair({ label: "Opción Z" })).toEqual({ main: "Opción Z", sub: "" })
		expect(labelPair({ label: "Opción C", alt_label: "Choice C" })).toEqual({ main: "Choice C", sub: "Opción C" })
	})

	it("L7: labelMatches finds by words in any order, case and accents, and leaves out what has no translation", () => {
		setDictionary({
			"Plato A:POS Item": "Fried Dish A",
			"Plato B:POS Item": "Fried Crème B",
			"Dish D:POS Item": "Dish D",
		})
		const items = [
			{ item_code: "A", item_name: "Plato A" },
			{ item_code: "B", item_name: "Plato B" },
			{ item_code: "C", item_name: "Plato C" },
			{ item_code: "D", item_name: "Dish D" },
		]
		const codes = (term) => labelMatches(items, term).map((item) => item.item_code)
		expect(codes("fried")).toEqual(["A", "B"])
		expect(codes("dish fried")).toEqual(["A"])
		expect(codes("FRIED dish")).toEqual(["A"])
		expect(codes("creme")).toEqual(["B"])
		expect(codes("CRÈME fried")).toEqual(["B"])
		// "Dish D" has a row equal to its stored name, "Plato C" has no row: both stay out
		expect(codes("dish")).toEqual(["A"])
		expect(codes("plato c")).toEqual([])
		expect(codes("fried zzz")).toEqual([])
	})

	it("L8: a term without letters, or items that are not an array, give an empty list", () => {
		setDictionary({ "Plato A:POS Item": "Fried Dish 2" })
		const items = [{ item_code: "A", item_name: "Plato A" }]
		expect(labelMatches(items, "fried")).toHaveLength(1)
		expect(labelMatches(items, "2")).toEqual([])
		expect(labelMatches(items, "12 34")).toEqual([])
		expect(labelMatches(items, "-")).toEqual([])
		expect(labelMatches(items, "   ")).toEqual([])
		expect(labelMatches(items, "")).toEqual([])
		expect(labelMatches(null, "fried")).toEqual([])
		expect(labelMatches(undefined, "fried")).toEqual([])
		expect(labelMatches({}, "fried")).toEqual([])
		expect(labelMatches("Plato A", "fried")).toEqual([])
	})
})
