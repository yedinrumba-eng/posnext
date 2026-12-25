// Pure rules of the dish options at the register (spec 083b). No imports, no DOM.

function isText(value) {
	return typeof value === "string" && value !== ""
}

// The signature of a cart line: the text of korvex_choices (ids only), or "" (D-083b.1), plus
// the extras and detail of the dish. A linked extra never mixes with a loose one (D-085.12)
export function lineKey(item) {
	if (isText(item?.korvex_extra_of)) return `+${item.korvex_extra_of}`
	const choices = typeof item?.korvex_choices === "string" ? item.korvex_choices : ""
	return isText(item?.korvex_addons) ? `${choices}#${item.korvex_addons}` : choices
}

// Same code, same unit when given, and the same signature when a key is given (D-083b.2)
export function matchesLine(line, itemCode, uom = null, key = null) {
	if (!line || line.item_code !== itemCode) return false
	if (uom && line.uom !== uom) return false
	if (key !== null && key !== undefined && lineKey(line) !== key) return false
	return true
}

// Another line (never the same object) with the same code, unit and signature, or null
export function findTwin(lines, line, key) {
	if (!Array.isArray(lines) || !line) return null
	const twin = lines.find(
		(other) =>
			other !== line &&
			other?.item_code === line.item_code &&
			other?.uom === line.uom &&
			lineKey(other) === key,
	)
	return twin ?? null
}

function cleanChoice(raw) {
	if (!raw || !isText(raw.id) || !isText(raw.label)) return null
	return {
		id: raw.id,
		label: raw.label,
		alt_label: typeof raw.alt_label === "string" ? raw.alt_label : "",
	}
}

function cleanGroup(raw) {
	if (!raw || !isText(raw.id) || !isText(raw.label) || !isText(raw.family)) return null
	if (!Array.isArray(raw.choices)) return null
	const choices = raw.choices.map(cleanChoice).filter(Boolean)
	if (choices.length === 0) return null
	return {
		id: raw.id,
		label: raw.label,
		alt_label: typeof raw.alt_label === "string" ? raw.alt_label : "",
		family: raw.family,
		choices,
	}
}

// The list of the server, cleaned: a dish with one broken group is dropped whole
export function normalizeOptions(raw) {
	const result = {}
	const items = raw?.items
	if (!items || typeof items !== "object" || Array.isArray(items)) return result
	for (const [code, groups] of Object.entries(items)) {
		if (!Array.isArray(groups) || groups.length === 0) continue
		const clean = groups.map(cleanGroup)
		if (clean.some((group) => group === null)) continue
		result[code] = clean
	}
	return result
}

// picks = {groupId: choiceId}. The signature goes in the order of the list, the text joins
// the labels of one family with " + " and the families with " / " (D-083b.1, D-083.5)
export function choiceFields(groups, picks) {
	if (!Array.isArray(groups) || !picks || typeof picks !== "object") return {}
	const chosen = []
	for (const group of groups) {
		const choiceId = picks[group?.id]
		if (typeof choiceId !== "string" || !Array.isArray(group.choices)) continue
		const choice = group.choices.find((entry) => entry?.id === choiceId)
		if (!choice) continue
		chosen.push({ group: group.id, choice: choice.id, family: group.family, label: choice.label })
	}
	if (chosen.length === 0) return {}
	const families = []
	for (const entry of chosen) {
		let bucket = families.find((family) => family.name === entry.family)
		if (!bucket) {
			bucket = { name: entry.family, labels: [] }
			families.push(bucket)
		}
		bucket.labels.push(entry.label)
	}
	return {
		korvex_choices: JSON.stringify(chosen.map(({ group, choice }) => ({ group, choice }))),
		korvex_choices_text: families.map((family) => family.labels.join(" + ")).join(" / "),
	}
}
