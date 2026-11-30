export const PIN_CASHIERS_URL = "/api/method/korvexcio.pin_login.pin_cashiers"
export const PIN_LOGIN_URL = "/api/method/korvexcio.pin_login.pin_login"
export const OWNER_LOGIN_URL = "/login?redirect-to=%2Fpos"
export const PIN_LENGTH = 6
export const PIN_TIMEOUT_MS = 15000

const PLAIN_CODES = [
	"disabled",
	"cross_site",
	"session_active",
	"device_invalid",
	"device_locked",
	"not_allowed",
]

function positiveInteger(value) {
	return Number.isInteger(value) && value >= 1 ? value : null
}

function deviceOf(message) {
	return typeof message.device === "string" ? message.device : ""
}

function validRows(rows) {
	if (!Array.isArray(rows)) return []
	const valid = []
	for (const row of rows) {
		if (!row || typeof row !== "object") continue
		const { id, name } = row
		if (typeof id !== "string" || typeof name !== "string") continue
		if (id.trim() === "" || name.trim() === "") continue
		valid.push({ id, name })
	}
	return valid
}

export function parsePinMessage(message) {
	const serverError = { kind: "server_error" }
	if (!message || typeof message !== "object") return serverError
	const { ok, code } = message
	if (typeof ok !== "boolean" || typeof code !== "string") return serverError
	if (ok === true) {
		if (code !== "ok") return serverError
		return { kind: "ok", device: deviceOf(message), cashiers: validRows(message.cashiers) }
	}
	if (code === "device_locked") return { kind: code, device: deviceOf(message) }
	if (PLAIN_CODES.includes(code)) return { kind: code }
	if (code === "bad_pin") {
		return { kind: code, attemptsLeft: positiveInteger(message.attempts_left) }
	}
	if (code === "cashier_locked") {
		return { kind: code, retryAfter: positiveInteger(message.retry_after) }
	}
	return serverError
}

export async function postPin(url, body, options = {}) {
	const fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis)
	const isOnline = options.isOnline ?? (() => globalThis.navigator?.onLine !== false)
	const timeoutMs = options.timeoutMs ?? PIN_TIMEOUT_MS
	let timer = null
	try {
		if (!isOnline()) return { kind: "offline" }
		const controller = new AbortController()
		timer = setTimeout(() => controller.abort(), timeoutMs)
		let response
		try {
			response = await fetchImpl(url, {
				method: "POST",
				credentials: "same-origin",
				cache: "no-store", redirect: "error",
				headers: { "Content-Type": "application/json", Accept: "application/json" },
				body: JSON.stringify(body),
				signal: controller.signal,
			})
		} catch {
			return { kind: "offline" }
		}
		const status = response?.status
		if (status === 401 || status === 403) return { kind: "refused" }
		if (status === 429) return { kind: "rate_limited" }
		if (!response?.ok || typeof status !== "number" || status < 200 || status > 299) {
			return { kind: "server_error" }
		}
		let data
		try {
			data = await response.json()
		} catch {
			return { kind: "server_error" }
		}
		return parsePinMessage(data?.message)
	} catch {
		return { kind: "server_error" }
	} finally {
		if (timer !== null) clearTimeout(timer)
	}
}

export function pinMessage(outcome, __) {
	switch (outcome?.kind) {
		case "offline":
			return __("No connection. Signing in needs a connection.")
		case "rate_limited":
			return __("Too many sign-in attempts from this store. Wait a minute and try again.")
		case "refused":
			return __("Sign-in is not allowed from this network or at this hour. Ask the owner.")
		case "server_error":
			return __("The server had a problem. Try again in a moment.")
		case "cross_site":
			return __("Sign-in was blocked for safety. Reload the page and try again.")
		case "session_active":
			return __("Someone is already signed in on this register. Reload the page.")
		case "device_invalid":
			return __("This register is not enrolled for PIN sign-in. Ask the owner.")
		case "device_locked":
			return __("This register is locked after too many wrong PINs. Ask the owner to unlock it.")
		case "not_allowed":
			return __("This cashier cannot sign in with a PIN here. Ask the owner.")
		case "bad_pin": {
			const n = outcome.attemptsLeft
			if (n === null || n === undefined) return __("Wrong PIN.")
			if (n === 1) return __("Wrong PIN. 1 attempt left.")
			return __("Wrong PIN. {0} attempts left.", { 0: String(n) })
		}
		case "cashier_locked": {
			const s = outcome.retryAfter
			if (s === null || s === undefined) return __("Too many wrong PINs. Try again later.")
			if (s <= 60) return __("Too many wrong PINs. Try again in 1 minute.")
			if (s <= 3600) {
				return __("Too many wrong PINs. Try again in {0} minutes.", {
					0: String(Math.ceil(s / 60)),
				})
			}
			return __("Too many wrong PINs. Try again in {0} hours.", {
				0: String(Math.ceil(s / 3600)),
			})
		}
		default:
			return ""
	}
}

export function nextPinDigits(current, key) {
	if (typeof key === "string" && /^[0-9]$/.test(key)) {
		return current.length < PIN_LENGTH ? current + key : current
	}
	if (key === "back") return current.slice(0, -1)
	if (key === "clear") return ""
	return current
}
