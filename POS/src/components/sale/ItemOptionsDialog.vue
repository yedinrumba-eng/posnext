<template>
	<Dialog v-model="isOpen" :options="{ title: itemLabel(item?.item_name) || '', size: '2xl' }" :disable-outside-click-to-close="true">
		<template #body-content>
			<div v-if="group" class="py-2">
				<div class="mb-1 flex items-baseline justify-between gap-2">
					<h3 class="text-2xl font-bold text-gray-900">
						{{ groupPair.main }}
						<span v-if="groupPair.sub" class="ms-2 text-base font-normal text-gray-700">{{ groupPair.sub }}</span>
					</h3>
					<span class="flex-shrink-0 text-base text-gray-700">{{ __("Step {0} of {1}", [step + 1, groups.length]) }}</span>
				</div>

				<p class="mb-3 h-[4.5rem] sm:h-12 text-base font-semibold leading-6 text-blue-800">{{ pickedText }}</p>

				<div data-test="options-grid" class="options-grid grid auto-rows-max grid-cols-2 content-start gap-2 overflow-y-auto sm:grid-cols-3" :style="gridStyle">
					<button
						v-for="choice in group.choices"
						:key="choice.id"
						type="button"
						class="flex min-h-[72px] flex-col items-center justify-center rounded-lg border border-gray-400 bg-white px-2 py-1 text-center text-xl font-medium leading-tight text-gray-800 active:bg-gray-100"
						@click="choose(choice)"
					>
						<span>{{ labelPair(choice).main }}</span>
						<span v-if="labelPair(choice).sub" class="text-sm font-normal text-gray-700">{{ labelPair(choice).sub }}</span>
					</button>
				</div>

				<div class="mt-3 flex gap-2">
					<Button class="flex-1 !h-14 text-base" variant="subtle" :disabled="step === 0" @click="back">{{ __("Back") }}</Button>
					<Button class="flex-1 !h-14 text-base" variant="outline" @click="cancel">{{ __("Cancel") }}</Button>
				</div>
			</div>
		</template>
	</Dialog>
	<Teleport to="body"><div v-if="shielded" data-test="options-shield" class="pointer-events-auto fixed left-0 top-0 z-[9999] h-screen w-screen" /></Teleport>
</template>

<script setup>
import { choicesLabel, itemLabel, labelPair } from "@/utils/itemLabel"
import { choiceFields } from "@/utils/itemOptions"
import { Button, Dialog } from "frappe-ui"
import { computed, onBeforeUnmount, ref, watch } from "vue"

// A tap closer than this to the one before does not count (D-083b.6)
const TAP_GUARD_MS = 250
// For a moment after closing, an invisible layer takes the taps, so the second tap of a double tap never reaches what is behind the window
const CLOSE_SHIELD_MS = 400

const props = defineProps({
	modelValue: Boolean,
	item: { type: Object, default: null },
	groups: { type: Array, default: () => [] },
})

const emit = defineEmits(["update:modelValue", "confirm"])

const step = ref(0)
const picks = ref({})
const shielded = ref(false)
let lastTap = 0
let shieldTimer = null

const isOpen = computed({
	get: () => props.modelValue,
	set: (value) => emit("update:modelValue", value),
})

const group = computed(() => props.groups[step.value] || null)
const groupPair = computed(() => labelPair(group.value))
// Rows of the group with the most choices, for 2 and for 3 columns
const gridStyle = computed(() => {
	const most = props.groups.reduce((max, entry) => Math.max(max, entry?.choices?.length || 0), 0)
	return { "--rows-2": Math.ceil(most / 2), "--rows-3": Math.ceil(most / 3) }
})
const pickedText = computed(() => choicesLabel(choiceFields(props.groups, picks.value).korvex_choices_text || ""))

watch(
	() => props.modelValue,
	(open) => {
		clearTimeout(shieldTimer)
		if (open) {
			shielded.value = false
			step.value = 0
			picks.value = {}
			// The tap that opened the window counts as the one before: a double tap on the dish never picks the first choice
			lastTap = Date.now()
		} else {
			shielded.value = true
			shieldTimer = setTimeout(() => {
				shielded.value = false
			}, CLOSE_SHIELD_MS)
		}
	},
)

onBeforeUnmount(() => clearTimeout(shieldTimer))

// True when the tap is too close to the one before; otherwise it counts as the last tap.
// Choices, Back and Cancel share it: a double tap on the last choice never reaches Cancel.
function tooSoon() {
	const now = Date.now()
	if (now - lastTap < TAP_GUARD_MS) return true
	lastTap = now
	return false
}

function choose(choice) {
	if (tooSoon()) return
	if (!group.value) return
	picks.value = { ...picks.value, [group.value.id]: choice.id }
	if (step.value < props.groups.length - 1) {
		step.value += 1
		return
	}
	emit("confirm", { ...picks.value })
	isOpen.value = false
}

function back() {
	if (step.value === 0) return
	if (tooSoon()) return
	step.value -= 1
	const rest = { ...picks.value }
	delete rest[group.value.id]
	picks.value = rest
}

function cancel() {
	if (tooSoon()) return
	isOpen.value = false
}
</script>

<style scoped>
/* One height for the whole dish, so the footer buttons stay in place between steps.
   72 px button + 8 px gap = 5rem per row; the screen caps it and the grid scrolls. */
.options-grid {
	height: min(calc(var(--rows-2) * 5rem - 0.5rem), calc(100vh - 21.5rem));
	height: min(calc(var(--rows-2) * 5rem - 0.5rem), calc(100dvh - 21.5rem));
}
@media (min-width: 640px) {
	.options-grid {
		height: min(calc(var(--rows-3) * 5rem - 0.5rem), calc(100vh - 20rem));
		height: min(calc(var(--rows-3) * 5rem - 0.5rem), calc(100dvh - 20rem));
	}
}
</style>
