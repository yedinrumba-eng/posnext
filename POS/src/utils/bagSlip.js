// The paper of the bag of a phone delivery (spec 099d): its own page, for a 72 mm thermal printer.
import { getCachedItem } from "@/utils/offline/cache"
import { printViaIframe } from "@/utils/printFrame"
import { needsWeightPrompt } from "@/utils/weight"

const ENTITIES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }

// The paper is built as HTML text inside the register: nothing goes in without this (D-099d.4)
export function escapeHtml(value) {
	if (typeof value !== "string") return ""
	return value.replace(/[&<>"']/g, (char) => ENTITIES[char])
}

const div = (name, value) => `<div class="${name}">${escapeHtml(value)}</div>`

// One line of the kitchen ticket, with its choices and its note. No price (D-099d.3)
function itemBlock(item, weighed) {
	const extra = item.korvex_extra_of ? " extra" : ""
	let title = `+ ${item.item_name}`
	if (!extra) {
		const qty = Number(Number(item.qty).toFixed(3))
		const unit = Number.isInteger(qty) && !weighed.has(item.item_code) ? "" : ` ${item.uom ?? ""}`
		title = `${qty}${unit} x ${item.item_name}`
	}
	const details = [item.korvex_choices_text, item.korvex_line_note]
		.filter(Boolean)
		.map((text) => div(`detail${extra}`, text))
	return [div(`item${extra}`, title), ...details].join("")
}

const itemsOf = (order) => (order.tickets ?? []).flatMap((ticket) => ticket.items ?? [])

// A line does not say if it is weighed: the item does, with the rule of the weight prompt
async function weighedCodes(order) {
	const weighed = new Set()
	for (const code of new Set(itemsOf(order).map((item) => item.item_code).filter(Boolean))) {
		if (needsWeightPrompt(true, await getCachedItem(code))) weighed.add(code)
	}
	return weighed
}

// A second box for an order with a line of one of the id-check groups. It only warns
function idCheckBox(items, idCheck) {
	if (!items.some((item) => idCheck?.groups.includes(item.item_group))) return ""
	return div("unpaid", `PEDIR ID ${idCheck.age}+ / CHECK ID ${idCheck.age}+`)
}

// `texts` come translated, with the money format of the register
export function bagSlipHtml(order, texts, weighed = new Set()) {
	const items = itemsOf(order)
	const blank = '<div class="line"></div>'
	// the paper from top to bottom, one block each
	const blocks = [
		div("number", texts.number),
		order.customer_name ? div("name", order.customer_name) : "",
		div("kind", `${texts.kind} · ${texts.time}`),
		'<div class="unpaid">FALTA COBRAR / NOT PAID</div>',
		idCheckBox(items, texts.idCheck),
		...items.map((item) => itemBlock(item, weighed)),
		div("total", texts.total),
		div("label", texts.address),
		blank.repeat(3),
		div("label", texts.phone),
		blank,
	]
	// borders only: a thermal printer does not print backgrounds
	return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<title></title>
<style>
@page { margin: 0; }
html, body { margin: 0; }
.print-format { width: 72mm; max-width: 72mm; box-sizing: border-box; padding: 2mm; color: #000; font-family: sans-serif; font-size: 14px; overflow-wrap: break-word; }
.number { font-size: 28px; font-weight: bold; }
.name { font-weight: bold; }
.unpaid { border: 1mm solid #000; margin: 2mm 0; padding: 1mm; text-align: center; font-size: 22px; font-weight: bold; }
.item { margin-top: 1mm; }
.detail { font-size: 12px; }
.extra { padding-left: 4mm; }
.total { margin-top: 2mm; font-size: 22px; font-weight: bold; }
.label { margin-top: 2mm; }
.line { height: 9mm; border-bottom: 1px solid #000; }
</style>
</head>
<body><div class="print-format">${blocks.join("")}</div></body>
</html>`
}

// Fails like `printViaIframe`: it throws when nothing was printed
export async function printBagSlip(order, texts) {
	const html = bagSlipHtml(order, texts, await weighedCodes(order))
	const url = URL.createObjectURL(new Blob([html], { type: "text/html" }))
	try {
		return await printViaIframe(url, `bag:${order.request_id}`)
	} finally {
		URL.revokeObjectURL(url)
	}
}
