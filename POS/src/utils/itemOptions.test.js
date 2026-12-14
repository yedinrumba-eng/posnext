import { describe, expect, it } from "vitest"
import { choiceFields, findTwin, lineKey, matchesLine, normalizeOptions } from "./itemOptions"

// Spec 083b. Pure rules of the dish options: the line signature, the match and the list cleaning.
const GROUPS = [
	{
		id: "meat-1",
		label: "Meat 1",
		alt_label: "Alt Meat 1",
		family: "Meat",
		choices: [
			{ id: "beef", label: "Beef", alt_label: "Alt Beef" },
			{ id: "chicken", label: "Chicken", alt_label: "" },
		],
	},
	{
		id: "meat-2",
		label: "Meat 2",
		alt_label: "",
		family: "Meat",
		choices: [
			{ id: "beef", label: "Beef", alt_label: "" },
			{ id: "chicken", label: "Chicken", alt_label: "" },
		],
	},
	{
		id: "side",
		label: "Side",
		alt_label: "Alt Side",
		family: "Side",
		choices: [
			{ id: "rice", label: "Rice", alt_label: "" },
			{ id: "beans", label: "Beans", alt_label: "" },
		],
	},
]

const SIGN_A = JSON.stringify([{ group: "meat-1", choice: "beef" }])
const SIGN_B = JSON.stringify([{ group: "meat-1", choice: "chicken" }])

describe("itemOptions", () => {
	it("U1: normalizeOptions keeps whole dishes and drops a dish with one broken group", () => {
		const raw = {
			items: {
				"DISH-A": GROUPS,
				// a group without family: the whole dish goes
				"DISH-B": [GROUPS[0], { ...GROUPS[1], family: "" }],
				// a group without a label
				"DISH-C": [{ ...GROUPS[0], label: "" }],
				// a group without an id
				"DISH-D": [{ ...GROUPS[0], id: undefined }],
				// a group without choices
				"DISH-E": [{ ...GROUPS[0], choices: [] }],
				// a group whose only choice has no label
				"DISH-F": [{ ...GROUPS[0], choices: [{ id: "beef", label: "" }] }],
				// a group whose family is not a string
				"DISH-G": [{ ...GROUPS[0], family: 7 }],
			},
		}
		expect(normalizeOptions(raw)).toEqual({ "DISH-A": GROUPS })

		// an alt_label that is not a string becomes ""
		const loose = normalizeOptions({
			items: {
				"DISH-A": [
					{
						id: "meat-1",
						label: "Meat 1",
						alt_label: null,
						family: "Meat",
						choices: [{ id: "beef", label: "Beef", alt_label: 5 }],
					},
				],
			},
		})
		expect(loose).toEqual({
			"DISH-A": [
				{
					id: "meat-1",
					label: "Meat 1",
					alt_label: "",
					family: "Meat",
					choices: [{ id: "beef", label: "Beef", alt_label: "" }],
				},
			],
		})
	})

	it("U2: the signature is the ids in the order of the list, whatever the order of the picks", () => {
		const fields = choiceFields(GROUPS, { side: "rice", "meat-2": "chicken", "meat-1": "beef" })
		expect(fields.korvex_choices).toBe(
			JSON.stringify([
				{ group: "meat-1", choice: "beef" },
				{ group: "meat-2", choice: "chicken" },
				{ group: "side", choice: "rice" },
			]),
		)
		expect(lineKey({ korvex_choices: fields.korvex_choices })).toBe(fields.korvex_choices)
		// a partial pick is a valid signature
		expect(choiceFields(GROUPS, { side: "beans" }).korvex_choices).toBe(
			JSON.stringify([{ group: "side", choice: "beans" }]),
		)
	})

	it("U3: the text joins labels of the same family with + and families with /", () => {
		expect(choiceFields(GROUPS, { "meat-1": "beef", "meat-2": "chicken", side: "rice" }).korvex_choices_text).toBe(
			"Beef + Chicken / Rice",
		)
		// the same meat twice is a valid pick
		expect(choiceFields(GROUPS, { "meat-1": "beef", "meat-2": "beef", side: "beans" }).korvex_choices_text).toBe(
			"Beef + Beef / Beans",
		)
		expect(choiceFields(GROUPS, { side: "rice" }).korvex_choices_text).toBe("Rice")
		expect(choiceFields(GROUPS, { "meat-1": "chicken" }).korvex_choices_text).toBe("Chicken")
	})

	it("U4: matchesLine with null, empty and signature keys; lineKey only reads strings", () => {
		const plain = { item_code: "DISH-A", uom: "Nos" }
		const signed = { item_code: "DISH-A", uom: "Nos", korvex_choices: SIGN_A }
		// no key: any line of the code, as today
		expect(matchesLine(plain, "DISH-A")).toBe(true)
		expect(matchesLine(signed, "DISH-A")).toBe(true)
		expect(matchesLine(signed, "DISH-A", null, null)).toBe(true)
		expect(matchesLine(signed, "DISH-A", null, undefined)).toBe(true)
		// empty key: only the line without a choice
		expect(matchesLine(plain, "DISH-A", null, "")).toBe(true)
		expect(matchesLine(signed, "DISH-A", null, "")).toBe(false)
		// signature key: only that signature
		expect(matchesLine(signed, "DISH-A", null, SIGN_A)).toBe(true)
		expect(matchesLine(signed, "DISH-A", null, SIGN_B)).toBe(false)
		expect(matchesLine(plain, "DISH-A", null, SIGN_A)).toBe(false)
		// the code and the uom still count
		expect(matchesLine(signed, "DISH-X", null, SIGN_A)).toBe(false)
		expect(matchesLine(signed, "DISH-A", "Nos", SIGN_A)).toBe(true)
		expect(matchesLine(signed, "DISH-A", "Box", SIGN_A)).toBe(false)

		expect(lineKey(signed)).toBe(SIGN_A)
		expect(lineKey(plain)).toBe("")
		expect(lineKey({ korvex_choices: 5 })).toBe("")
		expect(lineKey({ korvex_choices: null })).toBe("")
		expect(lineKey({ korvex_choices: { group: "meat-1" } })).toBe("")
	})

	it("U5: findTwin gives another line with the same code, uom and key, or null", () => {
		const x = { item_code: "DISH-A", uom: "Nos", korvex_choices: SIGN_A }
		const y = { item_code: "DISH-A", uom: "Nos", korvex_choices: SIGN_B }
		const z = { item_code: "DISH-A", uom: "Box", korvex_choices: SIGN_B }
		const w = { item_code: "DISH-A", uom: "Nos" }
		const other = { item_code: "DISH-X", uom: "Nos", korvex_choices: SIGN_B }
		const lines = [x, y, z, w, other]

		expect(findTwin(lines, x, SIGN_B)).toBe(y)
		// the only line with that key is the line itself
		expect(findTwin(lines, y, SIGN_B)).toBeNull()
		// the other uom and the other code never match
		expect(findTwin([x, z, other], x, SIGN_B)).toBeNull()
		expect(findTwin(lines, x, "no-such-key")).toBeNull()
		// the empty key finds the line without a choice
		expect(findTwin(lines, x, "")).toBe(w)
	})

	it("U6: empty or foreign picks give {}", () => {
		expect(choiceFields(GROUPS, {})).toEqual({})
		expect(choiceFields(GROUPS, { ghost: "beef" })).toEqual({})
		expect(choiceFields(GROUPS, { "meat-1": "nope" })).toEqual({})
		expect(choiceFields([], { "meat-1": "beef" })).toEqual({})
	})

	it("U7: an unknown id is ignored and the rest stays", () => {
		const fields = choiceFields(GROUPS, { "meat-1": "beef", "meat-2": "nope", ghost: "rice" })
		expect(fields).toEqual({
			korvex_choices: JSON.stringify([{ group: "meat-1", choice: "beef" }]),
			korvex_choices_text: "Beef",
		})
	})

	it("U8: unreadable input never throws", () => {
		for (const bad of [
			null,
			undefined,
			42,
			"text",
			[],
			{},
			{ items: null },
			{ items: [] },
			{ items: "x" },
			{ items: { "DISH-A": "x" } },
			{ items: { "DISH-A": [null] } },
			{ items: { "DISH-A": [{ id: "meat-1" }] } },
		]) {
			expect(() => normalizeOptions(bad)).not.toThrow()
			expect(normalizeOptions(bad)).toEqual({})
		}
		for (const picks of [null, undefined, "beef", 7, ["beef"]]) {
			expect(() => choiceFields(GROUPS, picks)).not.toThrow()
			expect(choiceFields(GROUPS, picks)).toEqual({})
		}
		expect(lineKey(null)).toBe("")
		expect(lineKey(undefined)).toBe("")
	})
})
