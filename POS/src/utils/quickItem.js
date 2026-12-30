// Spec 086b: rules of the quick item window. A scanner types like a keyboard, so nothing it
// types may end up as a name or as a price.
export const SCAN_GAP_MS = 100
export const SCAN_MIN = 4
export const NAME_MAX = 80
// Most cents that can be typed; not the highest price allowed, which comes from the server
export const PRICE_TYPE_MAX = 9999999

// Watches the keys of the name field. `text` is what the field had before this key; when the
// answer carries a `text`, the field goes back to it.
export function createNameGuard() {
	// Run of digits that are close together: { count, before, last }
	let run = null

	function key(event, text) {
		if (event.key === "Enter") {
			run = null
			return { prevent: true, text: null }
		}
		if (!/^[0-9]$/.test(event.key)) {
			run = null
			return { prevent: false, text: null }
		}
		if (run && event.timeStamp - run.last <= SCAN_GAP_MS) run.count += 1
		else run = { count: 1, before: text, last: 0 }
		run.last = event.timeStamp
		if (run.count < SCAN_MIN) return { prevent: false, text: null }
		return { prevent: true, text: run.count === SCAN_MIN ? run.before : null }
	}

	return { key }
}

export function nameProblem(text) {
	const clean = String(text ?? "")
		.replace(/\s+/g, " ")
		.trim()
	if (clean.length < 3 || (clean.match(/\p{L}/gu) || []).length < 2) return "short"
	if (/\d{6,}/.test(clean)) return "digits"
	if (/[<>]/.test(clean)) return "chars"
	return null
}

// The price is typed in cents: 1, 2, 9 is 1.29
export function pressPrice(cents, key, maxCents) {
	if (key === "clear") return 0
	if (key === "back") return Math.floor(cents / 10)
	if (!/^[0-9]$/.test(key)) return cents
	const next = cents * 10 + Number(key)
	return next > maxCents ? cents : next
}

export function shouldAutoOpen({ enabled, offline, pending, blocked, windowOpen, code, opened }) {
	return Boolean(enabled && !offline && !pending && !blocked && !windowOpen && code && !opened.has(code))
}

const PENDING_PRICE = "This product is waiting for its price. Tell the owner."
const BAD_CODE = "This barcode cannot be added here. Scan it again or tell the owner."
const BAD_PRICE = "The price must be more than 0 and up to {0}."
const NOT_SAVED = "The product was not saved. Tell the owner."

const ACTIONS = {
	created: ["sell", ""],
	priced: ["sell", ""],
	ready: ["sell", ""],
	missing: ["form", ""],
	needs_price: ["price", ""],
	bad_name: ["field", "Write a valid product name."],
	group_not_allowed: ["field", "This category cannot be added at the register."],
	bad_price: ["field", BAD_PRICE],
	price_too_high: ["field", BAD_PRICE],
	bad_size: ["field", "Write a valid size, or tap No size."],
	name_too_long: ["field", "The name and the size are too long together. Make them shorter."],
	needs_price_owner: ["stop", PENDING_PRICE],
	pending_price: ["stop", PENDING_PRICE],
	disabled: ["stop", "This product is turned off. Tell the owner."],
	ambiguous: ["stop", "Two products share this barcode. Tell the owner."],
	daily_limit: ["stop", "Too many new products today. Tell the owner."],
	bad_code: ["stop", BAD_CODE],
	unsupported_code: ["stop", BAD_CODE],
	unreachable: ["stop", "Could not reach the server. Try again."],
}

// A product the scanner found with nothing to charge (spec 086g). Variants, batch and serial
// items have their own window.
export function lacksPrice(item) {
	const priced = item?.price_list_rate > 0 || item?.rate > 0
	return !priced && !item?.has_variants && !item?.has_batch_no && !item?.has_serial_no
}

// What the scan queue does with that product, from the server status of the scanned code
export function priceVerdict(status) {
	if (status === "ready" || status === "off") return { kind: "add", message: "" }
	if (status === "needs_price") return { kind: "price", message: "" }
	const own = status === "disabled" || status === "ambiguous" || status === "unreachable"
	return { kind: "stop", message: own ? resultAction(status).message : PENDING_PRICE }
}

// `message` is the English key of the translation; anything unknown stops with "not saved"
export function resultAction(status) {
	const known = Object.prototype.hasOwnProperty.call(ACTIONS, status)
	const [kind, message] = known ? ACTIONS[status] : ["stop", NOT_SAVED]
	return { kind, message }
}
