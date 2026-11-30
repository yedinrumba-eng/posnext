import { PIN_TIMEOUT_MS } from "./pinLogin"

export const PIN_REGISTER_KEY = "korvex_pin_register"
export const IDLE_KEY = "korvex_pin_last_activity"
export const IDLE_LIMIT_MS = 600000
export const IDLE_TICK_MS = 15000
export const LOGOUT_URL = "/api/method/logout"
export const ACTIVITY_EVENTS = ["pointerdown", "keydown", "touchstart"]

const CSRF_PLACEHOLDER = "{{ csrf_token }}"

// Reading localStorage can throw when the browser blocks site data: these helpers never throw.
function browserStorage() {
	try {
		return globalThis.localStorage
	} catch {
		return null
	}
}

// The mark only says "this register signs in with a PIN". It never holds a PIN or a cookie.
export function rememberPinRegister(kind, storage = browserStorage()) {
	try {
		if (kind === "ok" || kind === "device_locked") {
			storage.setItem(PIN_REGISTER_KEY, "1")
		} else if (kind === "disabled" || kind === "device_invalid") {
			storage.removeItem(PIN_REGISTER_KEY)
		}
	} catch {
		// ignored on purpose: a blocked or missing storage leaves the register as it was
	}
}

export function isPinRegister(storage = browserStorage()) {
	try {
		return storage.getItem(PIN_REGISTER_KEY) === "1"
	} catch {
		return false
	}
}

// Fails closed: an unknown connection state or an unreadable queue blocks the switch.
// A null list means "the queue could not be read": callers pass null, never [], when the read fails.
export function switchBlock(offline, pendingList) {
	if (offline !== false) return "offline"
	if (!Array.isArray(pendingList) || pendingList.length > 0) return "queue"
	return null
}

export async function confirmServerLogout({ fetchImpl, csrfToken, timeoutMs } = {}) {
	let timer = null
	try {
		const doFetch = fetchImpl ?? globalThis.fetch.bind(globalThis)
		const limit = timeoutMs ?? PIN_TIMEOUT_MS
		const headers = { Accept: "application/json" }
		if (typeof csrfToken === "string" && csrfToken !== "" && csrfToken !== CSRF_PLACEHOLDER) {
			headers["X-Frappe-CSRF-Token"] = csrfToken
		}
		const controller = new AbortController()
		timer = setTimeout(() => controller.abort(), limit)
		const response = await doFetch(LOGOUT_URL, {
			method: "POST",
			credentials: "same-origin",
			cache: "no-store",
			redirect: "error",
			headers,
			signal: controller.signal,
		})
		return response?.ok === true
	} catch {
		return false
	} finally {
		if (timer !== null) clearTimeout(timer)
	}
}

export function switchMessage(result, __) {
	try {
		switch (result) {
			case "offline":
				return __("No connection. Switching cashier needs a connection.")
			case "queue":
				return __("Offline sales are not synced yet. Sync them before switching cashier.")
			case "logout_failed":
				return __("Could not sign out on the server. Check the connection and try again.")
			default:
				return ""
		}
	} catch {
		return ""
	}
}

// The idle clock only stores a number of milliseconds, so a reload does not restart it.
export function readLastActivity(storage = browserStorage()) {
	try {
		const value = Number.parseInt(storage.getItem(IDLE_KEY), 10)
		return Number.isSafeInteger(value) && value >= 0 ? value : null
	} catch {
		return null
	}
}

export function writeLastActivity(ms, storage = browserStorage()) {
	try {
		storage.setItem(IDLE_KEY, String(ms))
	} catch {
		// ignored on purpose: the clock in memory still counts
	}
}

export function forgetLastActivity(storage = browserStorage()) {
	try {
		storage.removeItem(IDLE_KEY)
	} catch {
		// ignored on purpose: nothing to forget without a storage
	}
}
