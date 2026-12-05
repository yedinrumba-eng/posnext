import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { showCloseAndOpenNew } from "./shiftDialog"

// Static checks (the vitest environment is node, there is no DOM), spec 073b.
const read = (relative) =>
	readFileSync(fileURLToPath(new URL(relative, import.meta.url)), "utf8").replace(/\r\n/g, "\n")
const count = (source, text) => source.split(text).length - 1

describe("shift dialog", () => {
	it("showCloseAndOpenNew only on step 3 and not in view-only mode", () => {
		const table = [
			[{ step: 3, viewOnly: false }, true],
			[{ step: 3, viewOnly: true }, false],
			[{ step: 1, viewOnly: false }, false],
			[{ step: 3 }, true],
		]
		for (const [args, expected] of table) {
			expect(showCloseAndOpenNew(args), JSON.stringify(args)).toBe(expected)
		}
	})

	it("ShiftOpeningDialog has the viewOnly prop and guards the Close & Open New button", () => {
		const dialog = read("../components/ShiftOpeningDialog.vue")
		expect(dialog).toContain("viewOnly: { type: Boolean, default: false }")
		const button = dialog.match(/<Button\b[^>]*@click="closeAndOpenNew"[^>]*>/)
		expect(button).not.toBeNull()
		expect(button[0]).toContain('v-if="showCloseAndOpenNew({ step, viewOnly })"')
	})

	it("ShiftOpeningDialog does not talk about closing the shift in view-only mode", () => {
		const dialog = read("../components/ShiftOpeningDialog.vue")
		expect(dialog).toContain(
			"viewOnly ? __('You have an open shift.') : __('You have an open shift. Would you like to resume it or close it and open a new one?')",
		)
	})

	it("POSSale routes every opener through openShiftDialog", () => {
		const sale = read("../pages/POSSale.vue")
		expect(count(sale, "openShiftDialog(true)")).toBe(2)
		expect(count(sale, "openShiftDialog(false)")).toBe(3)
		expect(count(sale, "uiStore.showOpenShiftDialog = true")).toBe(1)
		expect(sale).toContain(':view-only="shiftViewOnly"')
		expect(sale).toMatch(/watch\(\s*\(\) => uiStore\.showOpenShiftDialog/)
	})
})
