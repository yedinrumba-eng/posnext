import { reactive, watch } from "vue"
import { scanMatchesItem } from "@/utils/scanMatch"

export const SCAN_TIMEOUT_MS = 5000

// Runs `call` with a time limit. Resolves { ok, value }; an answer that comes after the limit is dropped.
function limited(call) {
	return new Promise((resolve) => {
		const timer = setTimeout(() => resolve({ ok: false }), SCAN_TIMEOUT_MS)
		const done = (result) => {
			clearTimeout(timer)
			resolve(result)
		}
		try {
			Promise.resolve(call()).then(
				(value) => done({ ok: true, value }),
				() => done({ ok: false }),
			)
		} catch {
			done({ ok: false })
		}
	})
}

/**
 * Scanned codes are searched one at a time, in order. The ones that do not enter the cart
 * are written in `notices` until the cashier dismisses them (spec 073g).
 */
export function createScanQueue({ search, searchCache, add, quantity, isBlocked }) {
	// Plain array of { code, autoAdd, touches }; the first entry is the one being processed.
	let entries = []
	let generation = 0
	let running = false
	let releaseWait = null

	const state = reactive({
		pending: 0,
		holds: 0,
		notices: [],
		hold,
		enqueue,
		touched,
		clear,
		dismiss,
	})

	function notify(text) {
		state.notices.push(text)
	}

	async function find(code) {
		const direct = await limited(() => search(code))
		if (direct.ok && direct.value) return direct.value
		const cached = await limited(() => searchCache(code))
		if (!cached.ok || !Array.isArray(cached.value)) return null
		const matches = cached.value.filter((item) => scanMatchesItem(code, item))
		return matches.length === 1 ? matches[0] : null
	}

	function waitUntilOpen() {
		return new Promise((resolve) => {
			const stop = watch(
				() => isBlocked() || state.holds > 0,
				(blocked) => {
					if (!blocked) release()
				},
				{ flush: "sync" },
			)
			function release() {
				stop()
				releaseWait = null
				resolve()
			}
			releaseWait = release
		})
	}

	async function process(entry, gen) {
		const item = await find(entry.code)
		if (gen !== generation) return
		if (!item) {
			notify(__("Item Not Found: No item found with barcode: {0}", [entry.code]))
			return
		}
		while (isBlocked() || state.holds > 0) {
			await waitUntilOpen()
			if (gen !== generation) return
		}
		const touch = entry.touches.find((t) => !t.used && t.itemCode === item.item_code)
		if (touch) {
			touch.used = true
			notify(__("{0} was already added by touch. The scan did not add it again.", [item.item_name]))
			return
		}
		const before = quantity(item.item_code)
		let failed = false
		try {
			add(item, entry.autoAdd)
		} catch {
			failed = true
		}
		if (failed || (!isBlocked() && quantity(item.item_code) <= before)) {
			notify(__("Not added to the cart: {0}", [entry.code]))
		}
	}

	async function run() {
		if (running) return
		running = true
		const gen = generation
		while (gen === generation && entries.length) {
			const entry = entries[0]
			try {
				await process(entry, gen)
			} catch {
				if (gen === generation) notify(__("Not added to the cart: {0}", [entry.code]))
			}
			if (gen !== generation) return
			entries.shift()
			state.pending = entries.length
		}
		if (gen === generation) running = false
	}

	// Keeps the queue from adding while a sale is on its way; the returned function lets go only once.
	function hold() {
		state.holds += 1
		let released = false
		return () => {
			if (released) return
			released = true
			state.holds -= 1
		}
	}

	function enqueue(code, autoAdd) {
		entries.push({ code, autoAdd: Boolean(autoAdd), touches: [] })
		state.pending = entries.length
		run()
	}

	function touched(touch) {
		for (const entry of entries) entry.touches.push(touch)
	}

	function clear() {
		generation += 1
		const dropped = entries
		entries = []
		running = false
		state.pending = 0
		for (const entry of dropped) notify(__("Not added to the cart: {0}", [entry.code]))
		if (releaseWait) releaseWait()
	}

	function dismiss() {
		state.notices.length = 0
	}

	return state
}
