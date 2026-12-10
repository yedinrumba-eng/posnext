// Spec 073l: what the cashier sees when the session died or the app did not paint.
// Rule: never lose a sale. With a cart or unsent invoices we only show a notice; we reload by
// ourselves only when nothing can be lost, there is network and the reload budget is not spent.
export const AUTO_RELOAD_KEY = "pos_auto_reloads"
export const AUTO_RELOAD_MAX = 2
export const AUTO_RELOAD_WINDOW_MS = 600000
export const BLANK_DELAY_MS = 3000
export const NOTICE_ID = "pos-recovery-notice"

const CONTROLS = "button, input, select, textarea, img, svg, canvas, video, iframe"

const NOTICE_STYLE =
	"position:fixed;top:0;left:0;right:0;z-index:2147483647;display:flex;gap:12px;align-items:center;padding:12px 16px;background:#fff7ed;color:#7c2d12;border-bottom:2px solid #ea580c;font:16px/1.4 system-ui,sans-serif"

export const BUTTON_STYLE =
	"min-height:44px;padding:8px 16px;border:2px solid #9a3412;border-radius:6px;background:#ea580c;color:#ffffff;font:600 16px/1.2 system-ui,sans-serif;cursor:pointer"

// true when a finished navigation means the recovery notice is no longer needed
export function noticeEndsOn(to, failure) {
	return !failure && (to?.name === "Login" || to?.name === "POSSale")
}

export function isBlank(el) {
	if (el === null || el === undefined) return true
	return el.textContent.trim() === "" && el.querySelector(CONTROLS) === null
}

// true when there is anything that a reload or a navigation could lose, or we cannot tell
export async function hasUnsentWork({ getCartItems, readQueue }) {
	try {
		const items = getCartItems()
		if (Array.isArray(items) && items.length > 0) return true
	} catch {
		return true
	}
	try {
		const rows = await readQueue()
		if (!Array.isArray(rows)) return true
		return rows.length > 0
	} catch {
		return true
	}
}

export function createRecovery({
	doc,
	isLoginRoute,
	goToLogin,
	getCartItems,
	readQueue,
	reload,
	getStorage,
	isOnline,
	t,
	isMounted = () => true,
	now = Date.now,
	blankDelayMs = BLANK_DELAY_MS,
}) {
	let pendingCheck = null

	const unsent = () => hasUnsentWork({ getCartItems, readQueue })

	function removeNotice() {
		const current = doc.getElementById(NOTICE_ID)
		if (current) current.remove()
	}

	function addButton(box, label, onClick) {
		const button = doc.createElement("button")
		button.type = "button"
		button.textContent = t(label)
		button.setAttribute("style", BUTTON_STYLE)
		button.addEventListener("click", onClick)
		box.appendChild(button)
	}

	function showNotice(kind) {
		removeNotice()
		const box = doc.createElement("div")
		box.id = NOTICE_ID
		box.setAttribute("role", "alert")
		box.setAttribute("data-kind", kind)
		box.setAttribute("style", NOTICE_STYLE)

		const text = doc.createElement("span")
		text.textContent = t(
			kind === "session" ? "Session expired, please login again" : "An error occurred",
		)
		box.appendChild(text)

		if (kind === "session") {
			addButton(box, "Sign in", () => {
				removeNotice()
				try {
					const result = goToLogin()
					if (result && typeof result.catch === "function") {
						result.catch(() => showNotice("session"))
					}
				} catch {
					showNotice("session")
				}
			})
		} else {
			addButton(box, "Reload page", () => {
				reload()
			})
			addButton(box, "Close", removeNotice)
		}
		doc.body.appendChild(box)
	}

	async function sessionExpired() {
		if (isLoginRoute()) return "noop"
		if (!(await unsent())) {
			removeNotice()
			try {
				await goToLogin()
				return "login"
			} catch {
				showNotice("session")
				return "notice"
			}
		}
		showNotice("session")
		return "notice"
	}

	// true and saved when a reload is still allowed in the window; any storage error = no budget
	function takeReloadSlot() {
		try {
			const storage = getStorage()
			const raw = storage.getItem(AUTO_RELOAD_KEY)
			let marks = []
			try {
				const parsed = JSON.parse(raw)
				if (Array.isArray(parsed)) marks = parsed
			} catch {
				marks = []
			}
			const current = now()
			const recent = marks.filter(
				(mark) => typeof mark === "number" && mark > current - AUTO_RELOAD_WINDOW_MS,
			)
			if (recent.length >= AUTO_RELOAD_MAX) return false
			recent.push(current)
			storage.setItem(AUTO_RELOAD_KEY, JSON.stringify(recent))
			return true
		} catch {
			return false
		}
	}

	async function evaluateBlank() {
		try {
			await new Promise((resolve) => setTimeout(resolve, blankDelayMs))
			if (!isBlank(doc.getElementById("app"))) return "ok"
			const safe = !(await unsent())
			if (safe && isOnline() && takeReloadSlot()) {
				reload()
				return "reload"
			}
			showNotice("error")
			return "notice"
		} catch {
			try {
				showNotice("error")
			} catch {
				// ignored on purpose: this runs inside error handlers, it must never throw
			}
			return "notice"
		}
	}

	function checkBlank(reason) {
		// before mount an empty #app is not a failure: a dying boot arrives as "boot" and a
		// hanging one is caught by the 20 s notice of index.html
		if (reason !== "boot" && isMounted() !== true) return Promise.resolve("waiting")
		if (pendingCheck) return pendingCheck
		pendingCheck = evaluateBlank().finally(() => {
			pendingCheck = null
		})
		return pendingCheck
	}

	return { sessionExpired, checkBlank, showNotice, removeNotice }
}
