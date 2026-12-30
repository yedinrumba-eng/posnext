import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import {
	PRICE_TYPE_MAX,
	createNameGuard,
	nameProblem,
	pressPrice,
	resultAction,
	shouldAutoOpen,
} from "./quickItem"

// Spec 086b: the name and the price never take data from the scanner.

// A name field: every key passes through the guard, and only the ones it lets go are written.
function field(start = "") {
	const guard = createNameGuard()
	const state = { text: start }
	state.press = (key, timeStamp) => {
		const result = guard.key({ key, timeStamp }, state.text)
		if (!result.prevent && key.length === 1) state.text += key
		if (result.text !== null) state.text = result.text
		return result
	}
	return state
}

const STATUSES = [
	"missing",
	"created",
	"priced",
	"ready",
	"needs_price",
	"needs_price_owner",
	"pending_price",
	"disabled",
	"ambiguous",
	"off",
	"bad_code",
	"unsupported_code",
	"bad_name",
	"group_not_allowed",
	"bad_price",
	"price_too_high",
	"needs_cost",
	"daily_limit",
	"failed",
	"unreachable",
	"made_up_status",
]

describe("quickItem", () => {
	it("U1 a burst of 13 digits and Enter in the middle of a name leaves the text as it was", () => {
		const name = field()
		;[..."Coca "].forEach((key, index) => name.press(key, 1000 + index * 200))
		;[..."0041331024808"].forEach((key, index) => name.press(key, 3000 + index * 10))
		const enter = name.press("Enter", 3000 + 13 * 10)
		expect(name.text).toBe("Coca ")
		expect(enter.prevent).toBe(true)
		name.press("x", 5000)
		expect(name.text).toBe("Coca x")
	})

	it("U2 writing 7UP 12 at human speed is not touched, and every Enter is stopped", () => {
		const name = field()
		;[..."7UP 12"].forEach((key, index) => {
			expect(name.press(key, 1000 + index * 150).prevent).toBe(false)
		})
		expect(name.text).toBe("7UP 12")
		expect(name.press("Enter", 9000).prevent).toBe(true)
		// four digits typed slowly are not a burst
		;[..."2026"].forEach((key, index) => name.press(key, 10000 + index * 101))
		expect(name.text).toBe("7UP 122026")
	})

	it("U3 nameProblem and pressPrice", () => {
		expect(nameProblem("ab")).toBe("short")
		expect(nameProblem("  a   ")).toBe("short")
		expect(nameProblem("1 a")).toBe("short")
		expect(nameProblem("Soda 123456")).toBe("digits")
		expect(nameProblem("Soda <b>")).toBe("chars")
		expect(nameProblem("Soda 12345")).toBe(null)
		expect(nameProblem("7UP 12")).toBe(null)

		let cents = 0
		for (const key of ["1", "2", "9"]) cents = pressPrice(cents, key, 5000)
		expect(cents).toBe(129)
		expect(pressPrice(501, "0", 5000)).toBe(501)
		expect(pressPrice(500, "0", 5000)).toBe(5000)
		expect(pressPrice(129, "back", 5000)).toBe(12)
		expect(pressPrice(129, "clear", 5000)).toBe(0)
		expect(pressPrice(0, "0", 5000)).toBe(0)
		expect(pressPrice(0, "back", 5000)).toBe(0)
	})

	it("U4 shouldAutoOpen, one row per condition", () => {
		const base = {
			enabled: true,
			offline: false,
			pending: 0,
			blocked: false,
			windowOpen: false,
			code: "999999999994",
			opened: new Set(),
		}
		expect(shouldAutoOpen(base)).toBe(true)
		const rows = [
			{ enabled: false },
			{ offline: true },
			{ pending: 1 },
			{ blocked: true },
			{ windowOpen: true },
			{ code: undefined },
			{ opened: new Set(["999999999994"]) },
		]
		for (const row of rows) {
			expect(shouldAutoOpen({ ...base, ...row }), Object.keys(row)[0]).toBe(false)
		}
	})

	it("U5 resultAction for every status and an unknown one", () => {
		const kinds = Object.fromEntries(STATUSES.map((status) => [status, resultAction(status).kind]))
		expect(kinds).toEqual({
			missing: "form",
			created: "sell",
			priced: "sell",
			ready: "sell",
			needs_price: "price",
			needs_price_owner: "stop",
			pending_price: "stop",
			disabled: "stop",
			ambiguous: "stop",
			off: "stop",
			bad_code: "stop",
			unsupported_code: "stop",
			bad_name: "field",
			group_not_allowed: "field",
			bad_price: "field",
			price_too_high: "field",
			needs_cost: "stop",
			daily_limit: "stop",
			failed: "stop",
			unreachable: "stop",
			made_up_status: "stop",
		})
		expect(resultAction("made_up_status").message).toBe("The product was not saved. Tell the owner.")
		expect(resultAction(undefined).kind).toBe("stop")
		expect(resultAction("toString").message).toBe("The product was not saved. Tell the owner.")
	})

	it("U6 every message has its row in es.csv", () => {
		const csv = readFileSync(
			fileURLToPath(new URL("../../../pos_next/translations/es.csv", import.meta.url)),
			"utf8",
		).replace(/\r/g, "")
		const messages = STATUSES.map((status) => resultAction(status).message).filter(Boolean)
		expect(messages.length).toBeGreaterThan(0)
		for (const message of messages) {
			expect(csv.includes(`\n"${message}",`), message).toBe(true)
		}
	})

	it("U7 the two size answers are field errors, and their texts have a row in es.csv", () => {
		expect(resultAction("bad_size")).toEqual({
			kind: "field",
			message: "Write a valid size, or tap No size.",
		})
		expect(resultAction("name_too_long")).toEqual({
			kind: "field",
			message: "The name and the size are too long together. Make them shorter.",
		})
		const csv = readFileSync(
			fileURLToPath(new URL("../../../pos_next/translations/es.csv", import.meta.url)),
			"utf8",
		).replace(/\r/g, "")
		const texts = ["Size", resultAction("bad_size").message, resultAction("name_too_long").message]
		for (const text of texts) {
			expect(csv.includes(`\n"${text}",`), text).toBe(true)
		}
	})

	it("U8 the new texts have a row in es.csv, and the price can be typed past the server limit", () => {
		const csv = readFileSync(
			fileURLToPath(new URL("../../../pos_next/translations/es.csv", import.meta.url)),
			"utf8",
		).replace(/\r/g, "")
		const texts = [
			"Write a valid size, or tap No size.",
			"No size",
			"Size: write it or tap No size",
			"The highest price here is {0}. Tell the owner.",
			"Missing: {0}",
		]
		for (const text of texts) {
			expect(csv.includes(`\n"${text}",`), text).toBe(true)
		}
		expect(csv.includes('\n"Write a valid size, or leave it empty.",')).toBe(false)

		expect(PRICE_TYPE_MAX).toBe(9999999)
		expect(pressPrice(20000, "1", PRICE_TYPE_MAX)).toBe(200001)
		expect(pressPrice(999999, "9", PRICE_TYPE_MAX)).toBe(9999999)
		expect(pressPrice(9999999, "0", PRICE_TYPE_MAX)).toBe(9999999)
	})
})
