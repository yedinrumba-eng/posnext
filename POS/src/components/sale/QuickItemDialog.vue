<template>
	<Dialog
		v-model="isOpen"
		:options="{ title: mode === 'price' ? __('Set the price') : __('New product'), size: mode === 'price' ? 'md' : '4xl' }"
		:disable-outside-click-to-close="true"
	>
		<template #body-content>
			<!-- A scanner ends with Enter: no key here presses a button (D-086b.5) -->
			<div class="space-y-3" @keydown.enter.prevent>
				<!-- From 768 px the new product has two columns, so every category fits on the register -->
				<div
					class="space-y-3"
					:class="mode === 'form' ? 'md:grid md:grid-cols-[minmax(0,1fr)_18rem] md:gap-6 md:space-y-0' : ''"
				>
					<div v-if="mode === 'form'" class="min-w-0 space-y-3">
						<!-- The notice shares the line of the code: it adds no height -->
						<div class="flex items-center justify-between gap-2">
							<p class="font-mono text-sm text-gray-600">{{ code }}</p>
							<p v-if="suggested" data-test="quick-suggested" class="min-w-0 truncate text-sm text-amber-700">
								{{ __("Suggested. Compare with the label.") }}
							</p>
						</div>
						<label class="block">
							<span class="mb-1 block text-sm font-medium text-gray-700">{{ __("Product name") }}</span>
							<!-- tabindex -1: opening the window never leaves the cursor here -->
							<input
								data-test="quick-name"
								type="text"
								tabindex="-1"
								autocomplete="off"
								:maxlength="NAME_MAX"
								:value="name"
								class="h-11 w-full rounded-lg border px-3 text-base"
								:class="boxBorder"
								@input="name = $event.target.value"
								@keydown="onNameKey"
							/>
						</label>
						<div v-if="sizeMax > 0">
							<span class="mb-1 block text-sm font-medium" :class="onlySizeMissing ? 'text-amber-700' : 'text-gray-700'">
								{{ onlySizeMissing ? __("Size: write it or tap No size") : __("Size") }}
							</span>
							<div class="flex gap-2">
								<input
									data-test="quick-size"
									type="text"
									tabindex="-1"
									autocomplete="off"
									:aria-label="__('Size')"
									:maxlength="sizeMax"
									:value="size"
									class="h-11 min-w-0 flex-1 rounded-lg border px-3 text-base"
									:class="boxBorder"
									@click="noSize = false"
									@input="onSizeInput"
									@keydown="onSizeKey"
								/>
								<button
									data-test="quick-no-size"
									type="button"
									:aria-pressed="noSize"
									class="h-11 shrink-0 rounded-lg border px-3 text-base font-medium"
									:class="chipColors(noSize)"
									@click="toggleNoSize"
								>
									{{ __("No size") }}
								</button>
							</div>
						</div>
						<div>
							<span class="mb-1 block text-sm font-medium text-gray-700">{{ __("Category") }}</span>
							<!-- Every category at once: no height limit and no scroll of its own -->
							<div data-test="quick-groups" class="grid grid-cols-3 gap-2">
								<button
									v-for="entry in groups"
									:key="entry"
									type="button"
									:aria-pressed="entry === group"
									class="min-h-[44px] rounded-lg border px-1.5 text-base font-medium leading-tight"
									:class="chipColors(entry === group)"
									@click="group = entry"
								>
									{{ __(entry, undefined, "POS Item Group") }}
								</button>
							</div>
						</div>
					</div>
					<h3 v-else class="text-lg font-semibold text-gray-900">{{ itemLabel(item?.item_name) }}</h3>

					<div class="space-y-3">
						<div
							data-test="quick-price"
							class="rounded-lg border bg-gray-50 py-2 text-center"
							:class="overMax ? 'border-red-500' : 'border-transparent'"
						>
							<!-- Two lines are always kept, so the keypad never moves -->
							<p v-if="overMax" data-test="quick-over" role="alert" class="min-h-[2.5rem] px-2 text-sm text-red-700">
								{{ __("The highest price here is {0}. Tell the owner.", [formatCurrency(maxPriceCents / 100, currency)]) }}
							</p>
							<span v-else class="block min-h-[2.5rem] text-sm text-gray-500">{{ mode === "price" ? __("Price per {0}", [item?.uom || uom]) : __("Price") }}</span>
							<span class="text-3xl font-bold text-gray-900">{{ formatCurrency(cents / 100, currency) }}</span>
						</div>

						<div class="grid grid-cols-3 gap-2">
							<button
								v-for="key in KEYS"
								:key="key.value"
								type="button"
								class="min-h-[44px] rounded-lg border border-gray-300 bg-white text-xl font-medium text-gray-800 active:bg-gray-100"
								@click="press(key.value)"
							>
								{{ key.value === "clear" ? __("Clear") : key.label }}
							</button>
						</div>
					</div>
				</div>

				<p v-if="errorText" role="alert" class="rounded-lg border border-red-300 bg-red-50 p-2 text-sm text-red-800">
					{{ errorText }}
				</p>

				<div class="flex gap-2">
					<Button type="button" class="flex-1 !h-12 text-base" variant="subtle" @click="isOpen = false">{{ __("Cancel") }}</Button>
					<Button data-test="quick-save" type="button" class="flex-1 !h-12 text-base" variant="solid" :disabled="!ready" @click="save">{{ __("Save and add to cart") }}</Button>
				</div>
			</div>
		</template>
	</Dialog>
</template>

<script setup>
import { formatCurrency } from "@/utils/currency"
import { itemLabel } from "@/utils/itemLabel"
import { NAME_MAX, PRICE_TYPE_MAX, createNameGuard, nameProblem, pressPrice } from "@/utils/quickItem"
import { Button, Dialog } from "frappe-ui"
import { computed, ref, watch } from "vue"

// A save closer than this to the opening does not count: it is the second tap of a double tap
const TAP_GUARD_MS = 250
const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "back", "0", "clear"].map((value) => ({
	value,
	label: value === "back" ? "⌫" : value,
}))

const props = defineProps({
	modelValue: Boolean,
	mode: { type: String, default: "form" },
	code: { type: String, default: "" },
	item: { type: Object, default: null },
	groups: { type: Array, default: () => [] },
	maxPriceCents: { type: Number, default: 0 },
	uom: { type: String, default: "" },
	currency: { type: String, default: "USD" },
	// 0: the server takes no size, so there is no box (spec 086h)
	sizeMax: { type: Number, default: 0 },
	// { name, size } proposed by the server, or null (spec 086i)
	suggestion: { type: Object, default: null },
	saving: Boolean,
	errorText: { type: String, default: "" },
})

const emit = defineEmits(["update:modelValue", "save"])

const name = ref("")
const size = ref("")
// The cashier said the product has no size (spec 095)
const noSize = ref(false)
const group = ref("")
const cents = ref(0)
const suggested = ref(false)
let openedAt = 0
// one guard per field: a run of digits in one never counts in the other
let nameGuard = createNameGuard()
let sizeGuard = createNameGuard()

const isOpen = computed({
	get: () => props.modelValue,
	set: (value) => emit("update:modelValue", value),
})

const boxBorder = computed(() => (suggested.value ? "border-amber-500" : "border-gray-300"))

const overMax = computed(() => props.maxPriceCents > 0 && cents.value > props.maxPriceCents)
const priceValid = computed(() => cents.value > 0 && !overMax.value)
const formValid = computed(() => nameProblem(name.value) === null && Boolean(group.value))
const sizeMissing = computed(
	() => props.mode === "form" && props.sizeMax > 0 && !noSize.value && !size.value.trim(),
)
const onlySizeMissing = computed(() => sizeMissing.value && formValid.value && priceValid.value)

const ready = computed(() => {
	if (props.saving || !priceValid.value) return false
	if (props.mode === "price") return true
	return formValid.value && !sizeMissing.value
})

watch(
	() => props.modelValue,
	(open) => {
		if (!open) return
		name.value = ""
		size.value = ""
		noSize.value = false
		group.value = ""
		cents.value = 0
		suggested.value = false
		openedAt = Date.now()
		nameGuard = createNameGuard()
		sizeGuard = createNameGuard()
	},
	{ immediate: true },
)

// Fills only untouched boxes: what the cashier wrote or chose wins. The cursor stays where it is
watch(
	() => props.suggestion,
	(value) => {
		if (!value || !props.modelValue || props.mode !== "form") return
		if (name.value || size.value || noSize.value) return
		name.value = value.name
		if (props.sizeMax > 0) size.value = value.size
		suggested.value = true
	},
)

function chipColors(chosen) {
	return chosen ? "border-blue-600 bg-blue-600 text-white" : "border-gray-300 bg-white text-gray-800"
}

function toggleNoSize() {
	noSize.value = !noSize.value
	if (noSize.value) size.value = ""
}

function onSizeInput(event) {
	size.value = event.target.value
	noSize.value = false
}

function guardKey(guard, field, event) {
	const result = guard.key(event, event.target.value)
	if (result.prevent) event.preventDefault()
	if (result.text !== null) {
		event.target.value = result.text
		field.value = result.text
	}
}

// the refs go through these: the template would unwrap them
const onNameKey = (event) => guardKey(nameGuard, name, event)
const onSizeKey = (event) => guardKey(sizeGuard, size, event)

function press(key) {
	cents.value = pressPrice(cents.value, key, PRICE_TYPE_MAX)
}

function save() {
	if (!ready.value || Date.now() - openedAt < TAP_GUARD_MS) return
	const form = props.mode === "form"
	const typedSize = form && props.sizeMax > 0 ? size.value.trim() : ""
	emit("save", {
		name: form ? name.value.trim() : "",
		...(typedSize ? { size: typedSize } : {}),
		group: form ? group.value : "",
		cents: cents.value,
	})
}
</script>
