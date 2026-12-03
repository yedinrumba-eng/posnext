import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
	PRINT_LOAD_TIMEOUT_MS,
	PRINT_REMOVE_FALLBACK_MS,
	printViaIframe,
} from "./printFrame"

const URL =
	"/printview?doctype=Sales+Invoice&name=ACC-SINV-1&format=POS+Receipt+US&no_letterhead=1&_lang=en&_t=1795122299284"

// Fake document: one fake iframe, load and afterprint are fired by hand.
function makeDoc({ rendered = true, printThrows = false } = {}) {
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
			print: vi.fn(() => {
				if (printThrows) throw new Error("print blew up")
			}),
			addEventListener(name, fn) {
				this.listeners[name] = fn
			},
		},
		contentDocument: {
			querySelector: (s) => (rendered && s === ".print-format" ? {} : null),
		},
	}
	const doc = {
		createElement: vi.fn(() => frame),
		body: { appendChild: vi.fn() },
	}
	return { doc, frame }
}

beforeEach(() => {
	vi.useFakeTimers()
})

afterEach(() => {
	vi.useRealTimers()
})

describe("printViaIframe", () => {
	it("068: one hidden frame prints once on load", async () => {
		const { doc, frame } = makeDoc()
		const promise = printViaIframe(URL, "key-1", doc)
		expect(doc.body.appendChild).toHaveBeenCalledTimes(1)
		expect(frame.src).toBe(URL)
		expect(frame.attrs["data-print-frame"]).toBe("key-1")
		expect(frame.style.cssText).toContain("width:0")
		expect(frame.style.cssText).not.toContain("display:none")
		frame.listeners.load()
		expect(frame.contentWindow.print).toHaveBeenCalledTimes(1)
		await expect(promise).resolves.toBe(true)
	})

	it("068: afterprint removes the frame once", async () => {
		const { doc, frame } = makeDoc()
		const promise = printViaIframe(URL, "key-2", doc)
		frame.listeners.load()
		await promise
		frame.contentWindow.listeners.afterprint()
		expect(frame.remove).toHaveBeenCalledTimes(1)
		vi.advanceTimersByTime(PRINT_REMOVE_FALLBACK_MS)
		expect(frame.remove).toHaveBeenCalledTimes(1)
	})

	it("068: the fallback timer removes the frame", async () => {
		const { doc, frame } = makeDoc()
		const promise = printViaIframe(URL, "key-3", doc)
		frame.listeners.load()
		await promise
		expect(frame.remove).not.toHaveBeenCalled()
		vi.advanceTimersByTime(PRINT_REMOVE_FALLBACK_MS)
		expect(frame.remove).toHaveBeenCalledTimes(1)
	})

	it("068: a page without the receipt is not printed", async () => {
		const { doc, frame } = makeDoc({ rendered: false })
		const promise = printViaIframe(URL, "key-4", doc)
		const assertion = expect(promise).rejects.toThrow(
			"Print view did not render",
		)
		frame.listeners.load()
		await assertion
		expect(frame.contentWindow.print).not.toHaveBeenCalled()
		expect(frame.remove).toHaveBeenCalledTimes(1)
	})

	it("068: a frame that never loads times out", async () => {
		const { doc, frame } = makeDoc()
		const promise = printViaIframe(URL, "key-5", doc)
		const assertion = expect(promise).rejects.toThrow("Print view timed out")
		vi.advanceTimersByTime(PRINT_LOAD_TIMEOUT_MS)
		await assertion
		expect(frame.contentWindow.print).not.toHaveBeenCalled()
		expect(frame.remove).toHaveBeenCalledTimes(1)
	})

	it("068: a double tap starts one frame", async () => {
		const { doc, frame } = makeDoc()
		const first = printViaIframe(URL, "key-6", doc)
		const second = printViaIframe(URL, "key-6", doc)
		expect(second).toBe(first)
		expect(doc.createElement).toHaveBeenCalledTimes(1)
		frame.listeners.load()
		await first
		frame.contentWindow.listeners.afterprint()
		const third = printViaIframe(URL, "key-6", doc)
		expect(doc.createElement).toHaveBeenCalledTimes(2)
		expect(third).not.toBe(first)
	})

	it("068: a print that throws rejects and cleans up", async () => {
		const { doc, frame } = makeDoc({ printThrows: true })
		const promise = printViaIframe(URL, "key-7", doc)
		const assertion = expect(promise).rejects.toThrow("print blew up")
		frame.listeners.load()
		await assertion
		expect(frame.remove).toHaveBeenCalledTimes(1)
	})
})
