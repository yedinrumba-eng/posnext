// Pure rules of the phone orders at the register (spec 099c). No imports on purpose: the server
// (korvexcio, spec 099b) prices the lines and decides what is kitchen.

export const PHONE_METHOD = "korvexcio.bodega.phone_order_api."

const LINE_TEXTS = ["korvex_choices", "korvex_line_note", "korvex_extra_of"]

// The cart lines as the server takes them, in cart order and without prices
export function phoneLines(items) {
	return items.map((item) => {
		const line = { item_code: item.item_code, qty: item.quantity, uom: item.uom }
		for (const field of LINE_TEXTS) {
			if (typeof item[field] === "string" && item[field] !== "") line[field] = item[field]
		}
		return line
	})
}

// Orders that can take more: not left yet, and the kitchen has numbered the first ticket
export function addableOrders(orders) {
	return (orders ?? []).filter((order) => !order.left_at && Boolean(order.tickets?.[0]?.short_code))
}

// The button of the cart (D-099c.1). The kitchen rule is the one of `hasKitchenLines`.
// A send not confirmed always has it, so it can be tried again
export function canSendPhone({
	enabled,
	items,
	groups,
	targetDoctype,
	appOrder,
	phoneOrder,
	orders,
	unsure,
}) {
	if (unsure) return true
	if (!enabled || !items?.length || targetDoctype !== "Sales Invoice") return false
	if (appOrder || phoneOrder) return false
	const cooks = Array.isArray(groups) && items.some((item) => groups.includes(item?.item_group))
	return cooks || addableOrders(orders).length > 0
}

// toFixed first: 6.495 * 100 is 649.4999… in a float and the server rounds it to 650
const scaled = (value, factor) => Math.round(Number(((Number(value) || 0) * factor).toFixed(6)))

// List price before offers and gift: the same sum as `line_cents` of the server
export function listCents(items) {
	return items.reduce((total, item) => {
		const cents = scaled(item.price_list_rate || item.rate, 100)
		return total + Math.floor((cents * scaled(item.quantity, 1000) + 500) / 1000)
	}, 0)
}

export function deliveryShort(items, minCents) {
	return Math.max(0, (minCents || 0) - listCents(items))
}

// The kitchen numbers of an order: "#014" or "#014 + #021"
export function orderNumber(order) {
	return (order?.tickets ?? [])
		.filter((ticket) => ticket.short_code)
		.map((ticket) => `#${ticket.short_code}`)
		.join(" + ")
}

// Units by item code, in thousandths, with the name and group of the first line
function byCode(lines, field) {
	const totals = new Map()
	for (const line of lines) {
		const entry = totals.get(line.item_code) ?? {
			units: 0,
			name: line.item_name || line.item_code,
			group: line.item_group,
		}
		entry.units += scaled(line[field], 1000)
		totals.set(line.item_code, entry)
	}
	return totals
}

// Notices before charging (spec 099c3): the cart against what was ordered and what was told.
// `added` and `removed` follow the server: kitchen dishes, by quantity of each code
export function phoneNotices({ order, items, groups, total }) {
	const tickets = order.tickets ?? []
	const linesOf = (list) => list.flatMap((ticket) => ticket.items ?? [])
	const asked = byCode(linesOf(tickets), "qty")
	// a ticket that does not apply never reached the kitchen
	const reached = byCode(linesOf(tickets.filter((ticket) => ticket.status !== "No aplica")), "qty")
	const cart = byCode(items, "quantity")
	const units = (totals, code) => totals.get(code)?.units ?? 0
	const more = (from, than) =>
		[...from]
			.filter(([code, entry]) => groups?.includes(entry.group) && entry.units > units(than, code))
			.map(([, entry]) => entry.name)

	return {
		totalChanged: Math.abs(scaled(total, 100) - order.quoted_cents) >= 1,
		sameItems:
			cart.size === asked.size && [...cart].every(([code, entry]) => entry.units === units(asked, code)),
		added: more(cart, reached),
		removed: more(asked, cart),
	}
}

const CANNOT_ADD ="One product cannot go in an order to charge. Remove it and try again."
const NOT_SENT = "The order was not sent. Tell the kitchen in person."
const REASONS = new Map([
	["too_many_open", "There are too many orders to charge. Charge or void one first."],
	["no_kitchen_lines", "Nothing in this order is for the kitchen."],
	["not_sellable", CANNOT_ADD],
	["no_price", CANNOT_ADD],
	[
		"first_not_sent",
		"The first order has not reached the kitchen yet. Wait or tell them in person.",
	],
	["not_open", "That order is no longer open."],
	["off", "Orders to charge are turned off."],
	["shift_closed", "The shift is closed. Open it and try again."],
	["below_minimum", "This order is below the delivery minimum. Add something or choose Pick up."],
	["already_left", "That order already left. Make a new order."],
	["too_many_tickets", "This order cannot take more additions. Make a new order."],
])

// English key of the text for a reason of the server; the caller translates it
export function phoneReasonKey(reason) {
	return REASONS.get(reason) ?? NOT_SENT
}
