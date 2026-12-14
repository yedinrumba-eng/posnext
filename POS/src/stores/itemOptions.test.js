import { createPinia, setActivePinia } from "pinia"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// Spec 083b. `callGet` is faked; localStorage is a small in-memory stand-in (the env is node).
const { callGet } = vi.hoisted(() => ({ callGet: vi.fn() }))
vi.mock("@/utils/apiWrapper", () => ({ callGet, call: vi.fn() }))

const { useItemOptionsStore } = await import("./itemOptions")

const METHOD_NAME = "korvexcio.retail.item_options.get_item_options"
const COPY_KEY = "korvexcio_item_options"

const GROUPS = [
	{
		id: "meat-1",
		label: "Meat 1",
		alt_label: "",
		family: "Meat",
		choices: [
			{ id: "beef", label: "Beef", alt_label: "" },
			{ id: "chicken", label: "Chicken", alt_label: "" },
		],
	},
	{
		id: "side",
		label: "Side",
		alt_label: "",
		family: "Side",
		choices: [
			{ id: "rice", label: "Rice", alt_label: "" },
			{ id: "beans", label: "Beans", alt_label: "" },
		],
	},
]
const RESPONSE = { items: { "DISH-A": GROUPS } }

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

beforeEach(() => {
	stubStorage()
	callGet.mockReset()
})

afterEach(() => {
	vi.unstubAllGlobals()
})

describe("item options store", () => {
	it("S1: load reads the method, keeps the list, saves a copy, and poll only loads once", async () => {
		callGet.mockResolvedValue(RESPONSE)
		const store = freshStore()
		expect(store.items).toEqual({})
		expect(store.loaded).toBe(false)

		await store.load(false)
		expect(callGet).toHaveBeenCalledTimes(1)
		expect(callGet.mock.calls[0][0]).toBe(METHOD_NAME)
		expect(store.loaded).toBe(true)
		expect(store.items).toEqual({ "DISH-A": GROUPS })
		expect(store.groupsFor("DISH-A")).toEqual(GROUPS)
		expect(store.groupsFor("DISH-X")).toEqual([])
		expect(memory.has(COPY_KEY)).toBe(true)

		// already loaded: poll does not ask again
		await store.poll(false)
		expect(callGet).toHaveBeenCalledTimes(1)

		// a reload starts from the copy, with no call
		const reloaded = freshStore()
		expect(reloaded.items).toEqual({ "DISH-A": GROUPS })
		expect(reloaded.loaded).toBe(false)

		// withAppChoices: ids of the app become the fields of the line, with the labels of the list
		const item = { item_code: "DISH-A", item_name: "Dish A", rate: 10 }
		const withChoices = store.withAppChoices(item, { "meat-1": "beef", side: "rice" })
		expect(withChoices).not.toBe(item)
		expect(withChoices.item_code).toBe("DISH-A")
		expect(withChoices.rate).toBe(10)
		expect(withChoices.korvex_choices).toBe(
			JSON.stringify([
				{ group: "meat-1", choice: "beef" },
				{ group: "side", choice: "rice" },
			]),
		)
		expect(withChoices.korvex_choices_text).toBe("Beef / Rice")
		expect(item).toEqual({ item_code: "DISH-A", item_name: "Dish A", rate: 10 })
		// nothing matches: the same object, so the dish enters as it came
		expect(store.withAppChoices(item, { "meat-1": "nope" })).toBe(item)
		expect(store.withAppChoices(item, { "meat-1": 5 })).toBe(item)
		expect(store.withAppChoices(item, {})).toBe(item)
		expect(store.withAppChoices(item, null)).toBe(item)
		const noGroups = { item_code: "DISH-X", rate: 3 }
		expect(store.withAppChoices(noGroups, { "meat-1": "beef" })).toBe(noGroups)
	})

	it("S2: an error, or an answer that is not a list, keeps the copy", async () => {
		callGet.mockResolvedValue(RESPONSE)
		await freshStore().load(false)

		callGet.mockReset()
		callGet.mockRejectedValue(new Error("boom"))
		const failing = freshStore()
		await expect(failing.load(false)).resolves.toBeUndefined()
		expect(failing.items).toEqual({ "DISH-A": GROUPS })
		expect(failing.loaded).toBe(false)

		callGet.mockReset()
		callGet.mockResolvedValue({})
		const odd = freshStore()
		await odd.load(false)
		expect(odd.items).toEqual({ "DISH-A": GROUPS })
		expect(odd.loaded).toBe(false)

		callGet.mockReset()
		callGet.mockResolvedValue(null)
		const empty = freshStore()
		await empty.load(false)
		expect(empty.items).toEqual({ "DISH-A": GROUPS })
	})

	it("S3: offline makes no call and uses the copy", async () => {
		callGet.mockResolvedValue(RESPONSE)
		await freshStore().load(false)
		callGet.mockReset()

		const store = freshStore()
		await store.load(true)
		await store.poll(true)
		expect(callGet).not.toHaveBeenCalled()
		expect(store.items).toEqual({ "DISH-A": GROUPS })

		// with no copy at all the dish is sold as today
		stubStorage()
		const bare = freshStore()
		await bare.load(true)
		expect(callGet).not.toHaveBeenCalled()
		expect(bare.items).toEqual({})
		expect(bare.groupsFor("DISH-A")).toEqual([])
	})

	it('S4: an answer of {"items":{}} leaves items and the copy empty', async () => {
		callGet.mockResolvedValue(RESPONSE)
		await freshStore().load(false)
		expect(freshStore().items).toEqual({ "DISH-A": GROUPS })

		callGet.mockReset()
		callGet.mockResolvedValue({ items: {} })
		const store = freshStore()
		await store.load(false)
		expect(store.items).toEqual({})
		expect(store.loaded).toBe(true)
		// the copy was overwritten too
		expect(freshStore().items).toEqual({})
	})

	it("S5: a corrupt copy gives {} and nothing throws", async () => {
		for (const text of ["{not json", "null"]) {
			stubStorage()
			memory.set(COPY_KEY, text)
			const store = freshStore()
			expect(store.items).toEqual({})
			expect(store.groupsFor("DISH-A")).toEqual([])
		}

		// storage that throws on every call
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
		expect(store.items).toEqual({})
		await expect(store.load(false)).resolves.toBeUndefined()
		expect(store.items).toEqual({ "DISH-A": GROUPS })
		expect(store.loaded).toBe(true)
	})
})
