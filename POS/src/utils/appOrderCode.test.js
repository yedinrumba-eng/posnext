import { describe, expect, it } from "vitest"
import * as rules from "./appOrders"

// Spec 078p. What the cashier reads: "#002 · XX-0101-002". Refs are made up.
describe("appOrderCode", () => {
	it("F1: the ref goes after the short code as it comes", () => {
		expect(rules.appOrderCode("002", "XX-0101-002")).toBe("#002 · XX-0101-002")
		expect(rules.appOrderCode("1000", "XX-1110-1000")).toBe("#1000 · XX-1110-1000")
	})

	it("F2: null, undefined, empty or spaces-only ref gives just the short code", () => {
		for (const ref of [null, undefined, "", "   "]) {
			expect(rules.appOrderCode("002", ref)).toBe("#002")
		}
	})

	it("F3: a ref that is not a string gives just the short code", () => {
		for (const ref of [12, {}, ["X"]]) {
			expect(rules.appOrderCode("002", ref)).toBe("#002")
		}
	})

	it("F4: markup stays text; a missing short code gives a bare #", () => {
		expect(rules.appOrderCode("002", "<b>XX</b>")).toBe("#002 · <b>XX</b>")
		expect(rules.appOrderCode(null, null)).toBe("#")
		expect(rules.appOrderCode(undefined, null)).toBe("#")
	})
})
