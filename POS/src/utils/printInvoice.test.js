import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const call = vi.fn()
const printViaIframe = vi.fn()
vi.mock("@/utils/apiWrapper", () => ({ call: (...args) => call(...args) }))
vi.mock("@/utils/printFrame", () => ({ printViaIframe: (...a) => printViaIframe(...a) }))
vi.mock("@/utils/logger", () => ({
	logger: {
		create: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }),
	},
}))

import { printInvoiceByName, resolvePrintFormat } from "./printInvoice"

const INVOICE = { doctype: "Sales Invoice", name: "ACC-SINV-2026-00001", pos_profile: "POS Jael Deli" }
let open

// Answers the invoice and the profile the way the server does; `profile` may be an Error to reject.
function respond(invoice, profile) {
	call.mockImplementation(async (method) => {
		if (method === "pos_next.api.invoices.get_invoice") return invoice
		if (method === "frappe.client.get") {
			if (profile instanceof Error) throw profile
			return profile
		}
		throw new Error(`unexpected method ${method}`)
	})
}

const openedUrl = () => open.mock.calls[0][0]

beforeEach(() => {
	open = vi.fn(() => ({}))
	vi.stubGlobal("window", { open })
})

afterEach(() => {
	vi.unstubAllGlobals()
	call.mockReset()
	printViaIframe.mockReset()
})

describe("resolvePrintFormat", () => {
	it("an explicit format wins over the profile format", () => {
		expect(resolvePrintFormat("Custom Receipt", "POS Receipt US")).toBe("Custom Receipt")
	})

	it("falls back to the profile format when none is explicit", () => {
		expect(resolvePrintFormat(null, "POS Receipt US")).toBe("POS Receipt US")
	})

	it("falls back to the default when both are null, empty or blank", () => {
		expect(resolvePrintFormat(null, null)).toBe("POS Next Receipt")
		expect(resolvePrintFormat("", "")).toBe("POS Next Receipt")
		expect(resolvePrintFormat(undefined, "  ")).toBe("POS Next Receipt")
	})
})

describe("printInvoiceByName", () => {
	it("prints with the print format of the invoice's POS Profile", async () => {
		respond(INVOICE, { name: "POS Jael Deli", print_format: "POS Receipt US", letter_head: null })
		await printInvoiceByName("ACC-SINV-2026-00001")
		expect(open).toHaveBeenCalledTimes(1)
		expect(openedUrl()).toContain("format=POS+Receipt+US")
		expect(openedUrl()).toContain("name=ACC-SINV-2026-00001")
		expect(call).toHaveBeenCalledWith("frappe.client.get", {
			doctype: "POS Profile",
			name: "POS Jael Deli",
		})
	})

	it("uses the default format when the profile has no print_format", async () => {
		respond(INVOICE, { name: "POS Jael Deli", print_format: null, letter_head: null })
		await printInvoiceByName("ACC-SINV-2026-00001")
		expect(openedUrl()).toContain("format=POS+Next+Receipt")
	})

	it("prints with the default format when reading the profile fails", async () => {
		respond(INVOICE, new Error("Not permitted"))
		await expect(printInvoiceByName("ACC-SINV-2026-00001")).resolves.toBe(true)
		expect(openedUrl()).toContain("format=POS+Next+Receipt")
	})

	it("an explicit format wins and the profile is not read", async () => {
		respond(INVOICE, { name: "POS Jael Deli", print_format: "POS Receipt US", letter_head: null })
		await printInvoiceByName("ACC-SINV-2026-00001", "Custom Receipt")
		expect(openedUrl()).toContain("format=Custom+Receipt")
		expect(call).toHaveBeenCalledTimes(1)
	})

	it("does not read a profile when the invoice has none", async () => {
		respond({ doctype: "Sales Invoice", name: "ACC-SINV-2026-00001" }, null)
		await printInvoiceByName("ACC-SINV-2026-00001")
		expect(openedUrl()).toContain("format=POS+Next+Receipt")
		expect(call).toHaveBeenCalledTimes(1)
	})
})

describe("POSSale handlePrintInvoice", () => {
	it("always prints by name, with no branch for full documents", () => {
		const source = readFileSync(fileURLToPath(new URL("../pages/POSSale.vue", import.meta.url)), "utf8")
		const start = source.indexOf("async function handlePrintInvoice(")
		if (start === -1) throw new Error("handlePrintInvoice not found")
		const end = source.indexOf("\n}", start)
		const fn = source.slice(start, end)
		expect(fn).toContain("await printInvoiceByName(invoiceData.name)")
		expect(fn).not.toMatch(/\bprintInvoice\(/)
		expect(fn).not.toContain("invoiceData.items")
		expect(source).toContain('import { printInvoiceByName } from "@/utils/printInvoice";')
	})
})

describe("silent print (spec 068)", () => {
	const PROFILE = { name: "POS Jael Deli", print_format: "POS Receipt US", letter_head: null }

	it("068: silent print uses a frame and never window.open", async () => {
		respond(INVOICE, PROFILE)
		printViaIframe.mockResolvedValue(true)
		await printInvoiceByName("ACC-SINV-2026-00001", null, null, { silent: true })
		expect(printViaIframe).toHaveBeenCalledTimes(1)
		const [url, key] = printViaIframe.mock.calls[0]
		expect(url).toContain("format=POS+Receipt+US")
		expect(url).toContain("name=ACC-SINV-2026-00001")
		expect(url).not.toContain("trigger_print")
		expect(key).toBe("ACC-SINV-2026-00001")
		expect(open).toHaveBeenCalledTimes(0)
	})

	it("068: a silent failure is thrown with no fallback window", async () => {
		respond(INVOICE, PROFILE)
		printViaIframe.mockRejectedValue(new Error("Print view timed out"))
		await expect(
			printInvoiceByName("ACC-SINV-2026-00001", null, null, { silent: true }),
		).rejects.toThrow("Print view timed out")
		expect(open).toHaveBeenCalledTimes(0)
	})

	it("068: without the option the window path is unchanged", async () => {
		respond(INVOICE, PROFILE)
		await printInvoiceByName("ACC-SINV-2026-00001")
		expect(openedUrl()).toContain("trigger_print=1")
		expect(printViaIframe).toHaveBeenCalledTimes(0)
	})

	it("068: POSSale wires silent print and offline auto-print", () => {
		const source = readFileSync(fileURLToPath(new URL("../pages/POSSale.vue", import.meta.url)), "utf8")
		const start = source.indexOf("async function handlePrintInvoice(")
		if (start === -1) throw new Error("handlePrintInvoice not found")
		const fn = source.slice(start, source.indexOf("\n}", start))
		expect(fn).toContain("posSettingsStore.silentPrint")
		expect(fn).toContain("await printInvoiceByName(invoiceData.name, null, null, { silent: true })")
		expect(fn).toContain("await printInvoiceByName(invoiceData.name)")

		const from = source.indexOf("await offlineStore.saveInvoiceOffline(invoiceData);")
		const to = source.indexOf("const soldItemCodes", from)
		if (from === -1 || to === -1) throw new Error("offline branch not found")
		const branch = source.slice(from, to)
		expect(branch).toContain("const autoPrint = Boolean(shiftStore.autoPrintEnabled);")
		expect(branch.indexOf("if (!autoPrint) {")).toBeGreaterThan(-1)
		expect(branch.indexOf("if (!autoPrint) {")).toBeLessThan(branch.indexOf("uiStore.showSuccess("))
		expect(branch).toContain("showWarning(")
		expect(branch).toContain('"Invoice saved offline. No receipt was printed."')
		expect(branch).toContain('"Invoice saved offline. Will sync when online"')
		expect(branch).not.toContain("printInvoiceByName")
		expect(branch).not.toContain("handlePrintInvoice")
	})

	it("068a1: a failed silent print is visible and gates the printer toast", () => {
		const source = readFileSync(fileURLToPath(new URL("../pages/POSSale.vue", import.meta.url)), "utf8")
		const start = source.indexOf("async function handlePrintInvoice(")
		if (start === -1) throw new Error("handlePrintInvoice not found")
		const fn = source.slice(start, source.indexOf("\n}", start))
		expect(fn).toContain("return true;")
		expect(fn).toContain("return false;")
		expect(fn).toContain("window.frappe?.msgprint(")
		const tail = fn.slice(fn.indexOf("catch (error)"))
		expect(tail).toContain("if (posSettingsStore.silentPrint) {")
		expect(tail).toContain("showError(")
		expect(tail).toContain('"Receipt not printed. Press Print to try again."')

		const from = source.indexOf("if (shiftStore.autoPrintEnabled) {")
		const to = source.indexOf("uiStore.showSuccess(invoiceName", from)
		if (from === -1 || to === -1) throw new Error("auto-print branch not found")
		const branch = source.slice(from, to)
		expect(branch).toContain("const printed = await handlePrintInvoice({ name: invoiceName });")
		const gate = branch.indexOf("if (printed || !posSettingsStore.silentPrint) {")
		expect(gate).toBeGreaterThan(-1)
		expect(gate).toBeLessThan(branch.indexOf('"Invoice {0} created and sent to printer"'))
	})
})
