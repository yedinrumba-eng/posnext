import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { nextTick, reactive, watch } from "vue"

// Static checks (the vitest environment is node, there is no DOM), spec 094b.
const sale = readFileSync(fileURLToPath(new URL("./POSSale.vue", import.meta.url)), "utf8").replace(
	/\r\n/g,
	"\n",
)

// The name the page gives to the store
function storeName() {
	const found = sale.match(/const (\w+) = useGiftOffersStore\(\)/)
	expect(found, "useGiftOffersStore() in the page").not.toBe(null)
	return found[1]
}

// Body of `function NAME(`: from its opening brace to the first closing brace at column 0.
function body(name) {
	const start = sale.search(new RegExp(`function ${name}\\(`))
	if (start === -1) throw new Error(`function ${name} not found`)
	const open = sale.indexOf("{", start)
	return sale.slice(open + 1, sale.indexOf("\n}", open))
}

describe("the register and the gift offers", () => {
	it("S1: the gift is calculated before paying and the list waits for the window", async () => {
		const name = storeName()

		// openPayment calculates again before the window is on screen
		const events = []
		const openStore = { refreshGift: () => events.push("refresh") }
		const openUi = {
			set showPaymentDialog(value) {
				events.push(`dialog ${value}`)
			},
		}
		new Function("cartStore", "uiStore", body("openPayment"))(openStore, openUi)
		expect(events).toEqual(["refresh", "dialog true"])

		// The watch of the page runs here, with the watch of Vue and fake stores
		expect(sale.split("cartStore.setGiftList(")).toHaveLength(2)
		const at = sale.indexOf("cartStore.setGiftList(")
		const source = sale.slice(sale.lastIndexOf("\nwatch(", at), sale.indexOf("\n);", at) + 3)

		const first = { offers: [{ name: "GIFT-S" }], timeZone: "America/New_York", offsetMs: 0 }
		const second = { offers: [{ name: "GIFT-N" }], timeZone: "America/New_York", offsetMs: 0 }
		const gifts = reactive({ gifts: first })
		const uiStore = reactive({ showPaymentDialog: false })
		const calls = []
		const cartStore = {
			holdGift: (held) => calls.push(["hold", held]),
			setGiftList: (list) => calls.push(["list", list.offers[0].name]),
		}
		new Function("watch", name, "uiStore", "cartStore", source)(watch, gifts, uiStore, cartStore)
		expect(calls.splice(0)).toEqual([
			["hold", false],
			["list", "GIFT-S"],
		])

		uiStore.showPaymentDialog = true
		await nextTick()
		expect(calls.splice(0)).toEqual([["hold", true]])
		gifts.gifts = second
		await nextTick()
		expect(calls.splice(0).filter(([kind]) => kind === "list")).toEqual([])

		uiStore.showPaymentDialog = false
		await nextTick()
		expect(calls.splice(0)).toEqual([
			["hold", false],
			["list", "GIFT-N"],
		])
	})

	it("S2: an offline sale queues the split rows, both claims and the app order", () => {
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
			{ item_code: "SODA-A", quantity: 1, rate: 0, price_list_rate: 4, korvex_gift_offer: "GIFT-S" },
			{ item_code: "SODA-A", quantity: 1, rate: 4, price_list_rate: 4 },
		]
		const offerClaim = '{"offers":["OFFER-S"],"at":"2027-01-09T17:00:00.000Z","saving_cents":37}'
		const queued = (gift) =>
			build(
				{
					invoiceItems: [{ item_code: "SODA-A", quantity: 2, rate: 4 }],
					offerRows: () => rows,
					offerClaimNow: () => offerClaim,
					giftClaimNow: () => gift,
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

		const claim = '{"offer":"GIFT-S","at":"2027-01-09T17:00:00.000Z","saving_cents":400}'
		const data = queued(claim)
		expect(data.items).toEqual(rows)
		expect(data.korvex_gift_claim).toBe(claim)
		expect(data.korvex_offer_claim).toBe(offerClaim)
		expect(data.bodega_order_id).toBe("ORDER-1")
		expect(data.bodega_lines_rev).toBe(3)

		expect(queued(null)).not.toHaveProperty("korvex_gift_claim")
	})

	it("S3: the gifts are asked on load, on each tick and when the network is back", () => {
		const name = storeName()
		expect(sale).toContain('from "@/stores/giftOffers"')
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
