import { createPinia, setActivePinia } from "pinia"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// Spec 085b. `callGet` is faked; localStorage is a small in-memory stand-in (the env is node).
const { callGet } = vi.hoisted(() => ({ callGet: vi.fn() }))
vi.mock("@/utils/apiWrapper", () => ({ callGet, call: vi.fn() }))

const { useItemOptionsStore } = await import("./itemOptions")

const OPTIONS_KEY = "korvexcio_item_options"
const EXTRAS_KEY = "korvexcio_dish_extras"

const GROUPS = [
	{
		id: "side",
		label: "Side",
		alt_label: "",
		family: "Side",
		choices: [{ id: "rice", label: "Rice", alt_label: "" }],
	},
]
const DETAIL = { label: "Toasted", alt_label: "" }
const RESPONSE = {
	items: { "DISH-A": GROUPS },
	extras: { "DISH-A": ["EXTRA-A", "EXTRA-B"] },
	details: { "DISH-B": [DETAIL], "DISH-C": [] },
}

let memory

function stubStorage(overrides = {}) {
	memory = new Map()
	vi.stubGlobal("localStorage", {
		getItem: (key) => (memory.has(key) ? memory.get(key) : null),
		setItem: (key, value) => {
			memory.set(key, String(value))
		},
		removeItem: (key) => {
			memory.delete(key)
		},
		...overrides,
	})
}

// A fresh store, as after a page reload: only localStorage survives
function freshStore() {
	setActivePinia(createPinia())
	return useItemOptionsStore()
}

function expectLoaded(store) {
	expect(store.extrasFor("DISH-A")).toEqual(["EXTRA-A", "EXTRA-B"])
	expect(store.detailsFor("DISH-B")).toEqual([DETAIL])
	// an empty list accepts typed details; null does not accept any
	expect(store.detailsFor("DISH-C")).toEqual([])
	expect(store.detailsFor("DISH-A")).toBeNull()
	expect(store.extrasFor("DISH-B")).toEqual([])
}

function expectBare(store) {
	expect(store.extras).toEqual({})
	expect(store.details).toEqual({})
	expect(store.extrasFor("DISH-A")).toEqual([])
	expect(store.detailsFor("DISH-B")).toBeNull()
}

beforeEach(() => {
	stubStorage()
	callGet.mockReset()
})

afterEach(() => {
	vi.unstubAllGlobals()
})

describe("item options store: extras and details", () => {
	it("S1: load keeps extras and details, with a copy of their own", async () => {
		callGet.mockResolvedValue(RESPONSE)
		const store = freshStore()
		expectBare(store)

		await store.load(false)
		expect(callGet).toHaveBeenCalledTimes(1)
		expectLoaded(store)
		expect(store.extras).toEqual(RESPONSE.extras)
		expect(store.details).toEqual(RESPONSE.details)

		expect(memory.has(EXTRAS_KEY)).toBe(true)
		// the copy of the choices keeps its shape
		expect(JSON.parse(memory.get(OPTIONS_KEY))).toEqual(RESPONSE.items)

		expectLoaded(freshStore())
	})

	it("S2: offline uses the copy, and without one the dish is sold as today", async () => {
		callGet.mockResolvedValue(RESPONSE)
		await freshStore().load(false)
		callGet.mockReset()

		const store = freshStore()
		await store.load(true)
		expect(callGet).not.toHaveBeenCalled()
		expectLoaded(store)

		stubStorage()
		const bare = freshStore()
		await bare.load(true)
		expect(callGet).not.toHaveBeenCalled()
		expectBare(bare)
	})

	it("S3: an answer without the new keys empties them and their copy", async () => {
		callGet.mockResolvedValue(RESPONSE)
		await freshStore().load(false)

		callGet.mockReset()
		callGet.mockResolvedValue({ items: RESPONSE.items })
		const store = freshStore()
		expectLoaded(store)
		await store.load(false)
		expectBare(store)
		expect(store.groupsFor("DISH-A")).toEqual(GROUPS)
		expectBare(freshStore())
	})

	it("S4: a corrupt copy or a storage that throws never breaks the store", async () => {
		for (const text of ["{not json", "null", "5"]) {
			stubStorage()
			memory.set(OPTIONS_KEY, JSON.stringify(RESPONSE.items))
			memory.set(EXTRAS_KEY, text)
			const store = freshStore()
			expectBare(store)
			expect(store.groupsFor("DISH-A")).toEqual(GROUPS)
		}

		stubStorage({
			getItem: () => {
				throw new Error("no storage")
			},
			setItem: () => {
				throw new Error("no storage")
			},
		})
		callGet.mockResolvedValue(RESPONSE)
		const store = freshStore()
		expectBare(store)
		await expect(store.load(false)).resolves.toBeUndefined()
		expectLoaded(store)
	})
})
