<template>
	<Dialog v-model="isOpen" :options="{ title: itemLabel(item?.item_name) || '', size: '2xl' }" :disable-outside-click-to-close="true">
		<template #body-content>
			<div v-if="group || onLast" class="py-2" :class="{ 'options-body flex flex-col lg:py-0': lastStep }">
				<div class="mb-1 flex items-baseline justify-between gap-2">
					<h3 v-if="group" class="text-2xl font-bold text-gray-900">
						{{ groupPair.main }}
						<span v-if="groupPair.sub" class="ms-2 text-base font-normal text-gray-700">{{ groupPair.sub }}</span>
					</h3>
					<h3 v-else class="text-2xl font-bold text-gray-900">{{ __("Extras and details") }}</h3>
					<span class="flex-shrink-0 text-base text-gray-700">{{ __("Step {0} of {1}", [step + 1, totalSteps]) }}</span>
				</div>

				<p aria-live="polite" class="mb-3 h-[4.5rem] sm:h-12 flex-shrink-0 overflow-hidden break-words line-clamp-3 sm:line-clamp-2 text-base font-semibold leading-6 text-blue-800" :class="{ 'lg:mb-2': lastStep }">{{ summaryText }}</p>

				<div v-if="group" data-test="options-grid" class="grid auto-rows-max grid-cols-2 content-start gap-2 overflow-y-auto sm:grid-cols-3" :class="lastStep ? 'min-h-0 flex-1' : 'options-grid'" :style="gridStyle">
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

				<div v-else data-test="options-middle" class="min-h-0 flex-1 overflow-y-auto">
					<div class="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
						<button
							v-for="extra in lastStep.extras"
							:key="extra.code"
							type="button"
							class="flex min-h-[72px] lg:min-h-[56px] flex-col items-center justify-center rounded-lg border px-2 py-1 text-center text-xl font-medium leading-tight"
							:class="markedClass(markedExtras.includes(extra.code))"
							:aria-pressed="markedExtras.includes(extra.code)"
							@click="toggleExtra(extra.code)"
						>
							<span>{{ itemLabel(extra.name) }}</span>
							<!-- the mark sits on the price line: the name never wraps differently -->
							<span class="text-base font-normal"><span v-if="markedExtras.includes(extra.code)" aria-hidden="true">✓ </span>{{ formatCurrency(extra.price, currency) }}</span>
						</button>
					</div>

					<template v-if="lastStep.details">
						<div class="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
							<button
								v-for="detail in lastStep.details"
								:key="detail.label"
								type="button"
								data-test="options-detail"
								class="relative flex min-h-[44px] flex-col items-center justify-center rounded-lg border px-6 text-base font-medium leading-tight disabled:opacity-40"
								:class="markedClass(markedDetails.includes(detail.label))"
								:aria-pressed="markedDetails.includes(detail.label)"
								:disabled="!markedDetails.includes(detail.label) && !fits(detail.label)"
								@click="toggleDetail(detail.label)"
							>
								<span v-if="markedDetails.includes(detail.label)" class="absolute start-2" aria-hidden="true">✓</span>
								<span>{{ labelPair(detail).main }}</span>
								<!-- kept by the compiler: a screen reader must not join the two labels -->
								{{ " " }}
								<span v-if="labelPair(detail).sub" class="text-sm font-normal text-gray-700">{{ labelPair(detail).sub }}</span>
							</button>
						</div>
						<input
							type="text"
							class="mt-2 h-11 w-full rounded-lg border border-gray-400 px-3 text-lg"
							enterkeyhint="done"
							:value="typed"
							:placeholder="__('Details (no names or phone numbers)')"
							:aria-label="__('Details (no names or phone numbers)')"
							@input="onType"
							@keydown.enter.prevent.stop
							@keyup.enter.prevent.stop="$event.target.blur()"
						/>
						<p v-if="charsLeft <= 20" data-test="options-left" class="mt-1 text-end text-base text-gray-700">{{ charsLeft }}</p>
					</template>
				</div>

				<Button v-if="lastStep" data-test="options-done" class="mt-3 w-full flex-shrink-0 !h-14 !text-xl !font-semibold lg:mt-2" :class="{ invisible: !onLast }" variant="solid" :disabled="!onLast" @click="done">{{ doneLabel }}</Button>

				<div class="mt-3 flex flex-shrink-0 gap-2" :class="{ 'lg:mt-2': lastStep }">
					<Button class="flex-1 !h-14 text-base" :class="{ 'lg:!h-11': lastStep }" variant="subtle" :disabled="step === 0" @click="back">{{ __("Back") }}</Button>
					<Button class="flex-1 !h-14 text-base" :class="{ 'lg:!h-11': lastStep }" variant="outline" @click="cancel">{{ __("Cancel") }}</Button>
				</div>
			</div>
		</template>
	</Dialog>
	<Teleport to="body"><div v-if="shielded" data-test="options-shield" class="pointer-events-auto fixed left-0 top-0 z-[9999] h-screen w-screen" /></Teleport>
</template>

<script setup>
import { formatCurrency } from "@/utils/currency"
import { cutText, noteRoom } from "@/utils/dishExtras"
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
	// The last step (spec 085b): {extras: [{code, name, price}], details: array | null}, or null
	lastStep: { type: Object, default: null },
	// What is already marked when a line is corrected: {extras: [code], details: [label], typed}
	initial: { type: Object, default: null },
	currency: { type: String, default: "USD" },
})

const emit = defineEmits(["update:modelValue", "confirm"])

const step = ref(0)
const picks = ref({})
const markedExtras = ref([])
const markedDetails = ref([])
const typed = ref("")
const shielded = ref(false)
let lastTap = 0
let shieldTimer = null

const isOpen = computed({
	get: () => props.modelValue,
	set: (value) => emit("update:modelValue", value),
})

const group = computed(() => props.groups[step.value] || null)
const groupPair = computed(() => labelPair(group.value))
const totalSteps = computed(() => props.groups.length + (props.lastStep ? 1 : 0))
const onLast = computed(() => Boolean(props.lastStep) && step.value === props.groups.length)
// Rows of the group with the most choices, for 2 and for 3 columns
const gridStyle = computed(() => {
	const most = props.groups.reduce((max, entry) => Math.max(max, entry?.choices?.length || 0), 0)
	return { "--rows-2": Math.ceil(most / 2), "--rows-3": Math.ceil(most / 3) }
})

const choicesText = computed(() => choiceFields(props.groups, picks.value).korvex_choices_text || "")
const summaryText = computed(() => {
	const parts = [choicesLabel(choicesText.value)]
	const marked = (props.lastStep?.extras ?? []).filter((extra) => markedExtras.value.includes(extra.code))
	if (marked.length > 0) {
		const sum = marked.reduce((total, extra) => total + extra.price, 0)
		parts.push(__("Extras: {0}", [formatCurrency(sum, props.currency)]))
	}
	// after the sum, so a long text never hides it
	const details = (props.lastStep?.details ?? []).filter((detail) => markedDetails.value.includes(detail.label))
	parts.push([...details.map((detail) => labelPair(detail).main), typed.value.trim()].filter(Boolean).join(", "))
	return parts.filter(Boolean).join(" · ")
})

const doneLabel = computed(() => {
	if (markedExtras.value.length > 0 || markedDetails.value.length > 0 || typed.value.trim()) return __("Done")
	return props.lastStep?.extras?.length ? __("No extras") : __("No details")
})

// The note is the marked details and then the typed text, joined by ", "
const noteLength = (parts) => parts.filter(Boolean).join(", ").length
const room = computed(() => noteRoom(choicesText.value))
const typedRoom = computed(() => {
	const used = noteLength(markedDetails.value)
	return Math.max(0, room.value - used - (used ? 2 : 0))
})
// Shown when few are left, so a cut is never silent
const charsLeft = computed(() => Math.max(0, typedRoom.value - typed.value.length))

function fits(label) {
	return noteLength([...markedDetails.value, label, typed.value]) <= room.value
}

function markedClass(marked) {
	return marked
		? "border-blue-600 bg-blue-200 text-blue-900 ring-2 ring-inset ring-blue-700"
		: "border-gray-500 bg-white text-gray-800"
}

watch(
	() => props.modelValue,
	(open) => {
		clearTimeout(shieldTimer)
		if (open) {
			shielded.value = false
			step.value = 0
			picks.value = {}
			// Only what the window offers can come marked
			const offered = (props.lastStep?.extras ?? []).map((extra) => extra.code)
			const labels = (props.lastStep?.details ?? []).map((detail) => detail.label)
			markedExtras.value = (props.initial?.extras ?? []).filter((code) => offered.includes(code))
			markedDetails.value = (props.initial?.details ?? []).filter((label) => labels.includes(label))
			typed.value = props.lastStep?.details ? props.initial?.typed || "" : ""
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
// Choices, marks, the main button, Back and Cancel share it: a double tap on the last choice never reaches Cancel.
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
	if (step.value < totalSteps.value - 1) {
		step.value += 1
		return
	}
	emit("confirm", { ...picks.value })
	isOpen.value = false
}

function toggled(list, value) {
	return list.includes(value) ? list.filter((entry) => entry !== value) : [...list, value]
}

function toggleExtra(code) {
	if (tooSoon()) return
	markedExtras.value = toggled(markedExtras.value, code)
}

function toggleDetail(label) {
	if (tooSoon()) return
	markedDetails.value = toggled(markedDetails.value, label)
}

function onType(event) {
	typed.value = cutText(event.target.value, typedRoom.value)
	event.target.value = typed.value
}

function done() {
	if (!onLast.value || tooSoon()) return
	const { extras, details } = props.lastStep
	emit(
		"confirm",
		{ ...picks.value },
		{
			extras: extras.map((extra) => extra.code).filter((code) => markedExtras.value.includes(code)),
			details: (details ?? []).map((detail) => detail.label).filter((label) => markedDetails.value.includes(label)),
			typed: typed.value,
		},
	)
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
/* With a last step the whole body has one height and its middle scrolls */
.options-body {
	height: max(min(44rem, calc(100vh - 12rem)), min(27rem, calc(100vh - 8rem)));
	height: max(min(44rem, calc(100dvh - 12rem)), min(27rem, calc(100dvh - 8rem)));
}
</style>
