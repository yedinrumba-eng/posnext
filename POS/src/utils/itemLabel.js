// Spec 084. Names of items, groups' choices and dish options in the language of the register.
// They are translated when painted, never when saved. The dictionary is the one of the register:
// key = "text:context", value = the translation. It may be missing.
// Unlike __(), a name never falls back to the bare key: only its own context counts.

function lookup(text, context) {
	if (typeof text !== "string" || text === "") return ""
	const dictionary = globalThis.translatedMessages
	const row = dictionary && typeof dictionary === "object" ? dictionary[`${text}:${context}`] : undefined
	return typeof row === "string" && row !== "" ? row : text
}

// Lowercase and without accents, to compare what is typed with what is shown
const plain = (text) =>
	text
		.normalize("NFD")
		.replace(/\p{M}/gu, "")
		.toLowerCase()

export function itemLabel(name) {
	return lookup(name, "POS Item")
}

export function choiceLabel(label) {
	return lookup(label, "POS Choice")
}

// "A + B / C": every piece is translated on its own and the separators stay
export function choicesLabel(text) {
	if (typeof text !== "string" || text === "") return ""
	return text
		.split(" / ")
		.map((group) => group.split(" + ").map(choiceLabel).join(" + "))
		.join(" / ")
}

// The big label (main) is in the language of the register, the small one (sub) is the other
export function labelPair(entry) {
	const label = entry?.label
	const main = choiceLabel(label)
	const other = main === label ? entry?.alt_label : label
	return { main, sub: typeof other === "string" && other !== main ? other : "" }
}

// Items whose translated name differs from the stored one and has every word of the term
export function labelMatches(items, term) {
	if (!Array.isArray(items) || typeof term !== "string" || !/\p{L}/u.test(term)) return []
	const words = plain(term).split(/\s+/).filter(Boolean)
	return items.filter((item) => {
		const label = itemLabel(item?.item_name)
		if (label === "" || label === item.item_name) return false
		const text = plain(label)
		return words.every((word) => text.includes(word))
	})
}
