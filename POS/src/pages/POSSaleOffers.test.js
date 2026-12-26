import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it, vi } from "vitest"
import { nextTick, reactive, watch } from "vue"

// Static checks (the vitest environment is node, there is no DOM), spec 092b.
const sale = readFileSync(fileURLToPath(new URL("./POSSale.vue", import.meta.url)), "utf8").replace(
	/\r\n/g,
	"\n",
)

// The name the page gives to the store
function storeName() {
	const found = sale.match(/const (\w+) = useQuantityOffersStore\(\)/)
	expect(found, "useQuantityOffersStore() in the page").not.toBe(null)
	return found[1]
}

// Body of `function NAME(`: from its opening brace to the first closing brace at column 0.
function body(name) {
	const start = sale.search(new RegExp(`function ${name}\\(`))
	if (start === -1) throw new Error(`function ${name} not found`)
	const open = sale.indexOf("{", start)
	return sale.slice(open + 1, sale.indexOf("\n}", open))
}

describe("the register and the quantity offers", () => {
	it("P1: the list enters the cart only with the payment window closed", async () => {
		const name = storeName()
		expect(sale.split("cartStore.setOfferList(")).toHaveLength(2)
		const at = sale.indexOf("cartStore.setOfferList(")
		const source = sale.slice(sale.lastIndexOf("\nwatch(", at), sale.indexOf("\n);", at) + 3)

		// The watch of the page runs here, with the watch of Vue and fake stores
		const first = [{ name: "OFFER-S" }]
		const second = [{ name: "OFFER-N" }]
		const offers = reactive({ offers: first })
		const uiStore = reactive({ showPaymentDialog: false })
		const cartStore = { setOfferList: vi.fn() }
		new Function("watch", name, "uiStore", "cartStore", source)(watch, offers, uiStore, cartStore)
		expect(cartStore.setOfferList).toHaveBeenCalledTimes(1)
		expect(cartStore.setOfferList).toHaveBeenLastCalledWith(first)

		uiStore.showPaymentDialog = true
		await nextTick()
		offers.offers = second
		await nextTick()
		expect(cartStore.setOfferList).toHaveBeenCalledTimes(1)

		uiStore.showPaymentDialog = false
		await nextTick()
		expect(cartStore.setOfferList).toHaveBeenCalledTimes(2)
		expect(cartStore.setOfferList).toHaveBeenLastCalledWith(second)
	})

	it("P2: an offline sale queues the split rows and the claim, and keeps the app order", () => {
		const branch = sale.indexOf("if (offlineStore.isOffline) {", sale.indexOf("function handlePaymentCompleted("))
		const start = sale.indexOf("const invoiceData = {", branch)
		const end = sale.indexOf("await offlineStore.saveInvoiceOffline(invoiceData);", start)
		expect(Math.min(branch, start, end)).toBeGreaterThan(-1)
		const build = new Function(
			"cartStore",
			"shiftStore",
			"paymentData",
			"customerValue",
			`${sale.slice(start, end)}\nreturn invoiceData;`,
		)

		const rows = [
			{ item_code: "CHIP-A", quantity: 2, rate: 0.67, korvex_offer: "OFFER-S" },
			{ item_code: "CHIP-A", quantity: 1, rate: 0.66, korvex_offer: "OFFER-S" },
		]
		const queued = (claim) =>
			build(
				{
					invoiceItems: [{ item_code: "CHIP-A", quantity: 3, rate: 0.79 }],
					offerRows: () => rows,
					offerClaimNow: () => claim,
					payments: [],
					salesTeam: [],
					appOrder: { order_id: "ORDER-1", lines_rev: 3 },
					ageClaim: null,
					targetDoctype: "Sales Invoice",
				},
				{ profileCustomer: "CUST-A" },
				{},
				"CUST-A",
			)

		const claim = '{"offers":["OFFER-S"],"at":"2026-01-15T14:30:00.000Z","saving_cents":37}'
		const data = queued(claim)
		expect(data.items).toEqual(rows)
		expect(data.items[0]).not.toBe(rows[0])
		expect(data.korvex_offer_claim).toBe(claim)
		expect(data.bodega_order_id).toBe("ORDER-1")
		expect(data.bodega_lines_rev).toBe(3)

		expect(queued(null)).not.toHaveProperty("korvex_offer_claim")
	})

	it("P3: the list is asked on load, on each tick and when the network is back", () => {
		const name = storeName()
		expect(sale).toContain('from "@/stores/quantityOffers"')
		expect(sale).toMatch(
			new RegExp(
				`watch\\(\\s*\\(\\) => shiftStore\\.profileName,\\s*\\(profile\\) => ${name}\\.load\\(profile, offlineStore\\.isOffline\\),\\s*\\{ immediate: true \\}`,
			),
		)
		expect(body("tick")).toContain(`${name}.poll(offlineStore.isOffline)`)
		const reconnect = sale.match(/\nwatch\(\s*\(\) => offlineStore\.isOffline,[\s\S]*?\n\);/g) ?? []
		expect(reconnect.some((block) => block.includes(`${name}.poll(`))).toBe(true)
	})
})
