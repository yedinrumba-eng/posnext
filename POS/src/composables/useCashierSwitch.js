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
import {
	ACTIVITY_EVENTS,
	IDLE_LIMIT_MS,
	IDLE_TICK_MS,
	confirmServerLogout,
	forgetLastActivity,
	isPinRegister,
	readLastActivity,
	switchBlock,
	switchMessage,
	writeLastActivity,
} from "@/utils/pinRegister"

const WARNED_RESULTS = ["offline", "queue", "logout_failed"]
const KEEP_SESSION_RESULTS = ["offline", "queue"]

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
	async function markActivity() {
		if (!expired()) {
			touch()
			return
		}
		const result = await switchCashier("idle")
		if (KEEP_SESSION_RESULTS.includes(result)) touch()
	}

	function onVisibilityChange() {
		if (document.visibilityState !== "visible") return
		lastActivity = Math.max(lastActivity, readLastActivity(storage) ?? 0)
		if (expired()) switchCashier("idle")
	}

	// Same table and filter the sync reads. A failed read returns null: the switch fails closed.
	async function pendingList() {
		try {
			const rows = await db.invoice_queue.filter((inv) => !inv.synced).toArray()
			return Array.isArray(rows) ? rows : null
		} catch {
			return null
		}
	}

	async function signOut() {
		try {
			await ensureCSRFToken({ silent: true })
		} catch {
			// ignored on purpose: without a token the server refuses and the switch fails closed
		}
		const confirmed = await confirmServerLogout({ fetchImpl, csrfToken: window.csrf_token })
		if (!confirmed || sessionUser() !== null) return "logout_failed"
		forgetLastActivity(storage)
		cart.clearCart()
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
			if (stored !== null && stored <= Date.now()) lastActivity = stored
			else touch()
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
