import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

// Static checks (the vitest environment is node, there is no DOM), spec 099c.
const sale = readFileSync(fileURLToPath(new URL("./POSSale.vue", import.meta.url)), "utf8").replace(
	/\r\n/g,
	"\n",
)

// Body of `function NAME(`: from its opening brace to the first closing brace at column 0.
function body(name) {
	const start = sale.search(new RegExp(`function ${name}\\(`))
	if (start === -1) throw new Error(`function ${name} not found`)
	const open = sale.indexOf("{", start)
	return sale.slice(open + 1, sale.indexOf("\n}", open))
}

describe("the register sends a phone order to the kitchen", () => {
	it("G1 pending scans, a sale being saved or no internet stop before the window opens", () => {
		const open = body("handleSendToKitchen")
		expect(open.trimStart()).toMatch(/^if \(scansPending\(\)\) return;/)
		const order = [
			"scanQueue.holds > 0",
			"The last sale is still being saved. Wait a moment.",
			"offlineStore.isOffline",
			"No internet. This order cannot be sent or saved as pending. Tell the kitchen in person.",
			"phoneSendOpen.value = true;",
		].map((text) => open.indexOf(text))
		expect(order.every((index) => index !== -1)).toBe(true)
		expect(order).toEqual([...order].sort((a, b) => a - b))
		expect(open).not.toContain("phoneOrders.send(")
	})

	it("G2 only a confirmed send empties the cart; a reason keeps the window and the cart", () => {
		const send = body("handlePhoneSend")
		const reason = send.slice(send.indexOf('if (result.status !== "ok")'), send.indexOf("phoneSendOpen.value = false;"))
		expect(reason).toContain("phoneReasonKey(result.status)")
		expect(reason).toContain("return;")
		expect(reason).not.toContain("clearCart")
		expect(send.match(/cartStore\.clearCart\(\);/g)).toHaveLength(1)
		expect(send.indexOf("cartStore.clearCart();")).toBeGreaterThan(send.indexOf("phoneSendOpen.value = false;"))
		// the cart goes only when it is still what was sent, with its held draft
		expect(send).toContain("JSON.stringify(phoneLines(cartStore.invoiceItems)) === JSON.stringify(sent.lines)")
		expect(send).toContain("draftsStore.deleteDraft(")
		expect(send).toContain("quoted_cents: Math.round(cartStore.grandTotal * 100)")

		const cart = sale.slice(sale.indexOf("<InvoiceCart"), sale.indexOf("/>", sale.indexOf("<InvoiceCart")))
		expect(cart).toContain(':show-send-to-kitchen="showSendToKitchen"')
		expect(cart).toContain('@send-to-kitchen="handleSendToKitchen"')
		expect(body("tick")).toContain("phoneOrders.poll(shiftStore.profileName, offlineStore.isOffline)")
	})

	it("G3 a send not confirmed keeps the button, whatever the cart", () => {
		expect(sale).toContain("unsure: phoneOrders.pendingSend?.unsure === true,")
	})
})
