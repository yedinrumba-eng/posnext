// Spec 073l: tells a dead server session apart from a bad network. Only a real JSON answer from
// Frappe that says "no session" counts as expired; network errors, timeouts, 5xx and HTML never do,
// because the POS keeps selling offline.
export const SESSION_PROBE_URL = "/api/method/frappe.auth.get_logged_user"
export const PROBE_TIMEOUT_MS = 10000
export const PROBE_MIN_GAP_MS = 60000

const EXPIRED_EXC_TYPES = ["SessionExpired", "PermissionError", "AuthenticationError"]

// -> "alive" | "expired" | "unknown". Never throws.
export async function probeSession({
	fetchImpl = globalThis.fetch,
	timeoutMs = PROBE_TIMEOUT_MS,
	hostname = location.hostname,
} = {}) {
	let timer = null
	try {
		const controller = new AbortController()
		timer = setTimeout(() => controller.abort(), timeoutMs)
		const response = await fetchImpl(SESSION_PROBE_URL, {
			method: "GET",
			credentials: "include",
			cache: "no-store",
			headers: {
				Accept: "application/json",
				"X-Frappe-Site-Name": hostname,
			},
			signal: controller.signal,
		})

		const contentType = response.headers.get("content-type") || ""
		if (!contentType.includes("application/json")) {
			return "unknown"
		}
		let body = null
		try {
			body = await response.json()
		} catch {
			return "unknown"
		}

		if (response.status === 200 && typeof body?.message === "string") {
			if (body.message === "Guest") return "expired"
			return body.message ? "alive" : "unknown"
		}
		if (
			(response.status === 401 || response.status === 403) &&
			(body?.session_expired === 1 || EXPIRED_EXC_TYPES.includes(body?.exc_type))
		) {
			return "expired"
		}
		return "unknown"
	} catch {
		return "unknown"
	} finally {
		if (timer !== null) clearTimeout(timer)
	}
}

// suspect(reason) -> Promise<"skipped" | "alive" | "expired" | "unknown">. Never rejects.
export function createSessionGuard({
	probe,
	isLoggedIn,
	onExpired,
	now = Date.now,
	minGapMs = PROBE_MIN_GAP_MS,
}) {
	let inFlight = null
	let lastFinishedAt = null

	async function run() {
		let verdict = "unknown"
		try {
			verdict = await probe()
		} catch {
			verdict = "unknown"
		}
		lastFinishedAt = now()
		if (verdict === "expired" && isLoggedIn() === true) {
			try {
				await onExpired()
			} catch {
				// ignored on purpose: a failed redirect must not break the caller
			}
		}
		return verdict
	}

	function suspect(_reason) {
		if (isLoggedIn() !== true) {
			return Promise.resolve("skipped")
		}
		if (inFlight) {
			return inFlight
		}
		if (lastFinishedAt !== null && now() - lastFinishedAt < minGapMs) {
			return Promise.resolve("skipped")
		}
		inFlight = run().finally(() => {
			inFlight = null
		})
		return inFlight
	}

	return { suspect }
}
