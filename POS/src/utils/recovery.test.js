// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
	AUTO_RELOAD_KEY,
	BUTTON_STYLE,
	NOTICE_ID,
	createRecovery,
	hasUnsentWork,
	isBlank,
	noticeEndsOn,
} from "./recovery"

const NOW = 1_800_000_000_000
const MIN = 60 * 1000

function memoryStorage(initial = null) {
	let value = initial
	return {
		getItem: vi.fn(() => value),
		setItem: vi.fn((_key, next) => {
			value = next
		}),
	}
}

function setup(overrides = {}) {
	const storage = memoryStorage()
	const deps = {
		doc: document,
		isLoginRoute: vi.fn(() => false),
		goToLogin: vi.fn().mockResolvedValue(undefined),
		getCartItems: vi.fn(() => []),
		readQueue: vi.fn().mockResolvedValue([]),
		reload: vi.fn(),
		getStorage: () => storage,
		isOnline: vi.fn(() => true),
		t: (msg) => msg,
		now: () => NOW,
		...overrides,
	}
	return { recovery: createRecovery(deps), deps, storage }
}

async function blankCheck(recovery, reason = "vue") {
	const pending = recovery.checkBlank(reason)
	await vi.advanceTimersByTimeAsync(3000)
	return pending
}

const buttonByText = (text) =>
	[...document.querySelectorAll(`#${NOTICE_ID} button`)].find((b) => b.textContent === text)

describe("recovery (spec 073l)", () => {
	beforeEach(() => {
		vi.useFakeTimers()
		document.body.innerHTML = '<div id="app"></div>'
	})
	afterEach(() => {
		vi.useRealTimers()
		document.body.innerHTML = ""
	})

	it("R1 isBlank looks at text and controls", () => {
		const make = (html) => {
			const el = document.createElement("div")
			el.innerHTML = html
			return el
		}
		expect(isBlank(null)).toBe(true)
		expect(isBlank(make(""))).toBe(true)
		expect(isBlank(make("<div></div>"))).toBe(true)
		expect(isBlank(make("<p>hello</p>"))).toBe(false)
		expect(isBlank(make("<svg></svg>"))).toBe(false)
		expect(isBlank(make("<button></button>"))).toBe(false)
		expect(isBlank(make("<input>"))).toBe(false)
		expect(isBlank(make("<img>"))).toBe(false)
	})

	it("R2 hasUnsentWork treats anything doubtful as work", async () => {
		const readQueue = vi.fn().mockResolvedValue([])
		expect(await hasUnsentWork({ getCartItems: () => [{ item_code: "A" }], readQueue })).toBe(true)
		expect(readQueue).not.toHaveBeenCalled()
		expect(await hasUnsentWork({ getCartItems: () => [], readQueue })).toBe(false)
		expect(
			await hasUnsentWork({ getCartItems: () => [], readQueue: async () => [{ id: 1 }] }),
		).toBe(true)
		expect(await hasUnsentWork({ getCartItems: () => [], readQueue: async () => null })).toBe(true)
		expect(
			await hasUnsentWork({
				getCartItems: () => [],
				readQueue: () => Promise.reject(new Error("db down")),
			}),
		).toBe(true)
		expect(
			await hasUnsentWork({
				getCartItems: () => {
					throw new Error("no pinia")
				},
				readQueue,
			}),
		).toBe(true)
	})

	it("R3 sessionExpired goes to login only when nothing is unsent", async () => {
		const inLogin = setup({ isLoginRoute: vi.fn(() => true) })
		expect(await inLogin.recovery.sessionExpired()).toBe("noop")
		expect(inLogin.deps.goToLogin).not.toHaveBeenCalled()

		const safe = setup()
		expect(await safe.recovery.sessionExpired()).toBe("login")
		expect(safe.deps.goToLogin).toHaveBeenCalledTimes(1)
		expect(document.getElementById(NOTICE_ID)).toBeNull()
		expect(safe.deps.reload).not.toHaveBeenCalled()

		const busy = setup({ getCartItems: () => [{ item_code: "A" }] })
		expect(await busy.recovery.sessionExpired()).toBe("notice")
		expect(busy.deps.goToLogin).not.toHaveBeenCalled()
		expect(document.getElementById(NOTICE_ID).dataset.kind).toBe("session")
		buttonByText("Sign in").click()
		expect(busy.deps.goToLogin).toHaveBeenCalledTimes(1)
		expect(document.getElementById(NOTICE_ID)).toBeNull()

		const failing = setup({ goToLogin: vi.fn().mockRejectedValue(new Error("nav failed")) })
		expect(await failing.recovery.sessionExpired()).toBe("notice")
		expect(document.getElementById(NOTICE_ID).dataset.kind).toBe("session")
	})

	it("R4 a screen with content is left alone", async () => {
		document.getElementById("app").innerHTML = "<p>Point of sale</p>"
		const { recovery, deps } = setup()
		expect(await blankCheck(recovery)).toBe("ok")
		expect(deps.reload).not.toHaveBeenCalled()
		expect(document.getElementById(NOTICE_ID)).toBeNull()
	})

	it("R5 a blank screen with nothing unsent reloads once and stores one mark", async () => {
		const { recovery, deps, storage } = setup()
		const pending = recovery.checkBlank("vue")
		await vi.advanceTimersByTimeAsync(2999)
		expect(deps.readQueue).not.toHaveBeenCalled()
		expect(deps.reload).not.toHaveBeenCalled()
		await vi.advanceTimersByTimeAsync(1)
		expect(await pending).toBe("reload")
		expect(deps.reload).toHaveBeenCalledTimes(1)
		expect(storage.setItem).toHaveBeenCalledTimes(1)
		const [key, saved] = storage.setItem.mock.calls[0]
		expect(key).toBe(AUTO_RELOAD_KEY)
		expect(JSON.parse(saved)).toEqual([NOW])
	})

	it("R6 two reloads in 10 minutes means a notice, older marks do not count", async () => {
		const recent = setup()
		recent.storage.getItem.mockReturnValue(JSON.stringify([NOW - 9 * MIN, NOW - 9 * MIN]))
		expect(await blankCheck(recent.recovery)).toBe("notice")
		expect(recent.deps.reload).not.toHaveBeenCalled()
		expect(document.getElementById(NOTICE_ID).dataset.kind).toBe("error")

		document.body.innerHTML = '<div id="app"></div>'
		const old = setup()
		old.storage.getItem.mockReturnValue(JSON.stringify([NOW - 11 * MIN, NOW - 11 * MIN]))
		expect(await blankCheck(old.recovery)).toBe("reload")
		expect(old.deps.reload).toHaveBeenCalledTimes(1)
	})

	it("R7 offline or unsent work never reloads on its own", async () => {
		const offline = setup({ isOnline: vi.fn(() => false) })
		expect(await blankCheck(offline.recovery)).toBe("notice")
		expect(offline.deps.reload).not.toHaveBeenCalled()
		expect(offline.storage.setItem).not.toHaveBeenCalled()

		document.body.innerHTML = '<div id="app"></div>'
		const busy = setup({ readQueue: vi.fn().mockResolvedValue([{ id: 1 }]) })
		expect(await blankCheck(busy.recovery)).toBe("notice")
		expect(busy.deps.reload).not.toHaveBeenCalled()
	})

	it("R8 a broken sessionStorage means a notice, never a reload", async () => {
		const noRead = setup({
			getStorage: () => ({
				getItem: () => {
					throw new Error("denied")
				},
				setItem: () => {},
			}),
		})
		expect(await blankCheck(noRead.recovery)).toBe("notice")
		expect(noRead.deps.reload).not.toHaveBeenCalled()

		document.body.innerHTML = '<div id="app"></div>'
		const noWrite = setup({
			getStorage: () => ({
				getItem: () => null,
				setItem: () => {
					throw new Error("quota")
				},
			}),
		})
		expect(await blankCheck(noWrite.recovery)).toBe("notice")
		expect(noWrite.deps.reload).not.toHaveBeenCalled()
	})

	it("R9 the notice is a single alert outside #app with working buttons", () => {
		const { recovery, deps, storage } = setup()
		recovery.showNotice("error")
		recovery.showNotice("error")
		const notices = document.querySelectorAll(`#${NOTICE_ID}`)
		expect(notices).toHaveLength(1)
		const notice = notices[0]
		expect(notice.parentElement).toBe(document.body)
		expect(document.getElementById("app").contains(notice)).toBe(false)
		expect(notice.getAttribute("role")).toBe("alert")

		for (const button of notice.querySelectorAll("button")) {
			expect(button.getAttribute("style")).toBe(BUTTON_STYLE)
		}
		recovery.showNotice("session")
		const sessionButtons = document.querySelectorAll(`#${NOTICE_ID} button`)
		expect(sessionButtons).toHaveLength(1)
		expect(sessionButtons[0].getAttribute("style")).toBe(BUTTON_STYLE)
		recovery.showNotice("error")

		buttonByText("Reload page").click()
		expect(deps.reload).toHaveBeenCalledTimes(1)
		expect(storage.setItem).not.toHaveBeenCalled()

		buttonByText("Close").click()
		expect(document.getElementById(NOTICE_ID)).toBeNull()
	})

	it("R12 a failing Sign in brings the session notice back", async () => {
		const cart = () => [{ item_code: "A" }]
		const rejecting = setup({
			getCartItems: cart,
			goToLogin: vi.fn().mockRejectedValue(new Error("nav failed")),
		})
		rejecting.recovery.showNotice("session")
		buttonByText("Sign in").click()
		await vi.advanceTimersByTimeAsync(0)
		expect(rejecting.deps.goToLogin).toHaveBeenCalledTimes(1)
		expect(document.querySelectorAll(`#${NOTICE_ID}`)).toHaveLength(1)
		expect(document.getElementById(NOTICE_ID).dataset.kind).toBe("session")

		document.body.innerHTML = '<div id="app"></div>'
		const throwing = setup({
			getCartItems: cart,
			goToLogin: vi.fn(() => {
				throw new Error("sync failure")
			}),
		})
		throwing.recovery.showNotice("session")
		buttonByText("Sign in").click()
		await vi.advanceTimersByTimeAsync(0)
		expect(throwing.deps.goToLogin).toHaveBeenCalledTimes(1)
		expect(document.querySelectorAll(`#${NOTICE_ID}`)).toHaveLength(1)
		expect(document.getElementById(NOTICE_ID).dataset.kind).toBe("session")
	})

	it("R13 before the app mounts only a boot failure is judged", async () => {
		const { recovery, deps } = setup({ isMounted: () => false })
		const waiting = recovery.checkBlank("rejection")
		expect(await waiting).toBe("waiting")
		await vi.advanceTimersByTimeAsync(3000)
		expect(deps.reload).not.toHaveBeenCalled()
		expect(deps.readQueue).not.toHaveBeenCalled()
		expect(document.getElementById(NOTICE_ID)).toBeNull()

		expect(await blankCheck(recovery, "boot")).toBe("reload")
		expect(deps.reload).toHaveBeenCalledTimes(1)
	})

	it("R14 the notice ends only on Login or POSSale reached without failure", () => {
		expect(noticeEndsOn({ name: "Login" }, undefined)).toBe(true)
		expect(noticeEndsOn({ name: "POSSale" }, null)).toBe(true)
		expect(noticeEndsOn({ name: "Login" }, new Error("aborted"))).toBe(false)
		expect(noticeEndsOn({ name: "POSSale" }, { type: 4 })).toBe(false)
		expect(noticeEndsOn({ name: "Other" }, undefined)).toBe(false)
		expect(noticeEndsOn(undefined, undefined)).toBe(false)
	})

	it("R10 two checks in a row evaluate the screen once", async () => {
		const spy = vi.spyOn(document, "getElementById")
		const { recovery } = setup()
		const first = recovery.checkBlank("vue")
		const second = recovery.checkBlank("rejection")
		await vi.advanceTimersByTimeAsync(3000)
		await first
		await second
		const appLookups = spy.mock.calls.filter(([id]) => id === "app")
		expect(appLookups).toHaveLength(1)
		spy.mockRestore()
	})

	it("R11 every visible text goes through t", () => {
		const t = vi.fn((msg) => `<${msg}>`)
		const { recovery } = setup({ t })
		recovery.showNotice("session")
		recovery.showNotice("error")
		expect(new Set(t.mock.calls.map(([msg]) => msg))).toEqual(
			new Set([
				"Session expired, please login again",
				"Sign in",
				"An error occurred",
				"Reload page",
				"Close",
			]),
		)
		expect(document.getElementById(NOTICE_ID).textContent).toContain("<An error occurred>")
	})
})
