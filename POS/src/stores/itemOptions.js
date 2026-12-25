import { callGet } from "@/utils/apiWrapper"
import { normalizeExtras } from "@/utils/dishExtras"
import { choiceFields, normalizeOptions } from "@/utils/itemOptions"
import { defineStore } from "pinia"
import { ref } from "vue"

const METHOD_NAME = "korvexcio.retail.item_options.get_item_options"
const COPY_KEY = "korvexcio_item_options"
const EXTRAS_COPY_KEY = "korvexcio_dish_extras"

// Dish options of the site (spec 083b). Best effort: no call may throw into the POS.
export const useItemOptionsStore = defineStore("itemOptions", () => {
	const items = ref({})
	const extras = ref({})
	const details = ref({})
	const loaded = ref(false)

	function saveCopy() {
		try {
			localStorage.setItem(COPY_KEY, JSON.stringify(items.value))
			localStorage.setItem(
				EXTRAS_COPY_KEY,
				JSON.stringify({ extras: extras.value, details: details.value }),
			)
		} catch (error) {
			// no storage: the copy is optional
		}
	}

	function setExtras(raw) {
		const lists = normalizeExtras(raw)
		extras.value = lists.extras
		details.value = lists.details
	}

	function applyExtrasCopy() {
		try {
			const text = localStorage.getItem(EXTRAS_COPY_KEY)
			if (typeof text === "string") setExtras(JSON.parse(text))
		} catch (error) {
			// bad or missing copy: the dishes are sold without the last step
		}
	}

	// Offline or before the first answer, the last list that came is used
	function applyCopy() {
		try {
			const text = localStorage.getItem(COPY_KEY)
			if (typeof text !== "string") return
			items.value = normalizeOptions({ items: JSON.parse(text) })
		} catch (error) {
			// bad or missing copy: the dishes are sold without the window
		}
	}

	applyCopy()
	applyExtrasCopy()

	async function load(isOffline) {
		try {
			if (isOffline) return
			const result = await callGet(METHOD_NAME, {})
			if (!result || typeof result.items !== "object" || result.items === null) return
			items.value = normalizeOptions(result)
			setExtras(result)
			loaded.value = true
			saveCopy()
		} catch (error) {
			// keep what was there
		}
	}

	// One polling step: asks again only while no answer has come
	async function poll(isOffline) {
		try {
			if (!loaded.value) await load(isOffline)
		} catch (error) {
			// best effort: the next tick tries again
		}
	}

	function groupsFor(itemCode) {
		const groups = items.value[itemCode]
		return Array.isArray(groups) ? groups : []
	}

	// The extra codes of a dish (spec 085b)
	function extrasFor(itemCode) {
		const codes = extras.value[itemCode]
		return Array.isArray(codes) ? codes : []
	}

	// The quick details of a dish, or null when it takes no detail
	function detailsFor(itemCode) {
		const list = details.value[itemCode]
		return Array.isArray(list) ? list : null
	}

	// An app order line: its ids become the fields of the cart line, with the labels of the list
	function withAppChoices(item, choices) {
		const groups = groupsFor(item?.item_code)
		if (groups.length === 0 || !choices || typeof choices !== "object") return item
		const picks = {}
		for (const [group, choice] of Object.entries(choices)) {
			if (typeof choice === "string") picks[group] = choice
		}
		const fields = choiceFields(groups, picks)
		if (!fields.korvex_choices) return item
		return { ...item, ...fields }
	}

	return { items, extras, details, loaded, load, poll, groupsFor, extrasFor, detailsFor, withAppChoices }
})
