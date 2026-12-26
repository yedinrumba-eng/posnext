// Pure rules of the quantity offers at the register (spec 092b). No imports, no DOM.
// Money is a whole number of cents inside; dollars only on the lines that leave this file.
// The server runs the same rules (spec 092), with the same names for the fields of an offer.

const MIN_SIZE = 2
const MAX_SIZE = 100
const MAX_ITEMS = 200
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

function isText(value) {
	return typeof value === "string" && value.trim() !== ""
}

const toCents = (dollars) => Math.round(Number(dollars) * 100)
const toDollars = (cents) => cents / 100
const listPrice = (line) => line.price_list_rate || line.rate

// A real YYYY-MM-DD, or null
function isDay(value) {
	if (value === null) return true
	if (typeof value !== "string" || !DATE_RE.test(value)) return false
	const time = Date.parse(`${value}T00:00:00Z`)
	return !Number.isNaN(time) && new Date(time).toISOString().startsWith(value)
}

// The limits of offer_error on the server
function cleanOffer(raw) {
	if (!raw || !isText(raw.name) || typeof raw.title !== "string") return null
	const { size, price_cents, unit_cents, valid_from, valid_upto, codes } = raw
	if (![size, price_cents, unit_cents].every(Number.isInteger)) return null
	if (size < MIN_SIZE || size > MAX_SIZE) return null
	if (price_cents < size || price_cents >= size * unit_cents) return null
	if (!Array.isArray(codes) || codes.length < 1 || codes.length > MAX_ITEMS) return null
	if (!codes.every(isText) || new Set(codes).size !== codes.length) return null
	if (!isDay(valid_from) || !isDay(valid_upto)) return null
	return {
		name: raw.name,
		title: raw.title,
		size,
		price_cents,
		unit_cents,
		valid_from,
		valid_upto,
		codes: [...codes],
	}
}

// The list of the server, cleaned; null when the answer is not a list of offers
export function normalizeOffers(raw) {
	if (!Array.isArray(raw?.offers)) return null
	return raw.offers.map(cleanOffer).filter(Boolean)
}

// The offers valid on `today` (YYYY-MM-DD), both ends included
export function activeOffers(offers, today) {
	return offers.filter(
		(offer) =>
			(!offer.valid_from || offer.valid_from <= today) &&
			(!offer.valid_upto || today <= offer.valid_upto),
	)
}

// A price typed by hand. A line of an offer has its own price and is not one
function hasOwnPrice(line) {
	if (line.offer_pieces || line.korvex_offer) return false
	if (!line.rate || !line.price_list_rate) return false
	return toCents(line.rate) !== toCents(line.price_list_rate)
}

function isBlocked(line, dishes) {
	return Boolean(
		line.discount_percentage > 0 ||
			line.discount_amount > 0 ||
			line.batch_no ||
			line.serial_no ||
			line.korvex_extra_of ||
			line.korvex_choices ||
			line.korvex_line_note ||
			(line.uom && line.stock_uom && line.uom !== line.stock_uom) ||
			hasOwnPrice(line) ||
			dishes.has(line),
	)
}

// The lines that have an extra right under them
function dishesWithExtras(cartLines) {
	const dishes = new Set()
	cartLines.forEach((line, i) => {
		const next = cartLines[i + 1]
		if (!line.korvex_extra_of && next?.korvex_extra_of === line.item_code) dishes.add(line)
	})
	return dishes
}

export function toOfferLines(cartLines) {
	const dishes = dishesWithExtras(cartLines)
	return cartLines.map((line) => ({
		code: line.item_code,
		qty: line.quantity,
		unitCents: toCents(listPrice(line)),
		snap: Boolean(line.snap_eligible),
		blocked: isBlocked(line, dishes),
	}))
}

// Position of the offer this line enters, or -1. Only the first offer that lists the code counts
function offerOf(line, offers) {
	const index = offers.findIndex((offer) => offer.codes.includes(line.code))
	if (index < 0 || line.blocked || line.unitCents !== offers[index].unit_cents) return -1
	return Number.isInteger(line.qty) && line.qty >= 1 ? index : -1
}

// One value per line: its pieces by price, or null when the line is not touched
export function planOffers(lines, offers) {
	const plan = lines.map(() => null)
	// A group never mixes units with and without EBT
	const pools = new Map()
	lines.forEach((line, position) => {
		const index = offerOf(line, offers)
		if (index < 0) return
		const key = `${index}:${line.snap}`
		if (!pools.has(key)) pools.set(key, { offer: offers[index], positions: [] })
		pools.get(key).positions.push(position)
	})

	for (const { offer, positions } of pools.values()) {
		const units = positions.reduce((sum, position) => sum + lines[position].qty, 0)
		const groups = Math.floor(units / offer.size)
		if (groups === 0) continue
		const inOffer = groups * offer.size
		const total = groups * offer.price_cents
		// The first `extra` units pay one cent more, so the group price is exact
		const extra = total % inOffer
		const base = (total - extra) / inOffer
		let done = 0
		for (const position of positions) {
			const { qty, unitCents } = lines[position]
			const high = Math.min(qty, Math.max(extra - done, 0))
			const low = Math.min(qty - high, Math.max(inOffer - done - high, 0))
			done += qty
			if (high + low === 0) continue
			plan[position] = [
				{ qty: high, unitCents: base + 1, offer: offer.name },
				{ qty: low, unitCents: base, offer: offer.name },
				{ qty: qty - high - low, unitCents, offer: null },
			].filter((part) => part.qty > 0)
		}
	}
	return plan
}

// The lines that travel: a line with offer pieces gives one per piece
export function expandLines(cartLines) {
	return cartLines.flatMap((line) => {
		if (!line.offer_pieces) return [line]
		const { offer_pieces, offer_saving, offer_title, korvex_offer, ...rest } = line
		return offer_pieces.map((part) => {
			const price = toDollars(part.unitCents)
			const row = {
				...rest,
				quantity: part.qty,
				unit_rate: price,
				rate: price,
				price_list_rate: listPrice(line),
				amount: toDollars(part.qty * part.unitCents),
				discount_percentage: 0,
				discount_amount: 0,
			}
			if (part.offer) row.korvex_offer = part.offer
			return row
		})
	})
}

// What the register says it charged, or null when no offer was used
export function offerClaim(cartLines, now) {
	const used = new Set()
	let saving = 0
	for (const line of cartLines) {
		const normal = toCents(listPrice(line))
		for (const part of line.offer_pieces ?? []) {
			if (!part.offer) continue
			used.add(part.offer)
			saving += part.qty * (normal - part.unitCents)
		}
	}
	if (used.size === 0) return null
	return JSON.stringify({
		offers: [...used],
		at: new Date(now).toISOString(),
		saving_cents: saving,
	})
}
