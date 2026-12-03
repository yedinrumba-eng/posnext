import { readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { createPinia, setActivePinia } from "pinia"
import { beforeEach, describe, expect, it } from "vitest"
import { clampLeftPanelWidth, usePOSUIStore } from "./posUI"

describe("posUI splitter clamp (spec 072)", () => {
	beforeEach(() => {
		setActivePinia(createPinia())
	})

	it("072: clamp caps 800 to 600 in a 960 container", () => {
		expect(clampLeftPanelWidth(800, 960)).toBe(600)
	})

	it("072: clamp keeps 500 in a 960 container", () => {
		expect(clampLeftPanelWidth(500, 960)).toBe(500)
	})

	it("072: clamp raises 100 to 320", () => {
		expect(clampLeftPanelWidth(100, 960)).toBe(320)
	})

	it("072: clamp with an invalid container gives 320", () => {
		expect(clampLeftPanelWidth(800, 0)).toBe(320)
		expect(clampLeftPanelWidth(800, Number.NaN)).toBe(320)
		expect(clampLeftPanelWidth(800, null)).toBe(320)
		expect(clampLeftPanelWidth(800, undefined)).toBe(320)
	})

	it("072: clamp keeps 800 in a 1856 container", () => {
		expect(clampLeftPanelWidth(800, 1856)).toBe(800)
	})

	it("072: the store default becomes 600 in a 960 container", () => {
		const store = usePOSUIStore()
		expect(store.leftPanelWidth).toBe(800)
		store.updateLayoutBounds(960)
		expect(store.leftPanelWidth).toBe(600)
		store.updateLayoutBounds(1856)
		expect(store.leftPanelWidth).toBe(600)
	})

	it("072: a dragged 500 survives a 960 re-clamp", () => {
		const store = usePOSUIStore()
		store.setLeftPanelWidth(500, 960)
		store.updateLayoutBounds(960)
		expect(store.leftPanelWidth).toBe(500)
	})

	it("072: updateLayoutBounds ignores 0 and null", () => {
		const store = usePOSUIStore()
		store.updateLayoutBounds(0)
		expect(store.leftPanelWidth).toBe(800)
		store.updateLayoutBounds(null)
		expect(store.leftPanelWidth).toBe(800)
	})

	it("072: the store still exposes clampLeftPanelWidth", () => {
		const store = usePOSUIStore()
		expect(store.clampLeftPanelWidth(800, 960)).toBe(600)
	})

	it("072: POSSale re-clamps the splitter through the layout container", () => {
		const here = dirname(fileURLToPath(import.meta.url))
		const source = readFileSync(resolve(here, "../pages/POSSale.vue"), "utf8")
		expect(source).toContain(
			'import { useWidthObserver } from "@/composables/useWidthObserver";',
		)
		expect(source).toContain(
			"useWidthObserver(containerRef, (width) => uiStore.updateLayoutBounds(width), { isPaused: () => uiStore.isResizing });",
		)
	})
})
