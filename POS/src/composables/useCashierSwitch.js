import { onBeforeUnmount, onMounted, ref } from "vue"
import router from "@/router"
import { session, sessionUser } from "@/data/session"
import { userResource } from "@/data/user"
import { ensureCSRFToken } from "@/utils/csrf"
import { db } from "@/utils/offline/db"
import { usePOSSyncStore } from "@/stores/posSync"
import { usePOSCartStore } from "@/stores/posCart"
import { usePOSUIStore } from "@/stores/posUI"
import { useToast } from "@/composables/useToast"
import { PIN_TIMEOUT_MS } from "@/utils/pinLogin"
import {
	ACTIVITY_EVENTS,
	IDLE_LIMIT_MS,
	IDLE_TICK_MS,
	QUEUE_READ_TIMEOUT_MS,
	confirmServerLogout,
	forgetLastActivity,
	isPinRegister,
	readLastActivity,
	switchBlock,
	switchMessage,
	withTimeout,
	writeLastActivity,
} from "@/utils/pinRegister"
import { endSession } from "@/utils/sessionEnd"

const WARNED_RESULTS = ["offline", "queue", "queue_unreadable", "logout_failed"]
const KEEP_SESSION_RESULTS = ["offline", "queue", "queue_unreadable"]

// Spec 060e: on a PIN register, leaving the sale goes back to the PIN screen only when
// there is a connection, the offline queue is empty and the server confirmed the logout.
export function useCashierSwitch({ storage, fetchImpl } = {}) {
	const sync = usePOSSyncStore()
	const cart = usePOSCartStore()
	const ui = usePOSUIStore()
	const { showWarning } = useToast()
	const switching = ref(false)
	const pinRegister = isPinRegister(storage)

	let lastActivity = 0
	let idleTimer = null

	function touch() {
		lastActivity = Date.now()
		writeLastActivity(lastActivity, storage)
	}

	function expired() {
		return Date.now() - lastActivity >= IDLE_LIMIT_MS
	}

	// A touch after the limit switches instead of restarting the clock (spec 060e round 2).
	// Spec 060f: while a switch is in flight or the clock ran out, the event stops here and
	// never reaches the sale.
	async function markActivity(event) {
		const stale = expired()
		if (switching.value || stale) event.stopPropagation()
		if (!stale) {
			touch()
			return
		}
		const result = await switchCashier("idle")
		if (KEEP_SESSION_RESULTS.includes(result)) touch()
	}

	// A stored time in the future counts as expired; an unreadable one keeps the clock in memory.
	function onVisibilityChange() {
		if (document.visibilityState !== "visible") return
		const stored = readLastActivity(storage)
		if (stored !== null) lastActivity = stored > Date.now() ? 0 : Math.max(lastActivity, stored)
		if (expired()) switchCashier("idle")
	}

	// Same table and filter the sync reads. A failed or late read returns null: the switch fails closed.
	async function pendingList() {
		try {
			const rows = await withTimeout(
				db.invoice_queue.filter((inv) => !inv.synced).toArray(),
				QUEUE_READ_TIMEOUT_MS,
			)
			return Array.isArray(rows) ? rows : null
		} catch {
			return null
		}
	}

	// Spec 060f: a CSRF request that never answers stops waiting after PIN_TIMEOUT_MS.
	async function refreshToken(options) {
		try {
			await withTimeout(ensureCSRFToken(options), PIN_TIMEOUT_MS)
		} catch {
			// ignored on purpose: without a token the server refuses and the switch fails closed
		}
	}

	async function signOut() {
		await refreshToken({ silent: true })
		let confirmed = await confirmServerLogout({ fetchImpl, csrfToken: window.csrf_token })
		if (confirmed === false) {
			// One retry with a fresh token: a stale token is refused with a non-2xx answer.
			await refreshToken({ forceRefresh: true, silent: true })
			confirmed = await confirmServerLogout({ fetchImpl, csrfToken: window.csrf_token })
		}
		if (!confirmed || sessionUser() !== null) return "logout_failed"
		forgetLastActivity(storage)
		cart.clearCart()
		endSession()
		ui.resetAllDialogs()
		userResource.reset()
		session.user = null
		await router.replace({ name: "Login" })
		return "switched"
	}

	async function switchCashier(reason) {
		if (!pinRegister) return "off"
		if (switching.value) return "busy"
		switching.value = true
		try {
			const blocked = switchBlock(sync.isOffline, await pendingList())
			const result = blocked ?? (await signOut())
			if (reason === "manual" && WARNED_RESULTS.includes(result)) {
				showWarning(switchMessage(result, __))
			}
			return result
		} finally {
			switching.value = false
		}
	}

	if (pinRegister) {
		onMounted(() => {
			const stored = readLastActivity(storage)
			if (stored === null) touch()
			else lastActivity = stored > Date.now() ? 0 : stored
			for (const type of ACTIVITY_EVENTS) {
				window.addEventListener(type, markActivity, { capture: true, passive: true })
			}
			document.addEventListener("visibilitychange", onVisibilityChange)
			idleTimer = setInterval(() => {
				if (expired()) switchCashier("idle")
			}, IDLE_TICK_MS)
			if (expired()) switchCashier("idle")
		})
		onBeforeUnmount(() => {
			for (const type of ACTIVITY_EVENTS) {
				window.removeEventListener(type, markActivity, { capture: true })
			}
			document.removeEventListener("visibilitychange", onVisibilityChange)
			if (idleTimer !== null) clearInterval(idleTimer)
			idleTimer = null
		})
	}

	return { pinRegister, switching, switchCashier }
}
