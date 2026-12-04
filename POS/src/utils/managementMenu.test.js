import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { canOpenManagementItem } from "./managementMenu"

const posSale = readFileSync(
	fileURLToPath(new URL("../pages/POSSale.vue", import.meta.url)),
	"utf8",
)

// Body of `function NAME(`: from its opening brace to the first closing brace at column 0.
function body(source, name) {
	const start = source.search(new RegExp(`function ${name}\\(`))
	if (start === -1) throw new Error(`function ${name} not found`)
	const open = source.indexOf("{", start)
	return source.slice(open + 1, source.indexOf("\n}", open))
}

describe("management menu", () => {
	it("canOpenManagementItem", () => {
		const table = [
			["settings", false, false],
			["settings", undefined, false],
			["settings", true, true],
			["promotions", false, true],
			["invoices", false, true],
			["products", false, true],
		]
		for (const [item, canEdit, expected] of table) {
			expect(canOpenManagementItem(item, canEdit), `${item} ${canEdit}`).toBe(expected)
		}
	})

	it("POSSale wiring", () => {
		expect(posSale).toContain(':can-edit-settings="canEditSettings"')
		expect(posSale).toContain('checkPermission("POS Settings", "write")')
		expect(posSale).toContain("clearPermissionCache();")
		expect(posSale).not.toContain('checkPermission("POS Profile"')
		expect(body(posSale, "handleManagementMenuClick").trimStart()).toMatch(
			/^if \(!canOpenManagementItem\(menuItem, canEditSettings\.value\)\) return;/,
		)
	})
})
