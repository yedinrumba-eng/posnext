export const PRINT_LOAD_TIMEOUT_MS = 15000
export const PRINT_REMOVE_FALLBACK_MS = 60000

// key -> promise of the frame still on screen (double tap guard)
const inflight = new Map()

/**
 * Print a server print view through a hidden iframe, with no extra window.
 * The URL must NOT ask the server to print: this function calls print() once, after load.
 * @param {string} url - Same-origin print view URL
 * @param {string} key - Identity of the print job (the invoice name)
 * @param {Document} doc - Document to attach the frame to
 * @returns {Promise<true>} Resolves once print() was called; rejects if nothing was printed
 */
export function printViaIframe(url, key, doc = globalThis.document) {
	if (inflight.has(key)) {
		return inflight.get(key)
	}

	const frame = doc.createElement("iframe")
	frame.setAttribute("data-print-frame", key)
	frame.setAttribute("aria-hidden", "true")
	frame.setAttribute("tabindex", "-1")
	frame.style.cssText =
		"position:fixed;right:0;bottom:0;width:0;height:0;border:0"

	let settled = false
	let cleaned = false
	let loadTimer = null
	let removeTimer = null

	function cleanup() {
		if (cleaned) return
		cleaned = true
		clearTimeout(loadTimer)
		clearTimeout(removeTimer)
		inflight.delete(key)
		frame.remove()
	}

	const promise = new Promise((resolve, reject) => {
		function onLoad() {
			if (settled) return
			clearTimeout(loadTimer)
			if (!frame.contentDocument?.querySelector(".print-format")) {
				settled = true
				cleanup()
				reject(new Error("Print view did not render"))
				return
			}
			frame.contentWindow.addEventListener("afterprint", cleanup, {
				once: true,
			})
			removeTimer = setTimeout(cleanup, PRINT_REMOVE_FALLBACK_MS)
			try {
				frame.contentWindow.print()
			} catch (error) {
				settled = true
				cleanup()
				reject(error)
				return
			}
			settled = true
			resolve(true)
		}

		frame.addEventListener("load", onLoad, { once: true })
		frame.src = url
		doc.body.appendChild(frame)
		loadTimer = setTimeout(() => {
			if (settled) return
			settled = true
			cleanup()
			reject(new Error("Print view timed out"))
		}, PRINT_LOAD_TIMEOUT_MS)
	})

	inflight.set(key, promise)
	return promise
}
