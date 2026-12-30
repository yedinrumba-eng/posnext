// Pure rules of the gift offers at the register (spec 094b). No DOM.
// The server runs the same rules (spec 094), with the same names for the fields of a line.

import { toOfferLines } from "./quantityOffers"

const MAX_ITEMS = 200
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]

const isText = (value) => typeof value === "string" && value.trim() !== ""
const isCount = (value) => Number.isInteger(value) && value >= 1
const listPrice = (line) => line.price_list_rate || line.rate

// 1 (Monday) to 7 (Sunday) in that time zone, or null when the zone is missing or unknown
export function weekdayIn(timeZone, ms) {
	// Intl takes a missing zone as the one of the device
	if (!isText(timeZone)) return null
	try {
		const name = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short" }).format(ms)
		return WEEKDAYS.indexOf(name) + 1 || null
	} catch (error) {
		return null
	}
}

function isCodeList(list) {
	return Array.isArray(list) && list.length >= 1 && list.length <= MAX_ITEMS && list.every(isText)
}

// The limits of gift_offer_error on the server
function cleanOffer(raw) {
	if (!raw || !isText(raw.name) || typeof raw.title !== "string") return null
	const { weekday, min_cents, gift_cents, triggers, gifts } = raw
	if (!isCount(weekday) || weekday > 7) return null
	if (!isCount(min_cents) || !isCount(gift_cents)) return null
	if (!isCodeList(triggers) || !isCodeList(gifts)) return null
	// no code twice, neither in one list nor in both
	if (new Set([...triggers, ...gifts]).size !== triggers.length + gifts.length) return null
	return {
		name: raw.name,
		title: raw.title,
		weekday,
		min_cents,
		gift_cents,
		triggers: [...triggers],
		gifts: [...gifts],
	}
}

// The answer of the server, cleaned; null when it is not one
export function normalizeGiftOffers(raw) {
	if (!Array.isArray(raw?.offers)) return null
	const { time_zone, server_now } = raw
	if (weekdayIn(time_zone, 0) === null) return null
	if (!isText(server_now) || Number.isNaN(Date.parse(server_now))) return null
	return { offers: raw.offers.map(cleanOffer).filter(Boolean), time_zone, server_now }
}

export function toGiftLines(cartLines) {
	const offered = new Set(cartLines.filter((line) => line.offer_pieces).map((line) => line.item_code))
	return toOfferLines(cartLines).map(({ code, qty, unitCents, blocked }, i) => {
		const line = cartLines[i]
		return {
			code,
			extra_of: line.korvex_extra_of || null,
			qty,
			unit_cents: Math.round((line.unit_rate ?? listPrice(line)) * 100),
			list_cents: unitCents,
			blocked,
			in_offer: offered.has(code),
		}
	})
}

// Whole numbers only: thousandths of quantity, half a cent goes up
function lineCents(line) {
	return Math.floor((line.unit_cents * Math.round(line.qty * 1000) + 500) / 1000)
}

// What was paid for the listed dishes and their extras
export function spentCents(lines, triggers) {
	let dish = null
	let total = 0
	for (const line of lines) {
		const isExtra = dish !== null && line.extra_of === dish.code && line.code !== dish.code
		if (!isExtra) dish = line
		if (triggers.includes(dish.code) && !line.in_offer) total += lineCents(line)
	}
	return total
}

const canBeFree = (line) => isCount(line.qty) && !line.blocked && !line.in_offer

// The first offer of the list that is met, or null
export function pickGift(lines, offers, weekday) {
	for (const offer of offers) {
		if (offer.weekday !== weekday || spentCents(lines, offer.triggers) < offer.min_cents) continue
		const position = lines.findIndex(
			(line) =>
				offer.gifts.includes(line.code) && line.list_cents === offer.gift_cents && canBeFree(line),
		)
		if (position >= 0) return { position, offer: offer.name, saving_cents: offer.gift_cents }
	}
	return null
}

// The gift an app order promised, at the price of this register, while its dish is charged
export function pickAppGift(lines, code, triggers) {
	// only these three of the dish: with extras it comes blocked
	const hasDish = lines.some(
		(line) => triggers.includes(line.code) && line.qty >= 1 && line.unit_cents > 0,
	)
	if (!hasDish) return null
	const position = lines.findIndex(
		(line) => line.code === code && line.list_cents > 0 && canBeFree(line),
	)
	return position < 0 ? null : { position, saving_cents: lines[position].list_cents }
}

// The lines that travel: the marked one gives a free unit and, under it, the rest
export function expandGift(rows) {
	return rows.flatMap((row) => {
		if (!row.gift_offer) return [row]
		const { gift_offer, gift_title, gift_saving, ...rest } = row
		const price = listPrice(row)
		const free = {
			...rest,
			quantity: 1,
			unit_rate: 0,
			rate: 0,
			price_list_rate: price,
			amount: 0,
			discount_percentage: 0,
			discount_amount: 0,
			korvex_gift_offer: gift_offer,
		}
		if (rest.quantity <= 1) return [free]
		const quantity = rest.quantity - 1
		return [free, { ...rest, quantity, amount: (quantity * Math.round(price * 100)) / 100 }]
	})
}

// What the register says it gave, or null when there is no gift
export function giftClaim(cartLines, atMs) {
	const line = cartLines.find((entry) => entry.gift_offer)
	if (!line) return null
	return JSON.stringify({
		offer: line.gift_offer,
		at: new Date(atMs).toISOString(),
		saving_cents: Math.round(line.gift_saving * 100),
	})
}
