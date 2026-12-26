// Pure rules of the extras and details of a dish at the register (spec 085b). No imports, no DOM.

export const MAX_LINE_NOTE = 80
export const MAX_KITCHEN_NOTE = 140
export const SEPARATOR_LENGTH = 3

// Markup and control characters never travel
const UNSAFE_RE = /[<>\p{Cc}]/gu
// Seven digits or more of any script, split by anything that is not a letter, a digit or a colon:
// a colon ends the group, so a date and a time stay (same rule as the server)
const LONG_DIGITS_RE = /(?:\p{Nd}[^\p{L}\p{N}:]*){7,}/gu
// A digit glued to a fraction sign: NFKC would turn "2\u00BD" into another quantity
const FRACTION_RE = /(\p{Nd})([\u00BC-\u00BE\u2150-\u215E\u2189])/gu

function isText(value) {
	return typeof value === "string" && value !== ""
}

function isObject(value) {
	return Boolean(value) && typeof value === "object" && !Array.isArray(value)
}

function texts(value) {
	return Array.isArray(value) ? value.filter(isText) : []
}

// The text up to `room` units, never splitting a surrogate pair
export function cutText(text, room) {
	if (text.length <= room) return text
	const cut = text.slice(0, Math.max(0, room))
	return /[\uD800-\uDBFF]$/.test(cut) ? cut.slice(0, -1) : cut
}

// The lists of the server, cleaned: per dish, the extra codes and the quick details
export function normalizeExtras(raw) {
	const extras = {}
	const details = {}
	if (isObject(raw?.extras)) {
		for (const [dish, codes] of Object.entries(raw.extras)) {
			const clean = [...new Set(texts(codes))]
			if (clean.length > 0) extras[dish] = clean
		}
	}
	if (isObject(raw?.details)) {
		for (const [dish, list] of Object.entries(raw.details)) {
			if (!Array.isArray(list)) continue
			details[dish] = list
				.filter((detail) => isText(detail?.label))
				.map((detail) => ({
					label: detail.label,
					alt_label: typeof detail.alt_label === "string" ? detail.alt_label : "",
				}))
		}
	}
	return { extras, details }
}

// How much of the line note fits after the choice in the kitchen note
export function noteRoom(choicesText) {
	if (!isText(choicesText)) return MAX_LINE_NOTE
	const left = MAX_KITCHEN_NOTE - SEPARATOR_LENGTH - choicesText.length
	return Math.max(0, Math.min(MAX_LINE_NOTE, left))
}

export function cleanTyped(text, room) {
	if (typeof text !== "string") return ""
	const clean = text
		.replace(FRACTION_RE, "$1 $2")
		.normalize("NFKC")
		// the fraction slash NFKC leaves behind, as the slash the kitchen can read
		.replace(/\u2044/g, "/")
		.replace(UNSAFE_RE, "")
		.replace(LONG_DIGITS_RE, " ")
		.replace(/\s+/g, " ")
		.trim()
	return cutText(clean, room).trimEnd()
}

// What the window marked, as fields of the cart line. Only what the list of the dish has, in its order
export function addonFields(addons, config, room) {
	const marked = texts(addons?.extras)
	const chosen = texts(addons?.details)
	const x = (config?.extras ?? []).filter((code) => marked.includes(code))
	const d = (config?.details ?? []).map((detail) => detail.label).filter((label) => chosen.includes(label))
	const n = cleanTyped(addons?.typed, room)
	if (x.length === 0 && d.length === 0 && n === "") return {}

	const fields = { korvex_addons: JSON.stringify({ x, d, n }) }
	const note = cutText([...d, n].filter(Boolean).join(", "), room).trimEnd()
	if (note) fields.korvex_line_note = note
	return fields
}

export function readAddons(line) {
	try {
		const saved = JSON.parse(line?.korvex_addons)
		return {
			extras: texts(saved?.x),
			details: texts(saved?.d),
			typed: typeof saved?.n === "string" ? saved.n : "",
		}
	} catch {
		return { extras: [], details: [], typed: "" }
	}
}

// The fields of the line that travel to the server with the sale
export function wireFields(line) {
	if (isText(line?.korvex_extra_of)) return { korvex_extra_of: line.korvex_extra_of }
	if (isText(line?.korvex_line_note)) return { korvex_line_note: line.korvex_line_note }
	return {}
}

// The block of a dish: the lines right under it that are linked to its code (D-085.11)
export function extrasOf(lines, line) {
	if (!Array.isArray(lines) || !line || isText(line.korvex_extra_of)) return []
	const at = lines.indexOf(line)
	if (at < 0) return []
	const extras = []
	for (let i = at + 1; i < lines.length; i++) {
		if (lines[i].korvex_extra_of !== line.item_code) break
		extras.push(lines[i])
	}
	return extras
}

// Every line comes out exactly once: an extra without its dish above is a block of its own
export function cartBlocks(lines) {
	const blocks = []
	let open = null
	for (const item of lines ?? []) {
		const linked = isText(item.korvex_extra_of)
		if (linked && open && item.korvex_extra_of === open.item.item_code) {
			open.extras.push(item)
			continue
		}
		const block = { item, extras: [] }
		blocks.push(block)
		open = linked ? null : block
	}
	return blocks
}

// The money of a card: the dish and its extras, each line with the rule the cart shows it with
export function blockAmount({ item, extras }) {
	return [item, ...extras].reduce((sum, line) => sum + (line.amount || line.rate * line.quantity), 0)
}

// The last step of a cart line being corrected: what the register offers (`step`, may be null)
// plus what the line already has, so correcting never loses it. `listed` and `details` come from
// the list of the dish, `block` are its extra lines and `saved` is what readAddons gave
export function lineStep(step, { listed, details, block, saved }) {
	// The list asks nothing: no step, and the line keeps its fields
	if (listed.length === 0 && details === null) return null

	const offered = new Map((step?.extras ?? []).map((extra) => [extra.code, extra]))
	for (const line of block) {
		offered.set(line.item_code, {
			code: line.item_code,
			name: line.item_name,
			price: Number(line.price_list_rate || line.rate) || 0,
			item: line,
		})
	}
	// The order of the list, then what is not in it
	const extras = [
		...listed.filter((code) => offered.has(code)),
		...[...offered.keys()].filter((code) => !listed.includes(code)),
	].map((code) => offered.get(code))

	const labels = (details ?? []).map((detail) => detail.label)
	const gone = saved.details
		.filter((label) => !labels.includes(label))
		.map((label) => ({ label, alt_label: "" }))
	let kept = details === null ? null : [...details, ...gone]
	if (kept === null && (gone.length > 0 || saved.typed)) kept = gone

	return extras.length === 0 && kept === null ? null : { extras, details: kept }
}

// Whether tapping a cart line opens the options window (D-085.17: never for an app order)
export function opensWindow(appOrder, groups, lastStep) {
	return !appOrder && (groups.length > 0 || Boolean(lastStep))
}

// What OK in the window means. `lastStep` is what it showed, `addons` what was marked (undefined
// when it did not ask) and `line` the cart line being corrected (null for a new dish).
// `config` is null when it did not ask: then `kept` are the fields the line keeps
export function windowAnswer(lastStep, addons, line) {
	if (!lastStep || !addons) {
		const kept = line
			? { korvex_addons: line.korvex_addons, korvex_line_note: line.korvex_line_note }
			: {}
		return { extraItems: null, config: null, kept }
	}
	// Exactly what the window showed and was marked
	const extraItems = lastStep.extras
		.filter((extra) => addons.extras.includes(extra.code))
		.map((extra) => extra.item)
	const config = {
		extras: extraItems.map((item) => item.item_code),
		details: lastStep.details ?? [],
	}
	return { extraItems, config, kept: {} }
}

// The stock rule of a tap, for a loose product and for an extra: the site checks stock, the item
// has stock and none is left. Batch and serial items check it in their own dialog; the stock of a
// bundle comes from its components
export function blockedByStock(item, enforced, quantity = item?.actual_qty ?? item?.stock_qty ?? 0) {
	return Boolean(
		enforced &&
			(item.is_stock_item || item.is_bundle) &&
			!item.has_serial_no &&
			!item.has_batch_no &&
			Math.floor(quantity) <= 0,
	)
}

// The register's own copy of the configured extras, so the window never waits (D-085.15).
// `items` is the copy, `codes` the configured extras, `listed` the row on screen if any,
// `stamp` when the item cache was last written and `search` a read of that cache.
// A copy is never dropped: a list that reloads without the extra does not take it away
export function extraCache({ items, codes, listed, stamp, search, warn }) {
	const readAt = new Map()
	let reading = false

	function keepListed() {
		for (const code of codes()) {
			const item = listed(code)
			if (item) items.set(code, item)
		}
	}

	async function read() {
		if (reading) return
		reading = true
		try {
			keepListed()
			const wanted = codes().filter((code) => !listed(code))
			if (wanted.length === 0) return
			// NaN never equals the stamp of a read: without a stamp, read again
			const now = await stamp().catch(() => Number.NaN)
			for (const code of wanted) {
				if (items.has(code) && readAt.get(code) === now) continue
				try {
					const found = await search(code)
					const item = found?.find((entry) => entry.item_code === code)
					if (item) items.set(code, item)
					readAt.set(code, now)
				} catch (error) {
					warn(error)
				}
			}
		} finally {
			reading = false
		}
	}

	return { keepListed, read }
}

// The extra of a returned dish: its quantity follows the dish, up to what was sold. Its mark
// follows only when the mark of the dish changed, so what the cashier took out stays out
export function returnExtraState(dish, extra, markChanged) {
	return {
		selected: markChanged ? dish.selected : extra.selected,
		return_qty: Math.max(1, Math.min(dish.return_qty, extra.quantity)),
	}
}

// The extras whose quantity is not the one of their dish (D-085.13)
export function quantityFixes(lines) {
	return cartBlocks(lines).flatMap(({ item, extras }) =>
		extras
			.filter((extra) => extra.quantity !== item.quantity)
			.map((extra) => ({ line: extra, quantity: item.quantity })),
	)
}
