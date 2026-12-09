import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

const sale = readFileSync(fileURLToPath(new URL("./POSSale.vue", import.meta.url)), "utf8").replace(/\r\n/g, "\n")
const template = sale.slice(0, sale.indexOf("<script setup>"))

// Index just past the </div> that closes the <div> opening at `start`.
function divEnd(source, start) {
	const tags = /<div\b|<\/div>/g
	tags.lastIndex = start
	let depth = 0
	for (let m = tags.exec(source); m; m = tags.exec(source)) {
		depth += m[0] === "</div>" ? -1 : 1
		if (depth === 0) return m.index + m[0].length
	}
	return -1
}

const openTag = (source, start) => source.slice(start, source.indexOf(">", start) + 1)

// Spec 073k: the till is 1024x768 with a fixed "Powered by" footer. The bands above the cart
// (KitchenBand, app order) must take their height from the cart list, never push Checkout and
// Hold down under the footer.
describe("checkout stays visible under the cart bands", () => {
	const main = template.search(/<div\s+v-if="shiftStore\.hasOpenShift"/)
	const placeholder = template.indexOf("<div", template.indexOf("<!-- No Shift Placeholder -->"))
	const kitchen = template.indexOf("<KitchenBand")
	const appBand = template.indexOf('<div v-if="cartStore.appOrder"')

	it("the main content and the no-shift placeholder carry no height cap of their own", () => {
		expect(main).toBeGreaterThan(0)
		expect(placeholder).toBeGreaterThan(main)
		for (const tag of [openTag(template, main), openTag(template, placeholder)]) {
			expect(tag).not.toContain("max-height")
			expect(tag).toMatch(/class="[^"]*\bflex-1\b[^"]*\bmin-h-0\b/)
		}
	})

	it("one flex column caps the bands and the content together", () => {
		const caps = [...template.matchAll(/max-height: calc\(100vh/g)]
		expect(caps).toHaveLength(1)
		const wrapper = template.lastIndexOf("<div", caps[0].index)
		const tag = openTag(template, wrapper)
		expect(tag).toMatch(/class="[^"]*\bflex-1\b[^"]*\bmin-h-0\b[^"]*\bflex\b[^"]*\bflex-col\b/)
		const end = divEnd(template, wrapper)
		expect(wrapper).toBeGreaterThan(template.indexOf("</POSHeader>"))
		for (const inside of [kitchen, appBand, main, placeholder]) {
			expect(inside).toBeGreaterThan(wrapper)
			expect(inside).toBeLessThan(end)
		}
		expect(divEnd(template, placeholder)).toBeLessThan(end)
	})
})
