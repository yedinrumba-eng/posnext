import { ref } from "vue"
import { CHARGE_TIMEOUT_MS } from "./appOrderCharge"
import { cartBlocks } from "./dishExtras"

// Loads one phone order into the empty cart, one at a time (spec 099c3).
// No toasts and no translations: it returns the outcome and the page says it.

const TIMED_OUT = Symbol("timed_out")
// one day less than the server takes, for the clock of the register
const MAX_CALL_AGE_MS = 29 * 86400000

const isText = (value) => typeof value === "string" && value !== ""

// The lines of the tickets as dishes with their extras. Equal blocks are added up before they
// touch the cart: one by one the cart would join the dishes and charge the extra twice
export function phonePlan(order) {
	const plan = new Map()
	for (const ticket of order?.tickets ?? []) {
		for (const { item, extras } of cartBlocks(ticket.items)) {
			const codes = extras.map((line) => line.item_code)
			const choices = isText(item.korvex_choices) ? item.korvex_choices : ""
			const note = isText(item.korvex_line_note) ? item.korvex_line_note : ""
			const key = JSON.stringify([item.item_code, item.uom, choices, note, [...codes].sort()])
			const same = plan.get(key)
			if (same) {
				same.qty += item.qty
				continue
			}

			const fields = {}
			if (choices) {
				fields.korvex_choices = choices
				if (isText(item.korvex_choices_text)) {
					fields.korvex_choices_text = item.korvex_choices_text
				}
			}
			if (note) fields.korvex_line_note = note
			// the signature of the cart line, and what keeps the note on the sale
			if (note || codes.length > 0) {
				fields.korvex_addons = JSON.stringify({ x: codes, d: [], n: note })
			}
			plan.set(key, { code: item.item_code, qty: item.qty, fields, extras: codes })
		}
	}
	return [...plan.values()]
}

// The hour of the call in milliseconds, or null when it cannot be used for the gift (D-099c3.6)
export function callTime(order, nowMs) {
	const at = Date.parse(isText(order?.opened_at_utc) ? order.opened_at_utc : "")
	if (!Number.isFinite(at) || at > nowMs || nowMs - at > MAX_CALL_AGE_MS) return null
	return at
}

// The item of one code of the order, null when it cannot be sold; throws when that cannot be known
export async function resolvePhoneItem(code, { offline, search, read }) {
	let item
	if (offline) {
		// read by its key: the search of the cache answers by barcode first. null is a failed read
		item = await read(code)
		if (item === null) throw new Error("the item cache could not be read")
		if (!item || item.disabled) return null
	} else {
		try {
			item = await search(code)
		} catch (error) {
			// a refusal of the application is its last word on this code (not found, switched off).
			// A 502 or a cut network is not: that load fails and can be tried again
			if (error?.exc_type === "ValidationError") return null
			throw error
		}
		if (!item) throw new Error("empty answer")
	}
	// the server looks at barcodes first: another item is not this one
	if (item.item_code !== code) return null
	if (item.has_variants || item.has_serial_no || item.has_batch_no) return null
	return item
}

export function createPhoneOrderCharger(deps, options = {}) {
	const busy = ref(false)
	const timeoutMs =
		typeof options.timeoutMs === "number" && options.timeoutMs > 0
			? options.timeoutMs
			: CHARGE_TIMEOUT_MS

	async function charge(order) {
		if (busy.value) return "busy"
		if (!deps.isCartEmpty()) return "cart_not_empty"
		busy.value = true
		// One deadline for the whole call: every await races against this timer.
		let timer = null
		const deadline = new Promise((done) => {
			timer = setTimeout(() => done(TIMED_OUT), timeoutMs)
		})
		const within = (promise) => Promise.race([promise, deadline])
		try {
			deps.setMissing([])

			let current = null
			try {
				current = await within(deps.loadOrder(order))
			} catch (error) {
				current = null
			}
			if (current === TIMED_OUT) return "timeout"
			if (!current) return "not_open"

			const plan = phonePlan(current)
			const found = new Map()
			for (const code of new Set(plan.flatMap((entry) => [entry.code, ...entry.extras]))) {
				let item
				try {
					item = await within(deps.resolveItem(code))
				} catch (error) {
					// it could not be known: like no answer, nothing is loaded
					return "timeout"
				}
				if (item === TIMED_OUT) return "timeout"
				found.set(code, item)
			}
			if (!deps.isCartEmpty()) return "cart_not_empty"

			const names = new Map(
				(current.tickets ?? [])
					.flatMap((ticket) => ticket.items ?? [])
					.map((line) => [line.item_code, line.item_name || line.item_code]),
			)
			const missing = new Set()
			let added = 0
			for (const { code, qty, fields, extras } of plan) {
				const item = found.get(code)
				const extraItems = item ? extras.map((extra) => found.get(extra)).filter(Boolean) : []
				// what is not loaded is named: the extras of a missing dish do not enter either
				const lost = item ? extras.filter((extra) => !found.get(extra)) : [code, ...extras]
				for (const gone of lost) missing.add(names.get(gone))
				if (!item) continue
				try {
					deps.addBlock({ ...item, ...fields }, extraItems, qty)
					added++
				} catch (error) {
					for (const gone of [code, ...extras]) missing.add(names.get(gone))
				}
			}

			if (added === 0) {
				deps.setMissing([...missing])
				return "nothing_resolved"
			}
			deps.setPhoneOrder(current)
			deps.setMissing([...missing])
			return "loaded"
		} finally {
			clearTimeout(timer)
			busy.value = false
		}
	}

	return { busy, charge }
}
