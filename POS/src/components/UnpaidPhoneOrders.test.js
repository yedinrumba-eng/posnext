// @vitest-environment jsdom
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { enableAutoUnmount, mount } from "@vue/test-utils"
import { createPinia, setActivePinia } from "pinia"
import { afterEach, describe, expect, it, vi } from "vitest"

// Spec 099c3. The warning of the phone orders not charged when the shift closes.
const get = vi.fn()
vi.mock("@/utils/apiWrapper", () => ({ call: vi.fn(), callGet: (...args) => get(...args) }))

import { usePhoneOrdersStore } from "@/stores/phoneOrders"
import UnpaidPhoneOrders from "./UnpaidPhoneOrders.vue"

enableAutoUnmount(afterEach)
const tr = (text, values) => (values ? text.replace(/{(\d+)}/g, (_, n) => values[n]) : text)
globalThis.__ = tr

const dialog = readFileSync(resolve(__dirname, "ShiftClosingDialog.vue"), "utf8").replace(/\r\n/g, "\n")

const order = (id, left_at = null) => ({
	request_id: id,
	quoted_cents: 1250,
	opened_at: "2027-01-01 11:05:00",
	left_at,
	tickets: [{ short_code: id }],
})
const render = (orders) =>
	mount(UnpaidPhoneOrders, { props: { orders }, global: { mocks: { __: tr } } })
const group = (w, name) => w.find(`[data-test="unpaid-${name}"]`)
const OUT =
	"Out for delivery, not charged: 1. You can close the shift. The money goes to the shift that charges it."
const WAITING =
	"Phone orders not charged: 2. You can close the shift. They stay open for the next one."

describe("phone orders not charged at shift close", () => {
	it("Z1: the ones out come first, then the rest; Close Shift does not depend on them", () => {
		const w = render([order("014"), order("015", "2027-01-01 11:40:00"), order("016")])
		expect(group(w, "out").text()).toContain(OUT)
		expect(group(w, "out").text()).toContain("#015")
		expect(group(w, "out").text()).toContain("11:05")
		expect(group(w, "out").text()).toContain("12.50")
		expect(group(w, "waiting").text()).toContain(WAITING)
		expect(w.text().indexOf(OUT)).toBeLessThan(w.text().indexOf(WAITING))

		expect(render([]).find("div").exists()).toBe(false)
		expect(group(render([order("014")]), "out").exists()).toBe(false)

		expect(dialog).toContain('<UnpaidPhoneOrders v-if="!showSuccessReport" :orders="phoneOrders.orders" />')
		expect(dialog.indexOf("<UnpaidPhoneOrders")).toBeGreaterThan(dialog.indexOf("Offline sales not synced yet"))
		const start = dialog.indexOf("const canSubmit = computed(")
		expect(dialog.slice(start, dialog.indexOf("\n})", start))).not.toMatch(/phone/i)
	})

	it("Z2: a list that cannot be read does not stop or delay the close", async () => {
		setActivePinia(createPinia())
		get.mockRejectedValue(new Error("offline"))
		const store = usePhoneOrdersStore()
		await expect(store.refreshNow("P", false)).resolves.toBeUndefined()
		expect(store.orders).toEqual([])
		expect(dialog).toContain("phoneOrders.refreshNow(shiftStore.profileName, isOffline.value)")
		expect(dialog).not.toContain("await phoneOrders")
	})

	it("five of each group, and how many more", () => {
		const out = Array.from({ length: 7 }, (_, i) => order(`1${i}`, "2027-01-01 11:40:00"))
		const waiting = Array.from({ length: 6 }, (_, i) => order(`2${i}`))
		const w = render([...out, ...waiting])
		expect(group(w, "out").findAll("li")).toHaveLength(5)
		expect(group(w, "out").text()).toContain("And 2 more")
		expect(group(w, "waiting").findAll("li")).toHaveLength(5)
		expect(group(w, "waiting").text()).toContain("And 1 more")
		expect(render(waiting.slice(0, 5)).text()).not.toContain("more")
	})
})
