// Pure rules of the extras and details of a dish at the register (spec 085b). No imports, no DOM.

export const MAX_LINE_NOTE = 80
export const MAX_KITCHEN_NOTE = 140
export const SEPARATOR_LENGTH = 3

// Markup and control characters never travel
const UNSAFE_RE = /[<>\p{Cc}]/gu
// Seven digits or more, also split by spaces, dots, dashes, plus or parens (same rule as the server)
const LONG_DIGITS_RE = /(?:\d[ ().+-]*){7,}/g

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

// The extras whose quantity is not the one of their dish (D-085.13)
export function quantityFixes(lines) {
	return cartBlocks(lines).flatMap(({ item, extras }) =>
		extras
			.filter((extra) => extra.quantity !== item.quantity)
			.map((extra) => ({ line: extra, quantity: item.quantity })),
	)
}
