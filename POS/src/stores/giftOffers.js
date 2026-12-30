import { callGet } from "@/utils/apiWrapper"
import { normalizeGiftOffers } from "@/utils/giftOffers"
import { defineStore } from "pinia"
import { ref } from "vue"

const METHOD_NAME = "korvexcio.retail.gift_offers.get_gift_offers"
const COPY_PREFIX = "korvexcio_gift_offers:"
const REFRESH_MS = 600000
// A request older than this is taken as lost: it no longer holds back the next one
const ASK_LIMIT_MS = 60000

const noGifts = () => ({ offers: [], timeZone: null, offsetMs: 0 })

function readCopy(profile) {
	try {
		const copy = JSON.parse(localStorage.getItem(COPY_PREFIX + profile))
		// the copy keeps the difference of clocks, not the hour of the server
		const clean = normalizeGiftOffers({ ...copy, server_now: new Date(0).toISOString() })
		if (!clean || !Number.isFinite(copy.offset_ms)) return null
		return { offers: clean.offers, timeZone: clean.time_zone, offsetMs: copy.offset_ms }
	} catch (error) {
		// no storage or a broken copy
		return null
	}
}

function writeCopy(profile, { offers, timeZone, offsetMs }) {
	try {
		localStorage.setItem(
			COPY_PREFIX + profile,
			JSON.stringify({ offers, time_zone: timeZone, offset_ms: offsetMs }),
		)
	} catch (error) {
		// no storage: the copy is optional
	}
}

// Gift offers of the register (spec 094b). Best effort: no call may throw into the POS.
export const useGiftOffersStore = defineStore("giftOffers", () => {
	// Always replaced whole
	const gifts = ref(noGifts())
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
			const next = normalizeGiftOffers(result)
			if (!next) return
			gifts.value = {
				offers: next.offers,
				timeZone: next.time_zone,
				// what the clock of the device is wrong by
				offsetMs: Date.parse(next.server_now) - Date.now(),
			}
			writeCopy(profile, gifts.value)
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
		gifts.value = (profile && readCopy(profile)) || noGifts()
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

	return { gifts, load, poll }
})
