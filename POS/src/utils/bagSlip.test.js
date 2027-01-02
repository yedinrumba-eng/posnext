// @vitest-environment jsdom
import { readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { beforeEach, describe, expect, it, vi } from "vitest"

// Spec 099d. The paper of the bag of a phone delivery.
const print = vi.fn()
vi.mock("@/utils/printFrame", () => ({ printViaIframe: (url, key) => print(url, key) }))
const cached = vi.fn()
vi.mock("@/utils/offline/cache", () => ({ getCachedItem: (code) => cached(code) }))

const { bagSlipHtml, escapeHtml, printBagSlip } = await import("./bagSlip")

const TEXTS = {
	number: "#014",
	kind: "By delivery",
	time: "11:05",
	total: "Total: $ 12.50",
	address: "Address",
	phone: "Phone",
}
const item = (over = {}) => ({ item_name: "Product A", qty: 2, uom: "Nos", ...over })
const order = (over = {}) => ({
	request_id: "r1",
	customer_name: "X",
	tickets: [{ items: [item()] }],
	...over,
})
const page = (...args) => new DOMParser().parseFromString(bagSlipHtml(...args), "text/html")
const texts = (doc, selector) => [...doc.querySelectorAll(selector)].map((el) => el.textContent)

beforeEach(() => print.mockReset())

describe("bag slip", () => {
	it("Q1 the whole paper, in its order, for a 72 mm thermal printer", () => {
		const html = bagSlipHtml(
			order({
				tickets: [
					{ items: [item({ korvex_choices_text: "Side A / Side B", korvex_line_note: "No salt" })] },
				],
			}),
			TEXTS,
		)
		const places = [
			"#014",
			">X<",
			"By delivery",
			"11:05",
			"FALTA COBRAR / NOT PAID",
			"2 x Product A",
			"Side A / Side B",
			"No salt",
			"Total: $ 12.50",
			"Address",
			"Phone",
		].map((text) => html.indexOf(text, html.indexOf("<body")))
		expect(places.every((at) => at !== -1)).toBe(true)
		expect(places).toEqual([...places].sort((a, b) => a - b))

		expect(html).toContain("<title></title>")
		expect(html).toContain("@page { margin: 0; }")
		expect(html).toContain("width: 72mm; max-width: 72mm; box-sizing: border-box; padding: 2mm")
		expect(html).toContain("border: 1mm solid #000")
		expect(html).not.toMatch(/background|<img/)
		const sizes = [...html.matchAll(/(\d+)px/g)].map((match) => Number(match[1]))
		expect(sizes.filter((size) => size > 1).every((size) => size >= 12)).toBe(true)
		expect(sizes).toEqual(expect.arrayContaining([28, 22, 12]))

		const doc = new DOMParser().parseFromString(html, "text/html")
		expect(doc.querySelectorAll(".print-format")).toHaveLength(1)
		// three lines for the address and one for the phone
		expect(doc.querySelectorAll(".line")).toHaveLength(4)
		expect(html).toContain("height: 9mm")
	})

	it("Q2 every value is shown as text and makes no tag", () => {
		expect(escapeHtml(`&<>"'`)).toBe("&amp;&lt;&gt;&quot;&#39;")
		expect(escapeHtml("&lt;")).toBe("&amp;lt;")
		for (const value of [undefined, null, 5, {}]) expect(escapeHtml(value)).toBe("")

		const bad = `<img src=x onerror=alert(1)> & "'`
		const doc = page(
			order({
				customer_name: bad,
				tickets: [
					{
						items: [
							item({ item_name: bad, qty: 0.5, uom: bad, korvex_choices_text: bad, korvex_line_note: bad }),
							item({ item_name: bad, korvex_extra_of: "A" }),
						],
					},
				],
			}),
			{ number: bad, kind: bad, time: bad, total: bad, address: bad, phone: bad },
		)
		expect(doc.querySelectorAll("img")).toHaveLength(0)
		expect(texts(doc, ".number, .name, .total, .label")).toEqual([bad, bad, bad, bad, bad])
		expect(texts(doc, ".kind")).toEqual([`${bad} · ${bad}`])
		expect(texts(doc, ".item")).toEqual([`0.5 ${bad} x ${bad}`, `+ ${bad}`])
		expect(texts(doc, ".detail")).toEqual([bad, bad])
	})

	it("Q3 two kitchen tickets: the items of both, both numbers and the total told", () => {
		const doc = page(
			order({
				tickets: [{ items: [item()] }, { items: [item({ item_name: "Product B", qty: 1 })] }],
			}),
			{ ...TEXTS, number: "#014 + #021", total: "Total: $ 20.00" },
		)
		expect(texts(doc, ".number")).toEqual(["#014 + #021"])
		expect(texts(doc, ".item")).toEqual(["2 x Product A", "1 x Product B"])
		expect(texts(doc, ".total")).toEqual(["Total: $ 20.00"])
	})

	it("Q4 without name there is no name line; without number it says so", () => {
		const doc = page(order({ customer_name: "" }), { ...TEXTS, number: "No number yet" })
		expect(doc.querySelectorAll(".name")).toHaveLength(0)
		expect(texts(doc, ".number")).toEqual(["No number yet"])
	})

	it("Q5 prints with the bag: key and frees the URL, also when printing fails", async () => {
		// jsdom may not have them
		const before = { create: URL.createObjectURL, revoke: URL.revokeObjectURL }
		URL.createObjectURL = vi.fn(() => "blob:x")
		const revoke = vi.fn()
		URL.revokeObjectURL = revoke
		print.mockResolvedValueOnce(true)
		await expect(printBagSlip(order(), TEXTS)).resolves.toBe(true)
		expect(print).toHaveBeenLastCalledWith("blob:x", "bag:r1")
		expect(revoke).toHaveBeenCalledTimes(1)

		print.mockRejectedValueOnce(new Error("Print view timed out"))
		await expect(printBagSlip(order(), TEXTS)).rejects.toThrow("Print view timed out")
		expect(revoke).toHaveBeenCalledTimes(2)
		URL.createObjectURL = before.create
		URL.revokeObjectURL = before.revoke
	})

	it("Q7 a whole weight keeps its unit; what is counted does not get one", async () => {
		cached.mockImplementation(async (code) => ({
			item_code: code,
			uom_must_be_whole_number: code === "RICE" ? 0 : 1,
		}))
		let html
		print.mockImplementation(async (url) => {
			html = url
		})
		const before = URL.createObjectURL
		const revoke = URL.revokeObjectURL
		let blob
		URL.createObjectURL = (value) => {
			blob = value
			return "blob:x"
		}
		URL.revokeObjectURL = () => {}
		await printBagSlip(
			order({
				tickets: [
					{
						items: [
							item({ item_code: "RICE", item_name: "Rice", uom: "lb" }),
							item({ item_code: "SODA", item_name: "Soda" }),
						],
					},
				],
			}),
			TEXTS,
		)
		URL.createObjectURL = before
		URL.revokeObjectURL = revoke
		const text = await new Promise((done) => {
			const reader = new FileReader()
			reader.onload = () => done(reader.result)
			reader.readAsText(blob)
		})
		const doc = new DOMParser().parseFromString(text, "text/html")
		expect(html).toBe("blob:x")
		expect(texts(doc, ".item")).toEqual(["2 lb x Rice", "2 x Soda"])
	})

	const ID_LINE = "PEDIR ID 21+ / CHECK ID 21+"
	const check = { groups: ["Group A"], age: 21 }
	const plain = item({ item_group: "Group B" })
	const strong = item({ item_group: "Group A" })
	const boxes = (tickets, idCheck) =>
		texts(
			page(order({ tickets: tickets.map((items) => ({ items })) }), { ...TEXTS, idCheck }),
			".unpaid",
		)

	it("Q8 an order with an id-check group says so under the not paid box", () => {
		const unpaid = "FALTA COBRAR / NOT PAID"
		expect(boxes([[plain, strong]], check)).toEqual([unpaid, ID_LINE])
		// only in what was added later
		expect(boxes([[plain], [strong]], check)).toEqual([unpaid, ID_LINE])
		expect(boxes([[strong]], { ...check, age: 18 })).toEqual([unpaid, "PEDIR ID 18+ / CHECK ID 18+"])
		for (const [tickets, idCheck] of [
			[[[plain]], check],
			[[[strong]], undefined],
			[[[strong]], { groups: [], age: 21 }],
			[[[item()]], check],
			[[[item({ item_group: "group a" })]], check],
		]) {
			expect(boxes(tickets, idCheck)).toEqual([unpaid])
		}
	})

	it("Q9 the settings of the register reach the paper", () => {
		const here = dirname(fileURLToPath(import.meta.url))
		const sale = readFileSync(resolve(here, "../pages/POSSale.vue"), "utf8").replace(/\r\n/g, "\n")
		const start = sale.indexOf("function bagTexts(")
		const bagTexts = new Function(
			"phoneOrders",
			"orderNumber",
			"formatCurrencyUtil",
			"shiftStore",
			"__",
			`${sale.slice(start, sale.indexOf("\n}", start) + 2)}\nreturn bagTexts`,
		)(
			{ idCheckGroups: ["Group A"], idCheckAge: 25 },
			() => "#1",
			() => "1.00",
			{},
			(text) => text,
		)
		const listed = order({ tickets: [{ items: [strong] }] })
		expect(texts(page(listed, bagTexts(listed)), ".unpaid")[1]).toBe("PEDIR ID 25+ / CHECK ID 25+")
	})

	it("Q6 an extra is indented under its dish and a weight carries its unit", () => {
		const doc = page(
			order({
				tickets: [
					{
						items: [
							item({ qty: 1 }),
							item({ item_name: "Extra", qty: 1, korvex_extra_of: "A" }),
							item({ item_name: "Rice", qty: 0.75, uom: "lb" }),
							item({ item_name: "Beans", qty: 1.23456, uom: "lb" }),
						],
					},
				],
			}),
			TEXTS,
		)
		expect(texts(doc, ".item")).toEqual(["1 x Product A", "+ Extra", "0.75 lb x Rice", "1.235 lb x Beans"])
		expect(texts(doc, ".extra")).toEqual(["+ Extra"])
	})
})
