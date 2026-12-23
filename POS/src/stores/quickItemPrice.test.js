import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import * as quickItemUtils from "@/utils/quickItem"
import { createScanQueue } from "@/utils/scanQueue"
import { createPinia, setActivePinia } from "pinia"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { ref } from "vue"

// Spec 086g: a scanned product without price never enters the cart at 0. Real queue, faked server.
const { call, callGet } = vi.hoisted(() => ({ call: vi.fn(), callGet: vi.fn() }))
vi.mock("@/utils/apiWrapper", () => ({ call, callGet }))

const { createQuickItemFlow, useQuickItemStore } = await import("./quickItem")

const tr = (text, values) => (values ? text.replace(/{(\d+)}/g, (_, n) => values[n]) : text)
globalThis.__ = tr

const X = "7501000000017"
const Y = "7501000000024"
const SETUP = { enabled: true, groups: ["Group A"], max_price_cents: 5000, uom: "Nos" }
const LOOKUP = "korvexcio.retail.quick_item.lookup_quick_item"
const PENDING = "This product is waiting for its price. Tell the owner."
const NO_INTERNET = "No internet: this product has no price and was not added."
const UNREACHABLE = "Could not reach the server. Try again."
const NOT_ADDED = (code) => `Not added to the cart: ${code}`

// Shape of a real scan answer (spec 073g): `rate` is 0 even when there is a price.
const product = (itemCode, price, extra = {}) => ({
	item_code: itemCode,
	item_name: `Product ${itemCode}`,
	rate: 0.0,
	price_list_rate: price,
	uom: "Nos",
	stock_uom: "Nos",
	is_stock_item: null,
	item_uoms: [{ uom: "Nos", conversion_factor: 1.0 }],
	...extra,
})

const answerOf = (status, uom = "Nos") => ({
	status,
	item_code: "ITEM-X",
	item_name: "Product ITEM-X",
	uom,
})

async function make({ setup = SETUP, items = {} } = {}) {
	setActivePinia(createPinia())
	call.mockReset()
	callGet.mockResolvedValue(setup)
	const store = useQuickItemStore()
	await store.load("P1")

	const h = { offline: false, blocked: ref(false), cart: [], warnings: [] }
	h.items = {
		[X]: product("ITEM-X", 0),
		[Y]: product("ITEM-Y", 1.99),
		...items,
	}
	let flow = null
	h.queue = createScanQueue({
		search: (code) => h.items[code] ?? null,
		searchCache: async () => [],
		add: (item) => h.cart.push([item.item_code, item.price_list_rate]),
		quantity: (itemCode) => h.cart.filter(([entry]) => entry === itemCode).length,
		isBlocked: () => h.blocked.value || flow.open.value,
		// wired as POSSale does it
		checkPrice: (item, code) => flow.checkPrice(item, code),
		onUnpriced: (verdict, code) => flow.onUnpriced(verdict, code),
	})
	flow = createQuickItemFlow({
		store,
		queue: h.queue,
		isOffline: () => h.offline,
		isBlocked: () => h.blocked.value,
		warn: (text) => h.warnings.push(text),
		refresh: () => {},
	})
	h.flow = flow
	return h
}

// A call that answers when the test says so
function later() {
	const pending = {}
	call.mockImplementationOnce(
		() =>
			new Promise((resolve) => {
				pending.resolve = resolve
			}),
	)
	return pending
}

const settle = async () => {
	for (let i = 0; i < 3; i++) await new Promise((resolve) => setTimeout(resolve, 0))
}

async function scan(h, ...codes) {
	for (const code of codes) h.queue.enqueue(code, false)
	await settle()
}

describe("scanning a product without price", () => {
	beforeEach(() => {
		callGet.mockReset()
	})

	it("W1 asks for the price; the scan behind waits, and the product enters once with its new price", async () => {
		for (const uom of ["Nos", "Lb"]) {
			const h = await make({ items: { [X]: product("ITEM-X", 0, { uom, stock_uom: uom }) } })
			call.mockResolvedValueOnce(answerOf("needs_price", uom))
			await scan(h, X, Y)
			expect(h.flow.open.value).toBe(true)
			expect(h.flow.mode.value).toBe("price")
			expect(h.flow.code.value).toBe(X)
			expect(h.flow.found.value).toEqual({ item_code: "ITEM-X", item_name: "Product ITEM-X", uom })
			expect(h.flow.errorKey.value).toBe("")
			expect(call).toHaveBeenCalledWith(LOOKUP, { pos_profile: "P1", barcode: X })
			expect(h.cart).toEqual([])
			expect(h.queue.pending).toBe(1)

			h.items["ITEM-X"] = product("ITEM-X", 2.5, { uom, stock_uom: uom })
			call.mockResolvedValueOnce({ status: "priced", item_code: "ITEM-X" })
			await h.flow.saveQuickItem({ name: "", group: "", cents: 250 })
			await settle()
			expect(h.flow.open.value).toBe(false)
			expect(h.cart).toEqual([
				["ITEM-Y", 1.99],
				["ITEM-X", 2.5],
			])
			expect(call).toHaveBeenCalledTimes(2)
			expect(h.warnings).toEqual([])
		}
	})

	it("W2 a price only the owner sets: warning, no window, and the next scan enters", async () => {
		for (const status of ["needs_price_owner", "pending_price"]) {
			const h = await make()
			call.mockResolvedValueOnce(answerOf(status))
			await scan(h, X, Y)
			expect(h.flow.open.value).toBe(false)
			expect(h.cart).toEqual([["ITEM-Y", 1.99]])
			expect(h.warnings).toEqual([PENDING])
			expect(h.queue.notices).toEqual([NOT_ADDED(X)])
		}
	})

	it("W3 off, priced, or with variants, batch or serial: it enters as today without asking", async () => {
		const off = await make({ setup: { enabled: false } })
		await scan(off, X)
		expect(off.cart).toEqual([["ITEM-X", 0]])
		expect(call).not.toHaveBeenCalled()

		const h = await make({
			items: {
				V: product("ITEM-V", 0, { has_variants: 1 }),
				B: product("ITEM-B", 0, { has_batch_no: 1 }),
				S: product("ITEM-S", 0, { has_serial_no: 1 }),
			},
		})
		await scan(h, Y, "V", "B", "S")
		expect(h.cart).toEqual([
			["ITEM-Y", 1.99],
			["ITEM-V", 0],
			["ITEM-B", 0],
			["ITEM-S", 0],
		])
		expect(call).not.toHaveBeenCalled()
		expect(h.warnings).toEqual([])
	})

	it("W4 a price of 0 on purpose: one call and one entry", async () => {
		const h = await make()
		call.mockResolvedValueOnce(answerOf("ready"))
		await scan(h, X)
		expect(call).toHaveBeenCalledTimes(1)
		expect(h.cart).toEqual([["ITEM-X", 0]])
		expect(h.flow.open.value).toBe(false)
		expect(h.warnings).toEqual([])
	})

	it("W5 without internet or without an answer it does not enter", async () => {
		const offline = await make()
		offline.offline = true
		await scan(offline, X)
		expect(call).not.toHaveBeenCalled()
		expect(offline.cart).toEqual([])
		expect(offline.warnings).toEqual([NO_INTERNET])
		expect(offline.queue.notices).toEqual([NOT_ADDED(X)])

		const lost = await make()
		call.mockRejectedValueOnce(new Error("network"))
		await scan(lost, X)
		expect(lost.cart).toEqual([])
		expect(lost.flow.open.value).toBe(false)
		expect(lost.warnings).toEqual([UNREACHABLE])
		expect(lost.queue.notices).toEqual([NOT_ADDED(X)])
	})

	it("W6 the cart is emptied while the server answers: nothing opens and nothing enters", async () => {
		for (const status of ["needs_price", "ready"]) {
			const h = await make()
			const answer = later()
			await scan(h, X)
			expect(call).toHaveBeenCalledTimes(1)
			h.queue.clear()
			h.flow.reset()
			answer.resolve(answerOf(status))
			await settle()
			expect(h.flow.open.value).toBe(false)
			expect(h.cart).toEqual([])
			expect(h.warnings).toEqual([])
		}
	})

	it("W7 the window waits for a charge to close, and a touch in between cancels it", async () => {
		const h = await make()
		const answer = later()
		// asked again once the charge closes
		call.mockResolvedValueOnce(answerOf("needs_price"))
		await scan(h, X)
		h.blocked.value = true
		answer.resolve(answerOf("needs_price"))
		await settle()
		expect(h.flow.open.value).toBe(false)
		expect(h.cart).toEqual([])
		h.blocked.value = false
		await settle()
		expect(h.flow.open.value).toBe(true)
		expect(h.flow.mode.value).toBe("price")
		expect(h.cart).toEqual([])
		expect(call).toHaveBeenCalledTimes(2)

		const touched = await make()
		const other = later()
		await scan(touched, X)
		touched.queue.touched({ itemCode: "ITEM-X", used: false })
		other.resolve(answerOf("needs_price"))
		await settle()
		expect(touched.flow.open.value).toBe(false)
		expect(touched.cart).toEqual([])
		expect(touched.queue.notices).toEqual([
			"Product ITEM-X was already added by touch. The scan did not add it again.",
		])
	})

	it("W8 the verdict of every status, its new text, and the wiring of POSSale", () => {
		const { priceVerdict, resultAction } = quickItemUtils
		for (const status of ["ready", "off"]) {
			expect(priceVerdict(status), status).toEqual({ kind: "add", message: "" })
		}
		expect(priceVerdict("needs_price")).toEqual({ kind: "price", message: "" })
		for (const status of ["disabled", "ambiguous", "unreachable"]) {
			expect(priceVerdict(status), status).toEqual({
				kind: "stop",
				message: resultAction(status).message,
			})
		}
		for (const status of [
			"needs_price_owner",
			"pending_price",
			"missing",
			"bad_code",
			"unsupported_code",
			"created",
			"priced",
			"bad_name",
			"group_not_allowed",
			"bad_price",
			"price_too_high",
			"needs_cost",
			"daily_limit",
			"failed",
			"made_up_status",
		]) {
			expect(priceVerdict(status), status).toEqual({ kind: "stop", message: PENDING })
		}

		const read = (relative) =>
			readFileSync(fileURLToPath(new URL(relative, import.meta.url)), "utf8").replace(/\r/g, "")
		const csv = read("../../../pos_next/translations/es.csv")
		expect(csv).toContain(
			`\n"${NO_INTERNET}","Sin internet: este producto no tiene precio y no se agregó.",""`,
		)

		const sale = read("../pages/POSSale.vue")
		const start = sale.indexOf("const scanQueue = createScanQueue({")
		const config = sale.slice(start, sale.indexOf("\n});", start))
		expect(config).toContain("checkPrice")
		expect(config).toContain("onUnpriced")
		const from = sale.indexOf("function handleItemSelected(")
		const handler = sale.slice(from, sale.indexOf("\n}", from))
		expect(from).not.toBe(-1)
		expect(handler).not.toContain("checkPrice")
		expect(handler).not.toContain("onUnpriced")
	})

	const PRICED = { status: "priced", item_code: "ITEM-X" }
	const TWICE = [
		["ITEM-X", 2.5],
		["ITEM-X", 2.5],
	]
	const save = (h) => h.flow.saveQuickItem({ name: "", group: "", cents: 250 })
	// From now on the search finds the product with its new price
	const reprice = (h) => {
		h.items[X] = product("ITEM-X", 2.5)
		h.items["ITEM-X"] = product("ITEM-X", 2.5)
	}
	const byMethod = () =>
		call.mockImplementation(async (method) =>
			method === LOOKUP ? answerOf("needs_price") : PRICED,
		)

	it("W9 scanned twice and priced: one window, two units at the new price", async () => {
		const h = await make()
		byMethod()
		await scan(h, X, X)
		expect(h.flow.open.value).toBe(true)
		reprice(h)
		await save(h)
		await settle()
		expect(h.cart).toEqual(TWICE)
		expect(h.flow.open.value).toBe(false)
		expect(h.warnings).toEqual([])
		expect(h.queue.notices).toEqual([])
		expect(h.queue.pending).toBe(0)
		expect(call).toHaveBeenCalledTimes(3)
	})

	it("W10 scanned twice and cancelled: the second asks again and opens its own window", async () => {
		const h = await make()
		byMethod()
		await scan(h, X, X)
		h.flow.close()
		await settle()
		expect(h.flow.open.value).toBe(true)
		expect(h.flow.code.value).toBe(X)
		expect(call).toHaveBeenCalledTimes(3)
		expect(h.cart).toEqual([])

		h.flow.close()
		await settle()
		expect(h.flow.open.value).toBe(false)
		expect(h.cart).toEqual([])
		expect(h.queue.pending).toBe(0)
	})

	it("W11 a late answer of a tap or of a cancelled save leaves the open window alone", async () => {
		const tapped = await make()
		byMethod()
		const tap = later()
		const tapping = tapped.flow.openQuickItem(Y, false)
		await scan(tapped, X)
		tap.resolve({ status: "needs_price", item_code: "ITEM-Z", item_name: "Z", uom: "Nos" })
		await tapping
		await settle()
		expect(tapped.flow.open.value).toBe(true)
		expect(tapped.flow.code.value).toBe(X)
		expect(tapped.flow.found.value.item_code).toBe("ITEM-X")
		reprice(tapped)
		await save(tapped)
		await settle()
		expect(tapped.cart).toEqual([["ITEM-X", 2.5]])

		const h = await make()
		byMethod()
		await scan(h, X, X)
		const old = later()
		const saving = save(h)
		h.flow.close()
		await settle()
		expect(h.flow.open.value).toBe(true)
		old.resolve(PRICED)
		await saving
		await settle()
		expect(h.flow.open.value).toBe(true)
		expect(h.flow.code.value).toBe(X)
		expect(h.flow.saving.value).toBe(false)
		expect(h.flow.errorKey.value).toBe("")
		expect(h.cart).toEqual([])
	})

	it("W12 an answer taken while the queue was blocked is never used", async () => {
		// the second answer arrives after the window closed
		for (const status of ["needs_price", "ready"]) {
			const h = await make()
			call.mockResolvedValueOnce(answerOf("needs_price"))
			const second = later()
			call.mockResolvedValueOnce(PRICED)
			await scan(h, X, X)
			reprice(h)
			await save(h)
			second.resolve(answerOf(status))
			await settle()
			expect(h.cart, status).toEqual(TWICE)
			expect(h.flow.open.value, status).toBe(false)
		}

		// the second search gets no answer while the window is open
		const lost = await make()
		call.mockResolvedValueOnce(answerOf("needs_price"))
		call.mockRejectedValueOnce(new Error("network"))
		call.mockResolvedValueOnce(PRICED)
		await scan(lost, X, X)
		reprice(lost)
		await save(lost)
		await settle()
		expect(lost.cart).toEqual(TWICE)
		expect(lost.warnings).toEqual([])
		expect(lost.queue.notices).toEqual([])

		// cancelled, and the product is not found any more: it is not offered as a new one
		const gone = await make()
		byMethod()
		await scan(gone, X, X)
		delete gone.items[X]
		gone.flow.close()
		await settle()
		expect(gone.queue.notices).toEqual([NOT_ADDED(X)])
		expect(gone.queue.missing).toEqual([])
		expect(gone.flow.open.value).toBe(false)
		expect(gone.cart).toEqual([])
	})
})
