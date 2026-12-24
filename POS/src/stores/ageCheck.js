import { callGet } from "@/utils/apiWrapper"
import { lineKey } from "@/utils/itemOptions"
import { defineStore } from "pinia"
import { ref } from "vue"

const METHOD_NAME = "korvexcio.retail.age_check.get_age_check_setup"
const COPY_PREFIX = "korvexcio_age_check:"
const REFRESH_MS = 600000

const off = () => ({ enabled: false, minimum_age: 0, groups: [], item_codes: [] })

const isTextList = (value) => Array.isArray(value) && value.every((entry) => typeof entry === "string")

// The setup of a server answer or of a stored copy, or null when it is neither
function parseSetup(value) {
	if (value?.enabled === false) return off()
	if (value?.enabled !== true) return null
	const age = value.minimum_age
	if (!Number.isInteger(age) || age < 1 || age > 99) return null
	if (!isTextList(value.groups) || !isTextList(value.item_codes)) return null
	return { enabled: true, minimum_age: age, groups: [...value.groups], item_codes: [...value.item_codes] }
}

function readCopy(profile) {
	try {
		return parseSetup(JSON.parse(localStorage.getItem(COPY_PREFIX + profile)))
	} catch (error) {
		// no storage or a broken copy
		return null
	}
}

function writeCopy(profile, setup) {
	try {
		if (setup.enabled) localStorage.setItem(COPY_PREFIX + profile, JSON.stringify(setup))
		else localStorage.removeItem(COPY_PREFIX + profile)
	} catch (error) {
		// no storage: the copy is optional
	}
}

// Age restricted products of the site (spec 090b). Best effort: no call may throw into the POS.
export const useAgeCheckStore = defineStore("ageCheck", () => {
	const setup = ref(off())
	let profile = ""
	let loads = 0
	// Time of the last answer of the server; null while there is none
	let answeredAt = null

	// A failure or a strange answer keeps what there was
	async function ask() {
		const mine = loads
		try {
			const result = await callGet(METHOD_NAME, { pos_profile: profile })
			if (mine !== loads) return
			answeredAt = Date.now()
			const next = parseSetup(result)
			if (!next) return
			setup.value = next
			writeCopy(profile, next)
		} catch (error) {
			// a 4xx (no such method, not allowed) is an answer; no network or a server down are not
			const status = error?.response?.status
			if (mine === loads && status >= 400 && status < 500 && status !== 408 && status !== 429) {
				answeredAt = Date.now()
			}
		}
	}

	async function load(posProfile, isOffline) {
		loads += 1
		profile = posProfile || ""
		answeredAt = null
		setup.value = (profile && readCopy(profile)) || off()
		if (!profile || isOffline) return
		await ask()
	}

	// One polling step: asks again every 10 minutes, or while no answer has come
	async function poll(isOffline) {
		if (!profile || isOffline) return
		if (answeredAt !== null && Date.now() - answeredAt < REFRESH_MS) return
		await ask()
	}

	function isRestricted(line) {
		const { enabled, groups, item_codes: itemCodes } = setup.value
		return enabled && (itemCodes.includes(line?.item_code) || groups.includes(line?.item_group))
	}

	return { setup, load, poll, isRestricted }
})

// What happens between "Charge" and the payment window; POSSale only connects it.
export function createAgeCheckFlow({ store, cart, currentUser, now, openPayment, closePayment }) {
	const open = ref(false)

	const restrictedLines = () => cart.invoiceItems.filter((line) => store.isRestricted(line))

	// One confirmation covers the whole sale, for the user who gave it
	const mustAsk = () =>
		cart.targetDoctype === "Sales Invoice" &&
		restrictedLines().length > 0 &&
		(!cart.ageClaim || cart.ageClaim.user !== currentUser())

	function close() {
		open.value = false
	}

	function requestPayment() {
		if (mustAsk()) open.value = true
		else openPayment()
	}

	// The setup arrived with the payment already open: ask before the sale is saved
	function stopCompletion() {
		if (!mustAsk()) return false
		closePayment()
		open.value = true
		return true
	}

	function confirm() {
		if (!open.value) return
		cart.setAgeClaim({ user: currentUser(), at: new Date(now()).toISOString() })
		close()
		openPayment()
	}

	function remove() {
		if (!open.value) return
		// an app order is never touched: the customer asked for it, the owner sorts it out
		if (cart.appOrder) {
			close()
			return
		}
		// filter gives a copy: the cart changes while it is walked
		for (const line of restrictedLines()) {
			cart.removeItem(line.item_code, line.uom, lineKey(line))
		}
		close()
		if (cart.invoiceItems.length > 0) openPayment()
	}

	return { open, requestPayment, stopCompletion, confirm, remove, close }
}
