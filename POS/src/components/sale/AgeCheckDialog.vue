<template>
	<Dialog v-model="isOpen" :options="{ title, size: 'md' }" :disable-outside-click-to-close="true">
		<!-- Only the title: the X of the default header would take the focus when it opens -->
		<template #body-header>
			<h3 class="mb-4 text-2xl font-semibold text-gray-900">{{ title }}</h3>
		</template>
		<template #body-content>
			<!-- A scanner ends with Enter and a keyboard presses with space: only a touch answers -->
			<div class="space-y-3" @keydown="stopKeys" @keyup="stopKeys">
				<p class="text-base text-gray-700">
					{{ __("This sale has products for customers {0} or older. Ask for ID even if the customer looks older.", [minimumAge]) }}
				</p>
				<ul class="max-h-24 overflow-y-auto rounded-lg bg-gray-50 px-3 py-2 text-base font-medium text-gray-900">
					<li v-for="(line, index) in items" :key="index">{{ itemLabel(line.item_name) }}</li>
				</ul>
				<button
					type="button"
					tabindex="-1"
					data-test="age-confirm"
					class="w-full min-h-[64px] rounded-lg bg-blue-600 px-3 text-lg font-semibold text-white disabled:opacity-50"
					:disabled="answered"
					@click="answer($event, 'confirm')"
				>
					{{ __("I saw the ID, {0}+", [minimumAge]) }}
				</button>
				<button
					type="button"
					tabindex="-1"
					data-test="age-remove"
					class="w-full min-h-[64px] rounded-lg border border-gray-300 bg-white px-3 text-lg font-medium text-gray-800 disabled:opacity-50"
					:disabled="answered"
					@click="answer($event, 'remove')"
				>
					{{ appOrder ? __("No ID: do not charge") : __("No ID: remove the alcohol") }}
				</button>
			</div>
		</template>
	</Dialog>
</template>

<script setup>
import { itemLabel } from "@/utils/itemLabel"
import { Dialog } from "frappe-ui"
import { computed, onUnmounted, ref, watch } from "vue"

// A touch closer than this to the opening is the second tap on "Charge"
const TAP_GUARD_MS = 500
// The answer goes out a moment later, so a second tap does not land on the payment window
const SETTLE_MS = 300

const props = defineProps({
	modelValue: Boolean,
	minimumAge: { type: Number, default: 0 },
	items: { type: Array, default: () => [] },
	appOrder: Boolean,
})

const emit = defineEmits(["update:modelValue", "confirm", "remove"])

const answered = ref(false)
let openedAt = 0
let timer = null

const isOpen = computed({
	get: () => props.modelValue,
	set: (value) => emit("update:modelValue", value),
})

const title = computed(() => __("Check ID: {0}+", [props.minimumAge]))

watch(
	() => props.modelValue,
	(open) => {
		// closed before the answer went out: it does not count
		clearTimeout(timer)
		if (!open) return
		answered.value = false
		openedAt = Date.now()
	},
	{ immediate: true },
)

onUnmounted(() => clearTimeout(timer))

function stopKeys(event) {
	if (event.key === "Enter" || event.key === " ") event.preventDefault()
}

function answer(event, name) {
	// `detail` is 0 for a click made by a keyboard or a scanner
	if (answered.value || !(event.detail > 0) || Date.now() - openedAt < TAP_GUARD_MS) return
	answered.value = true
	timer = setTimeout(() => emit(name), SETTLE_MS)
}
</script>
