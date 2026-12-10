// @vitest-environment jsdom
import { readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { BUTTON_STYLE } from "./utils/recovery"

const here = dirname(fileURLToPath(import.meta.url))
const mainJs = readFileSync(resolve(here, "main.js"), "utf8")
const indexHtml = readFileSync(resolve(here, "../index.html"), "utf8")

function bootScript() {
	const open = indexHtml.indexOf("<script>")
	const close = indexHtml.indexOf("</script>", open)
	expect(open).toBeGreaterThan(-1)
	expect(indexHtml.indexOf("<script>", open + 1)).toBe(-1)
	return {
		open,
		code: indexHtml.slice(open + "<script>".length, close),
	}
}

describe("boot wiring (spec 073l)", () => {
	beforeEach(() => {
		vi.useFakeTimers()
		document.body.innerHTML = ""
	})
	afterEach(() => {
		vi.useRealTimers()
		document.body.innerHTML = ""
	})

	it("W1 main.js wires every recovery hook and never cancels an event", () => {
		for (const piece of [
			"app.config.errorHandler",
			'addEventListener("unhandledrejection"',
			'addEventListener("vite:preloadError"',
			"router.onError(",
			"router.isReady()",
			'addEventListener("visibilitychange"',
			"onAuthError",
			'sessionGuard.suspect("csrf-timer")',
			"initializeApp().catch(",
			"userResource.fetch().catch(",
			"router.afterEach(",
			"noticeEndsOn(",
			"isMounted",
		]) {
			expect(mainJs, piece).toContain(piece)
		}
		expect(mainJs).not.toContain("preventDefault")
	})

	it("W2 the boot script shows the notice at 20 s when Vue never mounted", () => {
		const { open, code } = bootScript()
		expect(open).toBeLessThan(indexHtml.indexOf('<script type="module"'))
		expect(code).not.toContain("{{")
		expect(code).not.toContain("{%")

		document.body.innerHTML = '<div id="app"></div>'
		new Function(code)()
		vi.advanceTimersByTime(19999)
		expect(document.getElementById("pos-boot-notice")).toBeNull()
		vi.advanceTimersByTime(1)
		const notice = document.querySelector("#app #pos-boot-notice")
		expect(notice).not.toBeNull()
		expect(notice.textContent).toContain("The POS did not load. / El POS no cargó.")
		const button = notice.querySelector("button")
		expect(button).not.toBeNull()
		expect(button.textContent).toBe("Reload page / Recargar la página")
		expect(button.getAttribute("style")).toBe(BUTTON_STYLE)
	})

	it("W3 the boot script stays quiet when #app already has content", () => {
		const { code } = bootScript()
		document.body.innerHTML = '<div id="app"><div>mounted</div></div>'
		new Function(code)()
		vi.advanceTimersByTime(20000)
		expect(document.getElementById("pos-boot-notice")).toBeNull()
	})
})
