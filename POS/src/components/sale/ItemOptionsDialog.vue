<template>
	<Dialog v-model="isOpen" :options="{ title: itemLabel(item?.item_name) || '', size: 'lg' }" :disable-outside-click-to-close="true">
		<template #body-content>
			<div v-if="group" class="py-2">
				<div class="mb-1 flex items-baseline justify-between gap-2">
					<h3 class="text-2xl font-bold text-gray-900">
						{{ groupPair.main }}
						<span v-if="groupPair.sub" class="ms-2 text-base font-normal text-gray-500">{{ groupPair.sub }}</span>
					</h3>
					<span class="flex-shrink-0 text-sm text-gray-500">{{ __("Step {0} of {1}", [step + 1, groups.length]) }}</span>
				</div>

				<p class="mb-3 min-h-[20px] text-sm text-blue-600">{{ pickedText }}</p>

				<div class="grid max-h-[60vh] grid-cols-2 gap-2 overflow-y-auto">
					<button
						v-for="choice in group.choices"
						:key="choice.id"
						type="button"
						class="flex min-h-[72px] flex-col items-center justify-center rounded-lg border border-gray-300 bg-white px-2 text-xl font-medium text-gray-800 active:bg-gray-100"
						@click="choose(choice)"
					>
						<span>{{ labelPair(choice).main }}</span>
						<span v-if="labelPair(choice).sub" class="text-xs font-normal text-gray-500">{{ labelPair(choice).sub }}</span>
					</button>
				</div>

				<div class="mt-3 flex gap-2">
					<Button class="flex-1" variant="subtle" :disabled="step === 0" @click="back">{{ __("Back") }}</Button>
					<Button class="flex-1" variant="subtle" @click="cancel">{{ __("Cancel") }}</Button>
				</div>
			</div>
		</template>
	</Dialog>
	<Teleport to="body"><div v-if="shielded" data-test="options-shield" class="pointer-events-auto fixed inset-0 z-[9999]" /></Teleport>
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

function choose(choice) {
	const now = Date.now()
	if (now - lastTap < TAP_GUARD_MS) return
	lastTap = now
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
	step.value -= 1
	const rest = { ...picks.value }
	delete rest[group.value.id]
	picks.value = rest
}

function cancel() {
	isOpen.value = false
}
</script>
