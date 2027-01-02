import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { drawerSlipHtml, finishWithoutReceipt, paidInCash, printDrawerSlip } from "./drawerSlip"

// Spec 098. The blank slip that opens the drawer; printViaIframe is the real one, the document is fake.
const tr = (text, values) => (values ? text.replace(/{(\d+)}/g, (_, n) => values[n]) : text)
globalThis.__ = tr

const CASH = { mode_of_payment: "Cash", amount: 20, type: "Cash" }
const BANK = { mode_of_payment: "Card", amount: 20, type: "Bank" }
const NOT_OPENED =
	"Sale INV-1 is saved. Do not charge it again. The drawer did not open: print its receipt to open it."

function fakeDocument({ rendered = true } = {}) {
	const frames = []
	const doc = {
		createElement: () => {
			const frame = {
				style: {},
				attrs: {},
				listeners: {},
				src: "",
				remove: vi.fn(),
				setAttribute(name, value) {
					this.attrs[name] = value
				},
				addEventListener(name, fn) {
					this.listeners[name] = fn
				},
				contentWindow: {
					listeners: {},
					print: vi.fn(),
					addEventListener(name, fn) {
						this.listeners[name] = fn
					},
				},
				contentDocument: {
					querySelector: (s) => (rendered && s === ".print-format" ? {} : null),
				},
			}
			frames.push(frame)
			return frame
		},
		body: { appendChild: vi.fn() },
	}
	return { doc, frames }
}

let created
let revoked

beforeEach(() => {
	created = vi.spyOn(URL, "createObjectURL")
	revoked = vi.spyOn(URL, "revokeObjectURL")
})

afterEach(() => {
	vi.restoreAllMocks()
	vi.unstubAllGlobals()
})

describe("drawer slip", () => {
	it("L1 the page is blank, can carry a line, is a print view and sets no paper size", () => {
		const plain = drawerSlipHtml(false)
		const marked = drawerSlipHtml(true)
		for (const html of [plain, marked]) {
			expect(html).toContain("<title></title>")
			expect(html).toContain("@page { margin: 0; }")
			expect(html).toContain("html, body { margin: 0; }")
			expect(html.match(/class="print-format"/g)).toHaveLength(1)
			expect(html).toContain("height: 5mm")
			expect(html).toContain("&nbsp;")
			expect(html).not.toMatch(/\bsize\s*:/)
			expect(html).not.toContain("background")
		}
		expect(plain).not.toContain("border-top")
		expect(marked).toContain("width: 10mm; border-top: 1mm solid #000")
	})

	it("L2 prints a blob page keyed by the invoice and frees the URL", async () => {
		const { doc, frames } = fakeDocument()
		vi.stubGlobal("document", doc)
		for (const [index, name] of ["INV-1", "INV-2"].entries()) {
			const done = printDrawerSlip(name, index === 1)
			const frame = frames[index]
			expect(frame.src).toMatch(/^blob:/)
			expect(frame.attrs["data-print-frame"]).toBe(`drawer:${name}`)
			expect(revoked).not.toHaveBeenCalledWith(frame.src)
			const blob = created.mock.calls[index][0]
			expect(blob.type).toBe("text/html")
			expect(await blob.text()).toBe(drawerSlipHtml(index === 1))
			frame.listeners.load()
			await expect(done).resolves.toBe(true)
			expect(frame.contentWindow.print).toHaveBeenCalledTimes(1)
			expect(revoked).toHaveBeenCalledWith(frame.src)
			frame.contentWindow.listeners.afterprint()
		}
		expect(frames).toHaveLength(2)
	})

	it("L3 a frame that does not render rejects and still frees the URL", async () => {
		const { doc, frames } = fakeDocument({ rendered: false })
		vi.stubGlobal("document", doc)
		const done = printDrawerSlip("INV-1", false)
		const failed = expect(done).rejects.toThrow("Print view did not render")
		frames[0].listeners.load()
		await failed
		expect(frames[0].contentWindow.print).not.toHaveBeenCalled()
		expect(revoked).toHaveBeenCalledWith(frames[0].src)
	})

	it("L4 only an amount above 0 of type Cash counts as cash", () => {
		const table = [
			[[CASH], true],
			[[BANK, { ...CASH, mode_of_payment: "Efectivo", amount: 1 }], true],
			[[BANK], false],
			[[{ ...BANK, mode_of_payment: "Cash" }], false],
			[[{ ...CASH, amount: 0 }], false],
			[[], false],
			[null, false],
			[undefined, false],
		]
		for (const [payments, expected] of table) {
			expect(paidInCash(payments), JSON.stringify(payments)).toBe(expected)
		}
	})

	it("L5 the slip goes out only for cash with the setting on, and a failure only warns", async () => {
		const table = [
			{ name: "cash", payments: [CASH], enabled: true, prints: 1 },
			{ name: "mixed", payments: [BANK, CASH], enabled: true, prints: 1 },
			{ name: "card only", payments: [BANK], enabled: true, prints: 0 },
			{ name: "setting off", payments: [CASH], enabled: false, prints: 0 },
			{ name: "print fails", payments: [CASH], enabled: true, prints: 1, fails: true },
		]
		for (const row of table) {
			const print = vi.fn(() =>
				row.fails ? Promise.reject(new Error("no frame")) : Promise.resolve(true),
			)
			const success = vi.fn()
			const warn = vi.fn()
			await expect(
				finishWithoutReceipt({
					invoiceName: "INV-1",
					payments: row.payments,
					slip: { enabled: row.enabled, mark: true },
					print,
					success,
					warn,
				}),
			).resolves.toBeUndefined()
			expect(print.mock.calls, row.name).toEqual(row.prints ? [["INV-1", true]] : [])
			expect(warn.mock.calls, row.name).toEqual(row.fails ? [[NOT_OPENED]] : [])
			expect(success.mock.calls, row.name).toEqual(
				row.fails ? [] : [["Invoice INV-1 created successfully"]],
			)
		}
	})
})
