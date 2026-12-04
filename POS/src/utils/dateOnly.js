// "YYYY-MM-DD" is a calendar day, not an instant: new Date() reads it as UTC midnight, which is
// the previous day west of Greenwich. Build local midnight instead; anything else parses as before.
export function parseDateOnly(value) {
	if (typeof value === "string") {
		const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/)
		if (match) return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
	}
	return new Date(value)
}
