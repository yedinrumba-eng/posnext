<template>
	<section class="mx-auto flex w-full max-w-sm flex-col gap-4 p-4 text-center">
		<!-- Register locked: no list, no keypad -->
		<div v-if="outcome?.kind === 'device_locked'" class="flex flex-col gap-4">
			<p role="alert" class="rounded-lg bg-red-50 p-3 text-sm text-red-700">
				{{ pinMessage(outcome, __) }}
			</p>
			<button
				type="button"
				class="rounded-lg bg-gray-900 px-4 py-3 text-base font-semibold text-white"
				@click="emit('reprobe')"
			>
				{{ __("Try again") }}
			</button>
		</div>

		<!-- Cashier list -->
		<div v-else-if="selected === null" class="flex flex-col gap-3">
			<h2 class="text-xl font-semibold text-gray-900">{{ __("Choose your name") }}</h2>
			<p v-if="device !== ''" class="text-sm text-gray-500">
				{{ __("Register: {0}", { 0: device }) }}
			</p>
			<button
				v-for="cashier in cashiers"
				:key="cashier.id"
				type="button"
				:data-cashier-id="cashier.id"
				class="rounded-lg border border-gray-300 bg-white px-4 py-4 text-lg font-medium text-gray-900 active:bg-gray-100"
				@click="choose(cashier)"
			>
				{{ cashier.name }}
			</button>
			<p v-if="cashiers.length === 0" class="text-sm text-gray-600">
				{{ __("No cashiers can use a PIN on this register. Ask the owner.") }}
			</p>
			<p v-if="outcome" role="alert" class="rounded-lg bg-red-50 p-3 text-sm text-red-700">
				{{ pinMessage(outcome, __) }}
			</p>
			<button
				v-if="outcome?.kind === 'session_active'"
				type="button"
				class="rounded-lg bg-gray-900 px-4 py-3 text-base font-semibold text-white"
				@click="reloadPage"
			>
				{{ __("Reload page") }}
			</button>
			<a :href="OWNER_LOGIN_URL" class="text-sm text-blue-700 underline">
				{{ __("Owner sign-in") }}
			</a>
		</div>

		<!-- Keypad -->
		<div v-else class="flex flex-col gap-4">
			<h2 class="text-xl font-semibold text-gray-900">{{ selected.name }}</h2>
			<p class="text-sm text-gray-600">{{ __("Enter your PIN") }}</p>
			<div class="flex justify-center gap-3">
				<span
					v-for="n in PIN_LENGTH"
					:key="n"
					data-dot
					:data-dot-filled="n <= digits.length ? '' : undefined"
					:aria-label="__('{0} of 6 digits entered', { 0: String(digits.length) })"
					class="h-4 w-4 rounded-full border-2 border-gray-400"
					:class="n <= digits.length ? 'bg-gray-900' : 'bg-white'"
				/>
			</div>
			<p v-if="busy" class="text-sm text-gray-600">{{ __("Signing in...") }}</p>
			<p v-if="outcome" role="alert" class="rounded-lg bg-red-50 p-3 text-sm text-red-700">
				{{ pinMessage(outcome, __) }}
			</p>
			<button
				v-if="outcome?.kind === 'session_active'"
				type="button"
				class="rounded-lg bg-gray-900 px-4 py-3 text-base font-semibold text-white"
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
					class="rounded-lg border border-gray-300 bg-white py-4 text-xl font-semibold text-gray-900 active:bg-gray-100 disabled:opacity-50"
					@click="press(key)"
				>
					<template v-if="key === 'clear'">{{ __("Clear PIN") }}</template>
					<template v-else-if="key === 'back'">&larr;</template>
					<template v-else>{{ key }}</template>
				</button>
			</div>
			<button
				type="button"
				:disabled="busy"
				class="text-sm text-blue-700 underline disabled:opacity-50"
				@click="backToList"
			>
				{{ __("Back to the list") }}
			</button>
		</div>
	</section>
</template>

<script setup>
import { pinSignedIn } from "@/data/session"
import {
	OWNER_LOGIN_URL,
	PIN_LENGTH,
	PIN_LOGIN_URL,
	nextPinDigits,
	pinMessage,
	postPin,
} from "@/utils/pinLogin"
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
		const result = await postPin(PIN_LOGIN_URL, {
			cashier: selected.value.id,
			pin_secret: secret,
		})
		switch (result.kind) {
			case "ok": {
				const user = await pinSignedIn()
				if (!user) outcome.value = { kind: "server_error" }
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
