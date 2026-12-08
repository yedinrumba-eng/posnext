import { useDialogState } from "@/composables/useDialogState"

// Spec 073h: a barcode scanner types digits and Enter like a keyboard. This catches them on the
// window, wherever the focus is, and hands the whole code to the scan queue once.
export const SCAN_GAP_MS = 250
export const SCAN_BURST_GAP_MS = 100
export const SCAN_BURST_MIN = 4
export const SCAN_RECENT_MS = 1000

const FIELD = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])'
const WINDOW = '.fixed.inset-0, [role="dialog"][data-state="open"]'
const IGNORED_KEYS = ["Shift", "CapsLock", "NumLock"]

const { isAnyDialogOpen } = useDialogState()

// A window is anything that covers the whole screen; a toast, a menu or the install banner is not.
export function isWindowOpen() {
	return isAnyDialogOpen.value === true || document.querySelector(WINDOW) !== null
}

export function createScanCatcher({
	searchInput,
	emptySearchBox,
	isWindowOpen: windowOpen,
	enqueue,
	notAdded,
	now = () => performance.now(),
}) {
	// Run of digits: { code, last, maxGap, lastAt, inSearch, inOut }; a dirty run is { dirty: true, last }.
	let run = null
	let lastEnter = null

	function placeOf(event) {
		const target = event.target
		if (target === searchInput()) return "search"
		if (target && typeof target.closest === "function" && target.closest(FIELD)) return "field"
		return "out"
	}

	const isBurst = (r, extraGap = 0) =>
		(r.code.length >= SCAN_BURST_MIN && Math.max(r.maxGap, extraGap) <= SCAN_BURST_GAP_MS) ||
		(r.inSearch && r.inOut)

	function isLive(r) {
		if (r.inOut) return true
		const box = searchInput()
		return Boolean(box) && typeof box.value === "string" && box.value.endsWith(r.code)
	}

	// Lets go of the run when another key arrives; a live burst that was not entered is shown, not lost.
	function release(place) {
		const r = run
		run = null
		if (!r || r.dirty) return
		if (!isBurst(r) || !isLive(r)) return
		if (!r.inOut && place === "search") return
		notAdded(r.code)
		if (r.inSearch) emptySearchBox()
	}

	function block(event) {
		event.preventDefault()
		event.stopPropagation()
		lastEnter = event.timeStamp
	}

	function onDigit(event, place) {
		if (run && run.dirty) {
			run.last = event.timeStamp
			return
		}
		if (!run) {
			run = { code: "", last: event.timeStamp, maxGap: 0, lastAt: 0, inSearch: false, inOut: false }
		}
		run.maxGap = Math.max(run.maxGap, event.timeStamp - run.last)
		if (place === "out" && !run.inOut && run.inSearch) emptySearchBox()
		run.code += event.key
		run.last = event.timeStamp
		run.lastAt = now()
		if (place === "search") run.inSearch = true
		else run.inOut = true
	}

	function onEnter(event, place) {
		const r = run
		run = null
		if (!r || r.dirty) {
			if (place === "out" && lastEnter !== null && event.timeStamp - lastEnter <= SCAN_GAP_MS) block(event)
			return
		}
		if (place === "search" && !r.inOut) {
			lastEnter = event.timeStamp
			return
		}
		if (windowOpen()) {
			if (!isBurst(r, event.timeStamp - r.last)) return
			block(event)
			if (isLive(r)) {
				notAdded(r.code)
				if (r.inSearch) emptySearchBox()
			}
			return
		}
		block(event)
		if (!isLive(r)) return
		if (r.inSearch) emptySearchBox()
		enqueue(r.code)
	}

	function onKeydown(event) {
		const isDigit = /^[0-9]$/.test(event.key)
		if (event.isComposing || event.keyCode === 229) return
		if (event.ctrlKey || event.altKey || event.metaKey) return
		if (IGNORED_KEYS.includes(event.key)) return
		if (isDigit && event.repeat) return

		const place = placeOf(event)
		if (run && event.timeStamp - run.last > SCAN_GAP_MS) release(place)
		if (place === "field") {
			release(place)
			return
		}
		if (isDigit) {
			onDigit(event, place)
			return
		}
		if (event.key !== "Enter") {
			release(place)
			run = { dirty: true, last: event.timeStamp }
			return
		}
		onEnter(event, place)
	}

	// True while a code is still being typed; a burst left behind is shown and dropped.
	function unfinished() {
		if (!run || run.dirty || !isLive(run)) return false
		if (now() - run.lastAt <= SCAN_RECENT_MS) return true
		const r = run
		run = null
		if (!isBurst(r)) return false
		notAdded(r.code)
		if (r.inSearch) emptySearchBox()
		return true
	}

	return { onKeydown, unfinished }
}
