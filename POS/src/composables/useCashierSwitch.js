import { onBeforeUnmount, onMounted, ref } from "vue"
import router from "@/router"
import { session, sessionUser } from "@/data/session"
import { userResource } from "@/data/user"
import { ensureCSRFToken } from "@/utils/csrf"
import { usePOSSyncStore } from "@/stores/posSync"
import { usePOSCartStore } from "@/stores/posCart"
import { usePOSUIStore } from "@/stores/posUI"
import { useToast } from "@/composables/useToast"
import {
	ACTIVITY_EVENTS,
	IDLE_LIMIT_MS,
	IDLE_TICK_MS,
	confirmServerLogout,
	isPinRegister,
	switchBlock,
	switchMessage,
} from "@/utils/pinRegister"

const WARNED_RESULTS = ["offline", "queue", "logout_failed"]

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

	function markActivity() {
		lastActivity = Date.now()
	}

	async function pendingList() {
		try {
			await sync.loadPendingInvoices()
			return sync.pendingInvoicesList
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
			lastActivity = Date.now()
			for (const type of ACTIVITY_EVENTS) {
				window.addEventListener(type, markActivity, { capture: true, passive: true })
			}
			idleTimer = setInterval(() => {
				if (Date.now() - lastActivity >= IDLE_LIMIT_MS) switchCashier("idle")
			}, IDLE_TICK_MS)
		})
		onBeforeUnmount(() => {
			for (const type of ACTIVITY_EVENTS) {
				window.removeEventListener(type, markActivity, { capture: true })
			}
			if (idleTimer !== null) clearInterval(idleTimer)
			idleTimer = null
		})
	}

	return { pinRegister, switching, switchCashier }
}
