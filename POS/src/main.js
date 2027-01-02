/**
 * POS Next - Application Entry Point
 *
 * Initialization sequence:
 * 1. Register PWA service worker
 * 2. Configure Vue app with plugins and global components
 * 3. Authenticate user and initialize CSRF token (in parallel)
 * 4. Preload bootstrap data for faster page rendering
 * 5. Register router and mount app
 */

import { createPinia, getActivePinia } from "pinia"
import { createApp } from "vue"

import App from "./App.vue"
import { session, sessionUser } from "./data/session"
import { userResource } from "./data/user"
import router from "./router"
import {
	createCSRFAwareRequest,
	ensureCSRFToken,
	getCSRFTokenFromCookie,
	onCSRFTokenRefresh,
} from "./utils/csrf"
import { logger } from "./utils/logger"
import { offlineWorker } from "./utils/offline/workerClient"
import { QUEUE_READ_TIMEOUT_MS, withTimeout } from "./utils/pinRegister"
import { createRecovery, noticeEndsOn } from "./utils/recovery"
import { endSession } from "./utils/sessionEnd"
import { createSessionGuard, probeSession } from "./utils/sessionGuard"
import translationPlugin from "./utils/translation"

import {
	Alert,
	Badge,
	Button,
	Dialog,
	ErrorMessage,
	FormControl,
	Input,
	TextInput,
	frappeRequest,
	pageMetaPlugin,
	resourcesPlugin,
	setConfig,
} from "frappe-ui"

import "./index.css"

const log = logger.create("Main")

// =============================================================================
// Session and blank-screen recovery (spec 073l)
// =============================================================================

let appMounted = false

const recovery = createRecovery({
	doc: document,
	isLoginRoute: () => router.currentRoute.value.name === "Login",
	goToLogin: async () => {
		endSession()
		userResource.reset()
		session.user = null
		await router.replace({ name: "Login" })
	},
	getCartItems: () => getActivePinia()?.state.value.posCart?.invoiceItems,
	readQueue: async () => {
		// db.js opens IndexedDB when imported, so it is only loaded when needed
		const { db } = await import("./utils/offline/db")
		return withTimeout(
			db.invoice_queue.filter((inv) => !inv.synced).toArray(),
			QUEUE_READ_TIMEOUT_MS,
		)
	},
	reload: () => window.location.reload(),
	getStorage: () => window.sessionStorage,
	isOnline: () => navigator.onLine !== false,
	t: (msg) => (typeof window.__ === "function" ? window.__(msg) : msg),
	isMounted: () => appMounted,
})

const sessionGuard = createSessionGuard({
	probe: () => probeSession(),
	isLoggedIn: () => session.isLoggedIn,
	onExpired: () => recovery.sessionExpired(),
})

window.addEventListener("unhandledrejection", () => {
	recovery.checkBlank("rejection")
})
window.addEventListener("vite:preloadError", () => {
	recovery.checkBlank("preload")
})

// =============================================================================
// PWA Service Worker Registration
// =============================================================================

if ("serviceWorker" in navigator) {
	window.addEventListener(
		"load",
		() => {
			import("virtual:pwa-register").then(({ registerSW }) => {
				registerSW({
					immediate: true,
					onNeedRefresh: () => log.info("New content available, reloading..."),
					onOfflineReady: () => log.info("App ready to work offline"),
					onRegistered: (reg) => log.info("Service Worker registered", reg),
					onRegisterError: (err) => log.error("Service Worker registration error", err),
				})
			})
		},
		{ passive: true },
	)
}

// =============================================================================
// Global Components (available in all templates without import)
// =============================================================================

const globalComponents = {
	Button,
	TextInput,
	Input,
	FormControl,
	ErrorMessage,
	Dialog,
	Alert,
	Badge,
}

// =============================================================================
// CSRF Token Management
// =============================================================================

/** Sync CSRF token to offline worker for authenticated API calls */
async function syncCSRFTokenToWorker() {
	if (window.csrf_token && typeof window.csrf_token === "string") {
		try {
			await offlineWorker.setCSRFToken(window.csrf_token)
			log.debug("CSRF token synced to worker")
		} catch (error) {
			log.warn("Failed to sync CSRF token to worker", error)
		}
	}
}

// =============================================================================
// Application Initialization
// =============================================================================

async function initializeApp() {
	const app = createApp(App)
	app.config.errorHandler = (err) => {
		console.error(err)
		recovery.checkBlank("vue")
	}
	const pinia = createPinia()

	// Keep worker in sync when CSRF token refreshes
	onCSRFTokenRefresh((newToken) => {
		offlineWorker.setCSRFToken(newToken).catch((error) => {
			log.warn("Failed to sync refreshed CSRF token to worker", error)
		})
	})

	// Enable automatic CSRF token refresh on 401/403 errors
	const csrfAwareFrappeRequest = createCSRFAwareRequest(frappeRequest, {
		onAuthError: () => {
			sessionGuard.suspect("api")
		},
	})
	setConfig("resourceFetcher", csrfAwareFrappeRequest)

	// Register plugins
	app.use(pinia)
	app.use(resourcesPlugin)
	app.use(pageMetaPlugin)
	app.use(translationPlugin)

	// Register global components
	for (const key in globalComponents) {
		app.component(key, globalComponents[key])
	}

	// Disable double-tap zoom on mobile for faster touch response
	app.directive("touch-action", {
		mounted: (el) => (el.style.touchAction = "manipulation"),
	})

	// -------------------------------------------------------------------------
	// Authentication (CSRF + User fetched in parallel for faster startup)
	// -------------------------------------------------------------------------

	const csrfPromise = (async () => {
		const existingToken = getCSRFTokenFromCookie()
		if (existingToken) {
			log.debug("CSRF token found in cookie")
			await syncCSRFTokenToWorker()
			return true
		}

		log.debug("Fetching CSRF token...")
		try {
			await ensureCSRFToken({ silent: true })
			await syncCSRFTokenToWorker()
			return true
		} catch {
			log.debug("CSRF fetch failed, will retry on first API call")
			return false
		}
	})()

	const userPromise = (async () => {
		try {
			// frappe-ui rethrows in resources.js:173 and `await userResource.promise` already handles it
			if (!userResource.loading) userResource.fetch().catch(() => {})
			await userResource.promise
			return sessionUser()
		} catch (error) {
			log.debug("User not logged in", error?.message || "No session")
			return null
		}
	})()

	const [, user] = await Promise.all([csrfPromise, userPromise])
	session.user = user
	log.info(`User authenticated: ${session.user}`)

	// -------------------------------------------------------------------------
	// Bootstrap Preload (non-blocking, improves perceived performance)
	// -------------------------------------------------------------------------

	if (user) {
		import("./stores/bootstrap")
			.then(({ useBootstrapStore }) => {
				useBootstrapStore().loadInitialData().catch((error) => {
					log.debug("Bootstrap preload failed (non-critical)", error)
				})
			})
			.catch(() => {})
	}

	// -------------------------------------------------------------------------
	// Mount Application
	// -------------------------------------------------------------------------

	log.debug("Registering router, auth state:", session.isLoggedIn)
	router.onError(() => {
		recovery.checkBlank("router")
	})
	router.afterEach((to, _from, failure) => {
		if (noticeEndsOn(to, failure)) recovery.removeNotice()
	})
	app.use(router)
	app.mount("#app")
	appMounted = true

	router.isReady().then(
		() => recovery.checkBlank("mounted"),
		() => recovery.checkBlank("router"),
	)
	document.addEventListener("visibilitychange", () => {
		if (document.visibilityState === "visible") {
			sessionGuard.suspect("visible")
		}
	})

	// -------------------------------------------------------------------------
	// Scheduled CSRF Token Refresh (every 30 minutes)
	// -------------------------------------------------------------------------

	setInterval(
		async () => {
			log.debug("Scheduled CSRF token refresh")
			const refreshed = await ensureCSRFToken({ forceRefresh: true, silent: true })
			if (refreshed === false) sessionGuard.suspect("csrf-timer")
			await syncCSRFTokenToWorker()
		},
		30 * 60 * 1000,
	)
}

initializeApp().catch(() => {
	recovery.checkBlank("boot")
})
