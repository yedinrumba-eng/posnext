import { describe, expect, it } from "vitest"
import { createScanQueue } from "./scanQueue"

// Spec 086b: the queue keeps the codes that did not exist, so the register can offer to add them.
const tr = (text, replace) => (replace ? text.replace(/{(\d+)}/g, (_, n) => replace[n]) : text)
globalThis.__ = tr

const NOT_FOUND = (code) => `Item Not Found: No item found with barcode: ${code}`

function make() {
	return createScanQueue({
		search: () => null,
		searchCache: async () => [],
		add: () => {},
		quantity: () => 0,
		isBlocked: () => false,
	})
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

async function scan(queue, ...codes) {
	for (const code of codes) queue.enqueue(code, false)
	await settle()
}

describe("scanQueue missing codes", () => {
	it("C1 a code that does not exist stays in missing until forget, with its notice", async () => {
		const queue = make()
		await scan(queue, "999999999994", "12345678")
		expect(queue.missing).toEqual(["999999999994", "12345678"])
		queue.forget("999999999994")
		expect(queue.missing).toEqual(["12345678"])
		expect(queue.notices).toEqual([NOT_FOUND("12345678")])
	})

	it("C2 missing keeps the last 20 without repeats, and the notices stay complete", async () => {
		const queue = make()
		const codes = Array.from({ length: 21 }, (_, i) => String(10000000 + i))
		await scan(queue, ...codes)
		expect(queue.missing).toEqual(codes.slice(1))
		expect(queue.notices).toHaveLength(21)
		await scan(queue, codes[5])
		expect(queue.missing).toHaveLength(20)
		expect(queue.missing.filter((code) => code === codes[5])).toHaveLength(1)
		expect(queue.missing[19]).toBe(codes[5])
		expect(queue.notices).toHaveLength(22)
	})

	it("C3 dismiss empties both lists, and a code with letters does not enter missing", async () => {
		const queue = make()
		await scan(queue, "ABC12345678", "1234567", "123456789012345", "999999999994")
		expect(queue.missing).toEqual(["999999999994"])
		expect(queue.notices).toHaveLength(4)
		queue.dismiss()
		expect(queue.missing).toEqual([])
		expect(queue.notices).toEqual([])
	})
})
