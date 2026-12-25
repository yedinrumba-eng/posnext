import { describe, expect, it, vi } from "vitest"
import { addonFields, blockedByStock, extraCache, windowAnswer } from "./dishExtras"

// Spec 085b. What the page decides: what OK in the window means, when an extra has no stock and
// how the register keeps its own copy of the extras.
const EXTRA_A = { item_code: "EXTRA-A" }
const EXTRA_B = { item_code: "EXTRA-B" }
const LAST_STEP = {
	extras: [
		{ code: "EXTRA-A", item: EXTRA_A },
		{ code: "EXTRA-B", item: EXTRA_B },
	],
	details: [{ label: "Toasted" }],
}
const LINE = { korvex_addons: '{"x":["EXTRA-A"],"d":[],"n":""}', korvex_line_note: "Toasted" }

describe("windowAnswer", () => {
	it("R1: only the marked extras enter, and only they are written on the line", () => {
		const addons = { extras: ["EXTRA-B"], details: ["Toasted"], typed: "" }
		const { extraItems, config, kept } = windowAnswer(LAST_STEP, addons, null)
		expect(extraItems).toEqual([EXTRA_B])
		expect(config).toEqual({ extras: ["EXTRA-B"], details: [{ label: "Toasted" }] })
		expect(kept).toEqual({})
		expect(JSON.parse(addonFields(addons, config, 80).korvex_addons).x).toEqual(["EXTRA-B"])

		const none = windowAnswer(LAST_STEP, { extras: [], details: [], typed: "" }, LINE)
		expect(none.extraItems).toEqual([])
		expect(none.kept).toEqual({})
	})

	it("R2: a window that did not ask leaves the line as it was", () => {
		for (const [lastStep, addons] of [
			[null, undefined],
			[LAST_STEP, undefined],
		]) {
			expect(windowAnswer(lastStep, addons, LINE)).toEqual({
				extraItems: null,
				config: null,
				kept: LINE,
			})
			expect(windowAnswer(lastStep, addons, null)).toEqual({
				extraItems: null,
				config: null,
				kept: {},
			})
		}
	})
})

describe("blockedByStock", () => {
	const stocked = { is_stock_item: 1, actual_qty: 0 }

	it("R3: only a stock item with none left, and only when the site checks stock", () => {
		expect(blockedByStock(stocked, true)).toBe(true)
		expect(blockedByStock({ is_bundle: 1, stock_qty: 0.5 }, true)).toBe(true)
		expect(blockedByStock({ is_stock_item: 1, actual_qty: 1 }, true)).toBe(false)
		expect(blockedByStock(stocked, false)).toBe(false)
		expect(blockedByStock({ actual_qty: 0 }, true)).toBe(false)
		expect(blockedByStock({ ...stocked, has_batch_no: 1 }, true)).toBe(false)
		expect(blockedByStock({ ...stocked, has_serial_no: 1 }, true)).toBe(false)
		// the live quantity wins over the one of the row
		expect(blockedByStock(stocked, true, 4)).toBe(false)
		expect(blockedByStock({ is_stock_item: 1, actual_qty: 4 }, true, 0)).toBe(true)
	})
})

describe("extraCache", () => {
	const row = (price) => ({ item_code: "EXTRA-A", price_list_rate: price })

	function register() {
		const state = { listed: null, stamp: 1, found: [row(2)] }
		const items = new Map()
		const search = vi.fn(async () => state.found)
		const warn = vi.fn()
		const cache = extraCache({
			items,
			codes: () => ["EXTRA-A"],
			listed: () => state.listed,
			stamp: async () => state.stamp,
			search,
			warn,
		})
		return { state, items, search, warn, cache }
	}

	it("R4: searches again only when the item cache was written", async () => {
		const { state, items, search, cache } = register()
		await cache.read()
		await cache.read()
		expect(search).toHaveBeenCalledTimes(1)
		expect(items.get("EXTRA-A").price_list_rate).toBe(2)

		state.stamp = 2
		state.found = [row(3)]
		await cache.read()
		expect(search).toHaveBeenCalledTimes(2)
		expect(items.get("EXTRA-A").price_list_rate).toBe(3)
	})

	it("R5: an extra on screen is kept, also when the list reloads without it", async () => {
		const { state, items, search, cache } = register()
		state.listed = row(5)
		cache.keepListed()
		await cache.read()
		expect(search).not.toHaveBeenCalled()

		state.listed = null
		state.found = []
		state.stamp = 2
		await cache.read()
		expect(items.get("EXTRA-A").price_list_rate).toBe(5)
	})

	it("R6: never two reads at once", async () => {
		const { state, search, cache } = register()
		let release
		search.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					release = resolve
				}),
		)
		const first = cache.read()
		await vi.waitFor(() => expect(search).toHaveBeenCalledTimes(1))
		state.stamp = 2
		await cache.read()
		expect(search).toHaveBeenCalledTimes(1)
		release([row(2)])
		await first
		await cache.read()
		expect(search).toHaveBeenCalledTimes(2)
	})

	it("R7: a failed search is warned and tried again", async () => {
		const { items, search, warn, cache } = register()
		search.mockRejectedValueOnce(new Error("hung"))
		await cache.read()
		expect(warn).toHaveBeenCalledTimes(1)
		expect(items.has("EXTRA-A")).toBe(false)
		await cache.read()
		expect(items.get("EXTRA-A").price_list_rate).toBe(2)
	})
})
