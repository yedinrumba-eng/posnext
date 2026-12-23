import { call, callGet } from "@/utils/apiWrapper"
import { NAME_MAX, lacksPrice, priceVerdict, resultAction, shouldAutoOpen } from "@/utils/quickItem"
import { defineStore } from "pinia"
import { ref } from "vue"

const METHODS = "korvexcio.retail.quick_item"
const LIMIT_MS = 8000
const SUGGEST_METHOD = "korvexcio.retail.quick_item_suggest.suggest_quick_item"
// The window is already open: a slower suggestion is not worth waiting for (spec 086i)
const SUGGEST_LIMIT_MS = 3000
const NO_INTERNET = "No internet: a new product cannot be added now."
const NO_INTERNET_PRICE = "No internet: this product has no price and was not added."

const off = () => ({ enabled: false, groups: [], max_price_cents: 0, uom: "" })

// Runs `request` with a time limit. Never rejects: what did not answer with a text status is "unreachable".
function limited(request, limitMs = LIMIT_MS) {
	return new Promise((resolve) => {
		const lost = () => resolve({ status: "unreachable" })
		const timer = setTimeout(lost, limitMs)
		const done = (answer) => {
			clearTimeout(timer)
			if (typeof answer?.status === "string") resolve(answer)
			else lost()
		}
		try {
			Promise.resolve(request()).then(done, () => done(null))
		} catch {
			done(null)
		}
	})
}

// Quick item of the site (spec 086b). Off unless the server says otherwise; nothing is kept offline.
export const useQuickItemStore = defineStore("quickItem", () => {
	const setup = ref(off())
	let profile = ""
	let loads = 0
	// The server said yes or no; while false, a reconnect asks again
	let answered = false

	async function load(posProfile) {
		loads += 1
		const mine = loads
		profile = posProfile || ""
		setup.value = off()
		answered = false
		if (!profile) return
		try {
			const result = await callGet(`${METHODS}.get_quick_item_setup`, { pos_profile: profile })
			if (mine !== loads) return
			answered = true
			if (result?.enabled !== true || !Array.isArray(result.groups)) return
			if (!Number.isInteger(result.max_price_cents) || result.max_price_cents <= 0) return
			setup.value = {
				enabled: true,
				groups: result.groups.filter((group) => typeof group === "string" && group),
				max_price_cents: result.max_price_cents,
				uom: typeof result.uom === "string" ? result.uom : "",
			}
			// without it there is no size box: an older server would drop the size (spec 086h)
			if (Number.isInteger(result.size_max) && result.size_max > 0) {
				setup.value.size_max = result.size_max
			}
			if (result.suggest === true) setup.value.suggest = true
		} catch (error) {
			// The register stays as it was. A 4xx (no such method, not allowed) is an answer;
			// no network, a timeout, 429 or a server that is down are not
			const status = error?.response?.status
			if (mine === loads) answered = status >= 400 && status < 500 && status !== 408 && status !== 429
		}
	}

	// The connection is back: asks again only if the last load got no answer
	async function retry() {
		if (profile && !answered) await load(profile)
	}

	const post = (method, params) =>
		limited(() => call(`${METHODS}.${method}`, { pos_profile: profile, ...params }))

	const lookup = (barcode) => post("lookup_quick_item", { barcode })
	const create = (barcode, itemName, itemGroup, cents, itemSize = "") =>
		post("create_quick_item", {
			barcode,
			item_name: itemName,
			item_group: itemGroup,
			price_cents: cents,
			...(itemSize ? { item_size: itemSize } : {}),
		})
	const price = (itemCode, cents) =>
		post("price_quick_item", { item_code: itemCode, price_cents: cents })
	const suggest = (barcode) =>
		limited(() => call(SUGGEST_METHOD, { pos_profile: profile, barcode }), SUGGEST_LIMIT_MS)

	return { setup, load, retry, lookup, create, price, suggest }
})

// What happens from the "Add product" button to the cart; POSSale only connects it.
export function createQuickItemFlow({ store, queue, isOffline, isBlocked, warn, refresh }) {
	const open = ref(false)
	const mode = ref("form")
	const code = ref("")
	const found = ref(null)
	const saving = ref(false)
	const errorKey = ref("")
	// Name and size proposed for the form, or null
	const suggestion = ref(null)
	// Codes that already had their one automatic opening
	const opened = new Set()
	// An answer of an older generation arrives after the window closed or the cart was emptied
	let generation = 0
	let busy = false

	const mayOpen = (target, openedCodes) =>
		shouldAutoOpen({
			enabled: store.setup.enabled,
			offline: isOffline(),
			pending: queue.pending,
			blocked: isBlocked(),
			windowOpen: open.value,
			code: target,
			opened: openedCodes,
		})

	function close() {
		generation += 1
		open.value = false
		saving.value = false
		errorKey.value = ""
	}

	// The cart was emptied: nothing of that customer opens by itself or enters the next cart
	function reset() {
		opened.clear()
		queue.missing.length = 0
		close()
	}

	function sellQuickItem(result, scanned) {
		const itemCode = result.item_code
		close()
		if (typeof itemCode !== "string" || !itemCode) {
			const { message } = resultAction("failed")
			warn(__(message))
			return
		}
		queue.forget(scanned)
		opened.add(itemCode)
		refresh(itemCode)
		queue.enqueue(itemCode, false)
	}

	// Asked once the form is open, never awaited and without `busy`: nobody waits for it
	async function askSuggestion(target) {
		const mine = generation
		const result = await store.suggest(target)
		if (mine !== generation || !open.value || code.value !== target) return
		if (result.status === "restricted") {
			// it never covers the text of a save that already failed
			if (!errorKey.value) errorKey.value = resultAction("group_not_allowed").message
			return
		}
		const { status, name, size } = result
		if (status !== "ok" || typeof name !== "string" || !name || name.length > NAME_MAX) return
		suggestion.value = { name, size: typeof size === "string" ? size : "" }
	}

	async function openQuickItem(target, automatic) {
		if (busy || open.value || !target) return
		if (isOffline()) {
			warn(__(NO_INTERNET))
			return
		}
		if (automatic) opened.add(target)
		const mine = generation
		busy = true
		const result = await store.lookup(target)
		busy = false
		if (mine !== generation) return
		let action = resultAction(result.status)
		// tapped, and Pay was pressed while the server answered: nothing goes over the charge
		if (!automatic && action.kind !== "stop" && isBlocked()) return
		if (action.kind === "sell") {
			// only a tap adds to the cart: by itself it could add the same scan twice
			if (!automatic) sellQuickItem(result, target)
			return
		}
		if (action.kind === "price" && !result.item_code) action = resultAction("failed")
		// a lookup has no fields to correct
		if (action.kind === "field") action = resultAction("failed")
		if (action.kind === "stop") {
			// on its own it says nothing: the red notice is already there
			if (!automatic) warn(__(action.message))
			return
		}
		if (automatic && !mayOpen(target, new Set())) return
		mode.value = action.kind
		code.value = target
		found.value =
			action.kind === "price"
				? { item_code: result.item_code, item_name: result.item_name, uom: result.uom }
				: null
		errorKey.value = ""
		suggestion.value = null
		open.value = true
		if (action.kind === "form" && store.setup.suggest) askSuggestion(target)
	}

	async function saveQuickItem({ name, size, group, cents }) {
		if (busy || !open.value) return
		if (isOffline()) {
			warn(__(NO_INTERNET))
			return
		}
		const mine = generation
		const scanned = code.value
		busy = true
		saving.value = true
		errorKey.value = ""
		const result =
			mode.value === "price"
				? await store.price(found.value.item_code, cents)
				: await store.create(scanned, name, group, cents, size)
		busy = false
		if (mine !== generation) return
		saving.value = false
		const action = resultAction(result.status)
		if (action.kind === "sell") {
			sellQuickItem(result, scanned)
		} else if (action.kind === "field" || result.status === "unreachable") {
			errorKey.value = action.message
		} else {
			close()
			// without a message the button of the red notice stays and asks again
			if (action.message) warn(__(action.message))
		}
	}

	// The scan queue asks before adding a product it found (spec 086g). Never rejects.
	async function checkPrice(item, scanned) {
		if (!store.setup.enabled || !lacksPrice(item)) return priceVerdict("ready")
		if (isOffline()) return { kind: "stop", message: NO_INTERNET_PRICE }
		const result = await store.lookup(scanned)
		// `asked`: the queue does not trust this answer if it waited behind a window
		const verdict = priceVerdict(result.status)
		if (verdict.kind !== "price") return { ...verdict, asked: true }
		if (!result.item_code) return { ...priceVerdict("pending_price"), asked: true }
		const { item_code, item_name, uom } = result
		return { ...verdict, found: { item_code, item_name, uom }, asked: true }
	}

	// Its turn came and it cannot be added: ask for the price, or say why not
	function onUnpriced(verdict, scanned) {
		if (verdict.kind !== "price") {
			warn(__(verdict.message))
			return
		}
		// a tapped lookup still on its way no longer counts
		generation += 1
		mode.value = "price"
		code.value = scanned
		found.value = verdict.found
		saving.value = false
		errorKey.value = ""
		open.value = true
	}

	// The window by itself, for the last code that was not found
	function autoOpen() {
		const last = queue.missing[queue.missing.length - 1]
		if (mayOpen(last, opened)) openQuickItem(last, true)
	}

	return {
		open,
		mode,
		code,
		found,
		saving,
		errorKey,
		suggestion,
		openQuickItem,
		saveQuickItem,
		autoOpen,
		checkPrice,
		onUnpriced,
		close,
		reset,
	}
}
