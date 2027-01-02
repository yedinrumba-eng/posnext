import { call, callGet } from "@/utils/apiWrapper"
import { CONFLICT_REASON } from "@/utils/kitchenOrder"
import { generateUUID } from "@/utils/offline/uuid"
import { PHONE_METHOD } from "@/utils/phoneOrders"
import { onSessionEnd } from "@/utils/sessionEnd"
import { defineStore } from "pinia"
import { computed, ref } from "vue"

// The orders with a sale waiting in the offline queue: only the uuid is read
const queuedOrders = (pending) =>
	(pending ?? []).map((entry) => entry?.data?.korvex_phone_order).filter(Boolean)

// The age asked for when the server does not say one
const ID_CHECK_AGE = 21
const groupNames = (value) =>
	Array.isArray(value) && value.every((name) => typeof name === "string") ? value : []
const idAge = (value) =>
	Number.isInteger(value) && value >= 18 && value <= 99 ? value : ID_CHECK_AGE

// A send without an answer is given up after this long; the same uuid avoids a second slip
export const SEND_TIMEOUT_MS = 20000

// frappe-ui puts the HTTP status in `status` for a POST and in `response.status` for a GET
const statusOf = (error) => error?.status ?? error?.response?.status

// Rejects when the promise takes longer than a send may take
function withLimit(promise) {
	let timer
	const limit = new Promise((_, reject) => {
		timer = setTimeout(() => reject(new Error("timeout")), SEND_TIMEOUT_MS)
	})
	return Promise.race([promise, limit]).finally(() => clearTimeout(timer))
}

// Phone orders state (spec 099c). No call may throw into the POS. Memory only: an order may carry a
// customer name, so nothing here is stored or logged (D-099c.4).
export const usePhoneOrdersStore = defineStore("phoneOrders", () => {
	const enabled = ref(false)
	const maxAgeHours = ref(0)
	const deliveryMinCents = ref(0)
	// the item groups whose bag slip asks for an id, and the age it names
	const idCheckGroups = ref([])
	const idCheckAge = ref(ID_CHECK_AGE)
	// what the server listed, and the ones already charged in a queued sale (spec 099c3)
	const listed = ref([])
	const queued = ref([])
	const orders = computed({
		get: () =>
			queued.value.length === 0
				? listed.value
				: listed.value.filter((order) => !queued.value.includes(order.request_id)),
		set: (value) => {
			listed.value = value
		},
	})
	const kitchen = ref([])
	// A send without an answer keeps its uuid and body: the server never doubles it (D-099c.2)
	const pendingSend = ref(null)
	const sending = ref(false)
	// ids of the orders and tickets with a call in flight
	const busy = ref([])
	// the profile of the last read: the actions on a listed row use it
	let profile = ""

	// The tickets that did not reach the kitchen, as rows of the red band. Never with the name
	const kitchenRows = computed(() =>
		kitchen.value.map((row) => ({
			key: row.request_id,
			kind: "phone",
			ticket: row.request_id,
			label: row.order_short_code
				? `#${row.order_short_code}`
				: String(row.opened_at ?? "").slice(11, 16),
			reason: row.reason,
			canRetry:
				row.status === "Pendiente" ||
				(row.status === "Fallido" && row.reason !== CONFLICT_REASON),
			canMarkTold: true,
		})),
	)

	// Read turns: an answer older than the last one shown is dropped
	let asked = 0
	let shown = 0
	let queueTurn = 0
	// one for each session of the register: what answers after its end is ignored
	let epoch = 0

	// The orders the server listed, or null when the list could not be read
	async function readList(posProfile) {
		const turn = ++asked
		try {
			const result = await callGet(`${PHONE_METHOD}get_phone_orders`, {
				pos_profile: posProfile,
			})
			if (typeof result?.enabled !== "boolean" || !Array.isArray(result.orders)) return null
			if (turn < shown) return result.orders
			shown = turn
			enabled.value = result.enabled
			maxAgeHours.value = result.max_age_hours ?? 0
			deliveryMinCents.value = result.delivery_min_cents ?? 0
			idCheckGroups.value = groupNames(result.id_check_groups)
			idCheckAge.value = idAge(result.id_check_age)
			listed.value = result.orders
			kitchen.value = Array.isArray(result.kitchen) ? result.kitchen : []
			return result.orders
		} catch (error) {
			const status = statusOf(error)
			// anything else keeps what is already here
			if (turn < shown || (status !== 403 && status !== 404)) return null
			shown = turn
			enabled.value = false
			idCheckGroups.value = []
			idCheckAge.value = ID_CHECK_AGE
			listed.value = []
			kitchen.value = []
			return null
		}
	}

	async function refreshNow(posProfile, isOffline) {
		if (!posProfile) return
		// another cashier's profile: nothing of the one before stays, not even a late answer
		if (profile && profile !== posProfile) {
			listed.value = []
			kitchen.value = []
			shown = ++asked
			profile = posProfile
		}
		if (isOffline) return
		profile = posProfile
		await readList(posProfile)
	}

	const poll = (posProfile, isOffline) => refreshNow(posProfile, isOffline)

	// The offline queue changed. A queued order is hidden at once. One that left the queue waits for
	// one read, so a synced sale never shows it again; without internet it comes back as it is
	async function followQueue(pending, posProfile, isOffline) {
		const ids = queuedOrders(pending)
		const turn = ++queueTurn
		queued.value = [...new Set([...queued.value, ...ids])]
		if (queued.value.some((id) => !ids.includes(id))) {
			await withLimit(refreshNow(posProfile, isOffline)).catch(() => {})
		}
		if (turn === queueTurn) queued.value = ids
	}

	// An order as listed, also when a queued sale hides it
	const find = (id) => listed.value.find((order) => order.request_id === id) ?? null

	function keepOrder(order) {
		// a retry may answer with an order that was charged or voided in between
		if (order.status && order.status !== "Open") {
			dropOrder(order.request_id, order.status === "Voided")
			return
		}
		const at = listed.value.findIndex((entry) => entry.request_id === order.request_id)
		listed.value =
			at < 0 ? [...listed.value, order] : listed.value.map((entry, i) => (i === at ? order : entry))
		// a list asked before this answer does not have it
		shown = ++asked
	}

	function notConfirmed() {
		pendingSend.value.unsure = true
		return { status: "unsure" }
	}

	// A 4xx on a retry does not say the first try did not arrive: the list does
	async function settleByList(payload, inTime, mine) {
		const list = await inTime(readList(payload.pos_profile)).catch(() => null)
		if (mine !== epoch) return { status: "busy" }
		if (!list) return notConfirmed()
		const order = list.find((entry) =>
			entry.tickets?.some((ticket) => ticket.request_id === payload.request_id),
		)
		pendingSend.value = null
		if (!order) return { status: "refused" }
		keepOrder(order)
		return { status: "ok", order }
	}

	// `pendingSend` is set before the first await: the caller can read the body that is travelling
	async function send(build) {
		if (sending.value) return { status: "busy" }
		sending.value = true
		const mine = epoch
		// one limit for the whole attempt; what answers after it is ignored
		let timer
		const limit = new Promise((_, reject) => {
			timer = setTimeout(() => reject(new Error("timeout")), SEND_TIMEOUT_MS)
		})
		const inTime = (promise) => Promise.race([promise, limit])
		try {
			if (!pendingSend.value) {
				pendingSend.value = {
					payload: { ...build(), request_id: generateUUID() },
					unsure: false,
				}
			}
			const { payload, unsure: retry } = pendingSend.value
			let result
			try {
				result = await inTime(call(`${PHONE_METHOD}send_phone_order`, payload))
			} catch (error) {
				if (mine !== epoch) return { status: "busy" }
				const status = statusOf(error)
				if (status >= 400 && status < 500 && status !== 408 && status !== 429) {
					if (retry) return await settleByList(payload, inTime, mine)
					pendingSend.value = null
					return { status: "refused" }
				}
				return notConfirmed()
			}
			if (mine !== epoch) return { status: "busy" }
			if (result?.status === "ok" && result.order) {
				pendingSend.value = null
				keepOrder(result.order)
				return { status: "ok", order: result.order }
			}
			if (typeof result?.status !== "string" || result.status === "ok") return notConfirmed()
			pendingSend.value = null
			return result
		} finally {
			clearTimeout(timer)
			if (mine === epoch) sending.value = false
		}
	}

	// A closed order leaves the list even if the next read fails. A voided one takes its tickets too;
	// a charged one keeps them in the band
	function dropOrder(id, voided) {
		listed.value = listed.value.filter((order) => order.request_id !== id)
		if (voided) kitchen.value = kitchen.value.filter((row) => row.phone_order !== id)
		shown = ++asked
	}

	// One call at a time for each order or ticket. Never throws; reads the list when it ends
	async function act(id, method, params, closesOrder = false) {
		if (busy.value.includes(id)) return { status: "busy" }
		busy.value = [...busy.value, id]
		const mine = epoch
		try {
			let status = "failed"
			try {
				const result = await withLimit(
					call(`${PHONE_METHOD}${method}`, { pos_profile: profile, ...params }),
				)
				if (typeof result?.status === "string") status = result.status
			} catch (error) {
				// without an answer the list says what happened
			}
			if (mine !== epoch) return { status: "busy" }
			if (closesOrder && (status === "ok" || status === "not_open")) {
				dropOrder(id, status === "ok")
			}
			const list = await withLimit(readList(profile)).catch(() => null)
			// the answer was lost but the order is not open any more: it must not read as a failure
			const gone =
				closesOrder &&
				status === "failed" &&
				list !== null &&
				!list.some((order) => order.request_id === id)
			return gone ? { status, gone } : { status }
		} finally {
			busy.value = busy.value.filter((entry) => entry !== id)
		}
	}

	// "It left" (spec 099d): the server keeps who and when; a repeat does not change them
	async function markLeft(id) {
		if (busy.value.includes(id)) return { status: "busy" }
		busy.value = [...busy.value, id]
		const mine = epoch
		try {
			const result = await withLimit(
				call(`${PHONE_METHOD}mark_phone_order_left`, { pos_profile: profile, order: id }),
			)
			if (mine !== epoch) return { status: "busy" }
			if (result?.status === "ok" && result.order) {
				keepOrder(result.order)
				return { status: "ok", order: result.order }
			}
			if (result?.status === "not_open" || result?.status === "not_delivery") {
				await withLimit(readList(profile)).catch(() => null)
				return { status: result.status }
			}
		} catch (error) {
			// no answer: the register prints the slip anyway (D-099d.2)
		} finally {
			busy.value = busy.value.filter((entry) => entry !== id)
		}
		return { status: "failed" }
	}

	const retry = (ticket) => act(ticket, "retry_phone_ticket", { ticket })
	const markTold = (ticket) => act(ticket, "told_phone_ticket", { ticket })
	const voidOrder = (order, reason, foodMade) =>
		act(order, "void_phone_order", { order, reason, food_made: foodMade }, true)

	// The cashier left: nothing of this session stays on the register, not even a late answer
	function reset() {
		epoch++
		queueTurn++
		shown = ++asked
		profile = ""
		enabled.value = false
		maxAgeHours.value = 0
		deliveryMinCents.value = 0
		idCheckGroups.value = []
		idCheckAge.value = ID_CHECK_AGE
		listed.value = []
		queued.value = []
		kitchen.value = []
		pendingSend.value = null
		sending.value = false
		busy.value = []
	}
	onSessionEnd("phoneOrders", reset)

	return {
		reset,
		busy,
		kitchenRows,
		retry,
		markTold,
		voidOrder,
		markLeft,
		enabled,
		maxAgeHours,
		deliveryMinCents,
		idCheckGroups,
		idCheckAge,
		orders,
		kitchen,
		pendingSend,
		sending,
		poll,
		refreshNow,
		followQueue,
		find,
		send,
	}
})
