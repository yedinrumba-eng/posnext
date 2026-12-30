import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

// Static checks (the vitest environment is node, there is no DOM), spec 095.
const sale = readFileSync(fileURLToPath(new URL("./POSSale.vue", import.meta.url)), "utf8").replace(
	/\r\n/g,
	"\n",
)

const CALL = "itemStore.setSelectedItemGroup(null)"

// Body of `function NAME(`: from its opening brace to the first closing brace at column 0.
function body(name) {
	const start = sale.search(new RegExp(`function ${name}\\(`))
	if (start === -1) throw new Error(`function ${name} not found`)
	const open = sale.indexOf("{", start)
	return sale.slice(open + 1, sale.indexOf("\n}", open))
}

describe("the register opens on All Items", () => {
	it("I1 loading the page goes to All Items, at the top level of the setup", () => {
		const store = sale.indexOf("\nconst itemStore = useItemSearchStore();")
		// no indentation: the line is at the top level of the script setup
		const call = sale.indexOf(`\n${CALL}`)

		expect(store).not.toBe(-1)
		expect(call).toBeGreaterThan(store)
	})

	it("I2 opening a shift goes to All Items before the first await and outside the if", () => {
		// comments out: a comment may name the await
		const opened = body("handleShiftOpened").replace(/\/\/.*$/gm, "")
		// one tab: the line belongs to the function itself, not to the if
		const call = opened.indexOf(`\n\t${CALL}`)
		const firstAwait = opened.search(/\bawait /)

		expect(firstAwait).not.toBe(-1)
		expect(call).not.toBe(-1)
		expect(call).toBeLessThan(firstAwait)
	})
})
