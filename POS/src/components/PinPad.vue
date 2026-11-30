<template>
	<section class="pinpad mx-auto flex w-full max-w-sm flex-col gap-4 p-4 text-center">
		<!-- Register locked: no list, no keypad -->
		<div v-if="outcome?.kind === 'device_locked'" class="flex flex-col gap-4">
			<p role="alert" class="pinpad__alert rounded-lg p-3 text-sm">
				{{ pinMessage(outcome, __) }}
			</p>
			<button
				type="button"
				class="pinpad__key rounded-lg px-4 py-3 text-base font-semibold"
				@click="emit('reprobe')"
			>
				{{ __("Try again") }}
			</button>
			<a :href="OWNER_LOGIN_URL" class="pinpad__link text-sm">
				{{ __("Owner sign-in") }}
			</a>
		</div>

		<!-- Cashier list -->
		<div v-else-if="selected === null" class="flex flex-col gap-3">
			<h2 class="text-xl font-semibold">{{ __("Choose your name") }}</h2>
			<p v-if="device !== ''" class="pinpad__muted text-sm">
				{{ __("Register: {0}", { 0: device }) }}
			</p>
			<button
				v-for="cashier in cashiers"
				:key="cashier.id"
				type="button"
				:data-cashier-id="cashier.id"
				class="pinpad__key rounded-lg px-4 py-4 text-lg font-medium"
				@click="choose(cashier)"
			>
				{{ cashier.name }}
			</button>
			<p v-if="cashiers.length === 0" class="pinpad__muted text-sm">
				{{ __("No cashiers can use a PIN on this register. Ask the owner.") }}
			</p>
			<p v-if="outcome" role="alert" class="pinpad__alert rounded-lg p-3 text-sm">
				{{ pinMessage(outcome, __) }}
			</p>
			<button
				v-if="outcome?.kind === 'session_active'"
				type="button"
				class="pinpad__key rounded-lg px-4 py-3 text-base font-semibold"
				@click="reloadPage"
			>
				{{ __("Reload page") }}
			</button>
			<a :href="OWNER_LOGIN_URL" class="pinpad__link text-sm">
				{{ __("Owner sign-in") }}
			</a>
		</div>

		<!-- Keypad -->
		<div v-else class="flex flex-col gap-4">
			<h2 class="text-xl font-semibold">{{ selected.name }}</h2>
			<p class="pinpad__muted text-sm">{{ __("Enter your PIN") }}</p>
			<div class="flex justify-center gap-3">
				<span
					v-for="n in PIN_LENGTH"
					:key="n"
					data-dot
					:data-dot-filled="n <= digits.length ? '' : undefined"
					:aria-label="__('{0} of 6 digits entered', { 0: String(digits.length) })"
					class="pinpad__dot h-4 w-4 rounded-full"
				/>
			</div>
			<p v-if="busy" class="pinpad__muted text-sm">{{ __("Signing in...") }}</p>
			<p v-if="outcome" role="alert" class="pinpad__alert rounded-lg p-3 text-sm">
				{{ pinMessage(outcome, __) }}
			</p>
			<button
				v-if="outcome?.kind === 'session_active'"
				type="button"
				class="pinpad__key rounded-lg px-4 py-3 text-base font-semibold"
				@click="reloadPage"
			>
				{{ __("Reload page") }}
			</button>
			<div class="grid grid-cols-3 gap-3">
				<button
					v-for="key in KEYS"
					:key="key"
					type="button"
					:data-key="key"
					:disabled="busy"
					:aria-label="key === 'back' ? __('Delete last digit') : undefined"
					class="pinpad__key rounded-lg py-4 text-xl font-semibold"
					@click="press(key)"
				>
					<template v-if="key === 'clear'">{{ __("Clear PIN") }}</template>
					<template v-else-if="key === 'back'">&larr;</template>
					<template v-else>{{ key }}</template>
				</button>
			</div>
			<button type="button" :disabled="busy" class="pinpad__link text-sm" @click="backToList">
				{{ __("Back to the list") }}
			</button>
		</div>
	</section>
</template>

<script setup>
import { pinSignedIn, sessionUser } from "@/data/session"
import {
	OWNER_LOGIN_URL,
	PIN_LENGTH,
	PIN_LOGIN_URL,
	PIN_TIMEOUT_MS,
	nextPinDigits,
	pinMessage,
	postPin,
} from "@/utils/pinLogin"
import { withTimeout, writeLastActivity } from "@/utils/pinRegister"
import { onBeforeUnmount, ref } from "vue"

const props = defineProps({
	device: { type: String, default: "" },
	cashiers: { type: Array, default: () => [] },
	initialOutcome: { type: Object, default: null },
})
const emit = defineEmits(["fallback", "reprobe"])

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "clear", "0", "back"]

const selected = ref(null)
const digits = ref("")
const busy = ref(false)
const outcome = ref(props.initialOutcome)

function choose(cashier) {
	selected.value = { id: cashier.id, name: cashier.name }
	digits.value = ""
	outcome.value = null
}

function backToList() {
	selected.value = null
	digits.value = ""
	outcome.value = null
}

function reloadPage() {
	window.location.reload()
}

function press(key) {
	if (busy.value) return
	outcome.value = null
	digits.value = nextPinDigits(digits.value, key)
	if (digits.value.length === PIN_LENGTH) submit()
}

async function submit() {
	const secret = digits.value
	digits.value = ""
	busy.value = true
	try {
		const before = sessionUser()
		const result = await postPin(PIN_LOGIN_URL, {
			cashier: selected.value.id,
			pin_secret: secret,
		})
		switch (result.kind) {
			case "ok": {
				writeLastActivity(Date.now())
				let user = null
				try {
					user = await withTimeout(pinSignedIn(), PIN_TIMEOUT_MS)
				} catch {
					user = null
				}
				if (!user) outcome.value = { kind: "session_active" }
				break
			}
			case "cashier_locked":
			case "not_allowed":
				selected.value = null
				outcome.value = result
				break
			case "disabled":
			case "device_invalid":
				emit("fallback", result)
				break
			case "offline":
			case "server_error": {
				let user = null
				try {
					if (!before) {
						writeLastActivity(Date.now())
						user = await withTimeout(pinSignedIn(), PIN_TIMEOUT_MS)
					}
				} catch {
					user = null
				}
				if (before) outcome.value = { kind: "session_active" }
				else if (!user) outcome.value = result
				break
			}
			default:
				outcome.value = result
		}
	} finally {
		busy.value = false
	}
}

onBeforeUnmount(() => {
	digits.value = ""
})
</script>

<style scoped>
.pinpad {
	color: var(--korvex-text, #f4f6fd);
}
.pinpad__muted {
	color: var(--korvex-muted, #a8b0cf);
}
.pinpad__key {
	background: var(--korvex-text, #f4f6fd);
	color: #111522;
	border: 1px solid rgba(168, 176, 207, 0.2);
}
.pinpad__key:disabled,
.pinpad__link:disabled {
	opacity: 0.64;
	cursor: not-allowed;
}
.pinpad__link {
	color: var(--korvex-text, #f4f6fd);
	text-decoration: underline;
}
.pinpad__alert {
	border: 1px solid rgba(255, 107, 111, 0.32);
	background: rgba(255, 107, 111, 0.1);
	color: #ffc7c9;
}
.pinpad__dot {
	border: 2px solid var(--korvex-muted, #a8b0cf);
}
.pinpad__dot[data-dot-filled] {
	background: var(--korvex-text, #f4f6fd);
}
</style>
