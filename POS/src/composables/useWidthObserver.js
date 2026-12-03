import { onScopeDispose, watch } from "vue"

export function useWidthObserver(targetRef, onWidth, { isPaused = () => false } = {}) {
	let observer = null
	let current = null

	function report() {
		if (!current || isPaused()) return
		const width = current.offsetWidth
		if (Number.isFinite(width) && width > 0) onWidth(width)
	}

	const stopWatch = watch(
		targetRef,
		(el, prev) => {
			if (observer && prev) observer.unobserve(prev)
			current = el ?? null
			if (!current) return
			report()
			if (!observer && typeof globalThis.ResizeObserver === "function") {
				observer = new globalThis.ResizeObserver(() => report())
			}
			observer?.observe(current)
		},
		{ flush: "post", immediate: true },
	)

	function stop() {
		stopWatch()
		observer?.disconnect()
		observer = null
		current = null
	}

	onScopeDispose(stop)
	return { stop }
}
