import { callGet } from "@/utils/apiWrapper"
import { normalizeOffers } from "@/utils/quantityOffers"
import { defineStore } from "pinia"
import { ref } from "vue"

const METHOD_NAME = "korvexcio.retail.quantity_offers.get_quantity_offers"
const COPY_PREFIX = "korvexcio_quantity_offers:"
const REFRESH_MS = 600000
// A request older than this is taken as lost: it no longer holds back the next one
const ASK_LIMIT_MS = 60000

function readCopy(profile) {
	try {
		return normalizeOffers(JSON.parse(localStorage.getItem(COPY_PREFIX + profile)))
	} catch (error) {
		// no storage or a broken copy
		return null
	}
}

function writeCopy(profile, offers) {
	try {
		localStorage.setItem(COPY_PREFIX + profile, JSON.stringify({ offers }))
	} catch (error) {
		// no storage: the copy is optional
	}
}

// Quantity offers of the register (spec 092b). Best effort: no call may throw into the POS.
export const useQuantityOffersStore = defineStore("quantityOffers", () => {
	const offers = ref([])
	let profile = ""
	let loads = 0
	// Time of the last answer of the server; null while there is none
	let answeredAt = null
	// The last request on its way, {id, load, at}; one of an older load does not block
	let pending = null
	// Requests are numbered: an answer older than the last one taken is dropped
	let asks = 0
	let answeredId = 0

	// A failure or a strange answer keeps what there was
	async function ask() {
		const mine = loads
		asks += 1
		const id = asks
		pending = { id, load: mine, at: Date.now() }
		try {
			const result = await callGet(METHOD_NAME, { pos_profile: profile })
			if (mine !== loads || id < answeredId) return
			answeredId = id
			answeredAt = Date.now()
			const next = normalizeOffers(result)
			if (!next) return
			offers.value = next
			writeCopy(profile, next)
		} catch (error) {
			// a 4xx (no such method, not allowed) is an answer; no network or a server down are not
			const status = error?.response?.status
			if (mine === loads && status >= 400 && status < 500 && status !== 408 && status !== 429) {
				answeredAt = Date.now()
			}
		} finally {
			if (pending?.id === id) pending = null
		}
	}

	async function load(posProfile, isOffline) {
		loads += 1
		profile = posProfile || ""
		answeredAt = null
		offers.value = (profile && readCopy(profile)) || []
		if (!profile || isOffline) return
		await ask()
	}

	// One polling step: asks again every 10 minutes, or while no answer has come
	async function poll(isOffline) {
		if (!profile || isOffline) return
		if (pending?.load === loads && Date.now() - pending.at <= ASK_LIMIT_MS) return
		if (answeredAt !== null && Date.now() - answeredAt < REFRESH_MS) return
		await ask()
	}

	return { offers, load, poll }
})
