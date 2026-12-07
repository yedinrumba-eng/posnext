const stripZeros = (code) => String(code ?? "").trim().replace(/^0+/, "")

export function scanMatchesItem(term, item) {
	if (!item) return false
	if (!/^\d+$/.test(term)) return true
	const wanted = stripZeros(term)
	if (!wanted) return false
	return [item.item_code, item.barcode, ...(Array.isArray(item.barcodes) ? item.barcodes : [])].some(
		(code) => stripZeros(code) === wanted,
	)
}
