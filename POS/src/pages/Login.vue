<template>
	<main class="korvex-login">
		<div class="korvex-login__scene" aria-hidden="true">
			<span class="korvex-login__halo korvex-login__halo--blue" />
			<span class="korvex-login__halo korvex-login__halo--cyan" />
			<span class="korvex-login__halo korvex-login__halo--green" />
			<span class="korvex-login__orbit korvex-login__orbit--outer" />
			<span class="korvex-login__orbit korvex-login__orbit--middle" />
			<span class="korvex-login__orbit korvex-login__orbit--inner" />
			<span class="korvex-login__star korvex-login__star--one" />
			<span class="korvex-login__star korvex-login__star--two" />
			<span class="korvex-login__star korvex-login__star--three" />
		</div>

		<section class="korvex-login__card" aria-labelledby="login-title">
			<header class="korvex-login__brand">
				<img
					class="korvex-login__brand-mark"
					src="../assets/korvexcio-mark.svg"
					alt=""
					aria-hidden="true"
				/>
				<div class="korvex-login__brand-copy">
					<h1>KORVEXCIO</h1>
					<span>{{ __("Point of sale") }}</span>
				</div>
			</header>

			<div class="korvex-login__intro">
				<h2 id="login-title">{{ __("Sign in") }}</h2>
				<p>{{ __("Sign in to your register to continue.") }}</p>
			</div>

			<PinPad
				v-if="pinState.mode === 'keypad'"
				:key="pinState.key"
				:device="pinState.device"
				:cashiers="pinState.cashiers"
				:initial-outcome="pinState.outcome"
				@fallback="onPinFallback"
				@reprobe="probePin"
			/>

			<form v-if="pinState.mode !== 'keypad'" class="korvex-login__form" @submit.prevent="submit">
				<div v-if="pinState.notice" class="korvex-login__notice">
					<p role="status">{{ pinMessage(pinState.notice, __) }}</p>
					<button type="button" class="korvex-login__retry" @click="probePin()">{{ __("Try PIN again") }}</button>
				</div>

				<div v-if="session.login.error" class="korvex-login__error" role="alert">
					<FeatherIcon name="alert-circle" aria-hidden="true" :stroke-width="2" />
					<div>
						<strong>{{ __("We couldn't sign you in") }}</strong>
						<p>{{ session.login.error.messages.join("\n") }}</p>
					</div>
				</div>

				<div class="korvex-login__field">
					<label for="korvex-login-email">{{ __("Username or email") }}</label>
					<input
						id="korvex-login-email"
						v-model="loginForm.email"
						required
						autocomplete="username"
						name="email"
						type="text"
						:placeholder="__('Enter your username or email')"
						:disabled="session.login.loading"
					/>
				</div>

				<div class="korvex-login__field">
					<label for="korvex-login-password">{{ __("Password") }}</label>
					<span class="korvex-login__password">
						<input
							id="korvex-login-password"
							v-model="loginForm.password"
							required
							autocomplete="current-password"
							name="password"
							:type="showPassword ? 'text' : 'password'"
							:placeholder="__('Enter your password')"
							:disabled="session.login.loading"
						/>
						<button
							type="button"
							class="korvex-login__password-toggle"
							:disabled="session.login.loading"
							:aria-label="showPassword ? __('Hide password') : __('Show password')"
							@click="showPassword = !showPassword"
						>
							<FeatherIcon :name="showPassword ? 'eye-off' : 'eye'" aria-hidden="true" :stroke-width="2" />
						</button>
					</span>
				</div>

				<button
					type="submit"
					class="korvex-login__submit"
					:disabled="session.login.loading"
				>
					<span v-if="session.login.loading" class="korvex-login__spinner" aria-hidden="true" />
					{{ session.login.loading ? __("Signing in...") : __("Sign in") }}
				</button>
			</form>

			<footer>{{ __("Authorized staff only.") }}</footer>
		</section>

		<ShiftOpeningDialog
			v-model="showShiftDialog"
			@shift-opened="handleShiftOpened"
			@dialog-closed="handleDialogClosed"
		/>
	</main>
</template>

<script setup>
import { usePOSCartStore } from "@/stores/posCart"
import { usePOSUIStore } from "@/stores/posUI"
import { FeatherIcon } from "frappe-ui"
import { onBeforeUnmount, onMounted, reactive, ref, watch } from "vue"
import { useRouter } from "vue-router"
import PinPad from "../components/PinPad.vue"
import ShiftOpeningDialog from "../components/ShiftOpeningDialog.vue"
import { useShift } from "../composables/useShift"
import { session } from "../data/session"
import { ensureCSRFToken } from "../utils/csrf"
import { offlineWorker } from "../utils/offline/workerClient"
import { PIN_CASHIERS_URL, pinMessage, postPin } from "../utils/pinLogin"
import { rememberPinRegister, writeLastActivity } from "../utils/pinRegister"

const router = useRouter()
const { shiftState } = useShift()
const cartStore = usePOSCartStore()
const uiStore = usePOSUIStore()

const loginForm = reactive({
	email: "",
	password: "",
})

const showShiftDialog = ref(false)
const showPassword = ref(false)

const pinState = reactive({
	mode: "password",
	device: "",
	cashiers: [],
	outcome: null,
	notice: null,
	key: 0,
	probing: false,
})

// Reset state when login page mounts
onMounted(() => {
	// Clear login form
	loginForm.email = ""
	loginForm.password = ""
	showPassword.value = false

	// Clear any login errors
	if (session.login.error) {
		session.login.reset()
	}

	// Only clear state if user is NOT logged in
	// If user is already logged in (e.g., after successful login), don't clear their session
	if (!session.isLoggedIn) {
		showShiftDialog.value = false
		cartStore.clearCart()
		uiStore.resetAllDialogs()

		// Clear any stale shift state
		shiftState.value = {
			pos_opening_shift: null,
			pos_profile: null,
			company: null,
			isOpen: false,
		}
		localStorage.removeItem("pos_shift_data")
		probePin()
	}

	window.addEventListener("online", onBackOnline)
})

onBeforeUnmount(() => {
	window.removeEventListener("online", onBackOnline)
})

function onBackOnline() {
	if (pinState.notice?.kind === "offline") {
		probePin()
	}
}

async function probePin() {
	if (pinState.probing) return
	pinState.probing = true
	try {
		const outcome = await postPin(PIN_CASHIERS_URL, {})
		rememberPinRegister(outcome.kind)
		if (outcome.kind === "ok") {
			pinState.mode = "keypad"
			pinState.device = outcome.device
			pinState.cashiers = outcome.cashiers
			pinState.outcome = null
			pinState.notice = null
		} else if (outcome.kind === "device_locked") {
			pinState.mode = "keypad"
			pinState.cashiers = []
			pinState.outcome = outcome
		} else if (outcome.kind === "disabled" || outcome.kind === "device_invalid") {
			pinState.mode = "password"
			pinState.notice = null
		} else {
			pinState.mode = "password"
			pinState.notice = outcome
		}
	} finally {
		pinState.key += 1
		pinState.probing = false
	}
}

function onPinFallback(outcome) {
	pinState.mode = "password"
	pinState.notice = outcome?.kind === "device_invalid" ? outcome : null
}

function submit() {
	if (!loginForm.email || !loginForm.password) {
		return
	}

	session.login.submit({
		email: loginForm.email.trim(),
		password: loginForm.password,
	})
}

// Watch for successful login
watch(
	() => session.isLoggedIn,
	async (isLoggedIn) => {
		if (isLoggedIn) {
			writeLastActivity(Date.now())
			// Initialize CSRF token after successful login
			try {
				console.log("User logged in, initializing CSRF token...")
				await ensureCSRFToken()

				// Sync CSRF token to worker for background API calls
				if (window.csrf_token) {
					await offlineWorker.setCSRFToken(window.csrf_token)
				}
			} catch (error) {
				console.error("Failed to initialize CSRF token after login:", error)
			}

			// Show shift opening dialog after successful login
			showShiftDialog.value = true
		}
	},
)

// Watch for dialog being closed via X button (v-model update)
// When user closes dialog without action, navigate to POSSale
watch(showShiftDialog, (isOpen, wasOpen) => {
	// Only navigate if dialog was open and is now closed, and user is logged in
	if (wasOpen === true && isOpen === false && session.isLoggedIn) {
		router.push({ name: "POSSale" })
	}
})

function handleShiftOpened() {
	// Navigate to POS sale after shift is opened
	router.push({ name: "POSSale" })
}

function handleDialogClosed({ reason }) {
	// Navigate to /pos when dialog is cancelled or resumed
	// "cancelled" means user closed dialog without action
	// "resumed" means user chose to resume existing shift
	// In both cases, navigate to POSSale (existing shift will be active)
	if (reason === "cancelled" || reason === "resumed") {
		router.push({ name: "POSSale" })
	}
}

// Clear error when user starts typing
watch([() => loginForm.email, () => loginForm.password], () => {
	if (session.login.error) {
		session.login.reset()
	}
})
</script>

<style scoped src="../styles/login-scene.css"></style>
<style scoped src="../styles/login.css"></style>
