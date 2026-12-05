// "YYYY-MM-DD" is a calendar day, not an instant: new Date() reads it as UTC midnight, which is
// the previous day west of Greenwich. Build local midnight instead; anything else parses as before.
export function parseDateOnly(value) {
	if (typeof value === "string") {
		const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/)
		if (match) return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
	}
	return new Date(value)
}

// "H:M:S.ffffff" (Frappe sends it without zero padding) -> "5:48 AM". Built by hand: it is the
// store's wall-clock time, and toLocaleTimeString differs between Chrome (U+202F) and Node.
export function formatTimeOfDay(value) {
	if (typeof value !== "string") return ""
	const match = value.trim().match(/^(\d{1,2}):(\d{1,2})(?::(\d{1,2})(?:\.\d+)?)?$/)
	if (!match) return ""
	const hours = Number(match[1])
	const minutes = Number(match[2])
	if (hours > 23 || minutes > 59) return ""
	return `${hours % 12 || 12}:${String(minutes).padStart(2, "0")} ${hours < 12 ? "AM" : "PM"}`
}
