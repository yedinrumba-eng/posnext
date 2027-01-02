<template>
	<Dialog v-model="isOpen" :options="{ title, size: 'md' }" :disable-outside-click-to-close="true">
		<!-- Only the title: the X of the default header would take the focus when it opens -->
		<template #body-header>
			<h3 class="mb-3 text-xl font-semibold text-gray-900">{{ title }}</h3>
		</template>
		<template #body-content>
			<!-- The focus rests here, so a scan lands nowhere. Enter presses no button -->
			<div ref="bodyRef" tabindex="-1" class="space-y-2 outline-none" @keydown.enter.prevent>
				<p data-test="phone-total" class="rounded-lg border bg-gray-50 py-2 text-center text-lg font-bold text-gray-900">
					{{ __("Total to tell the customer: {0}", [formatCurrency(total, currency)]) }}
				</p>

				<div class="flex gap-2">
					<button
						data-test="phone-new" type="button" :aria-pressed="!adding" :disabled="unsure || !hasKitchen"
						:class="chip(!adding)" @click="mode = 'new'"
					>
						{{ __("New order") }}
					</button>
					<button
						v-if="openOrders.length" data-test="phone-add" type="button" :aria-pressed="adding"
						:disabled="unsure" :class="chip(adding)" @click="mode = 'add'"
					>
						{{ __("Add to an open order") }}
					</button>
				</div>
				<p v-if="!hasKitchen && !unsure" data-test="phone-no-kitchen" class="text-sm text-amber-700">
					{{ __("Nothing in this order is for the kitchen.") }}
				</p>

				<div v-if="adding" class="max-h-48 space-y-1 overflow-y-auto">
					<button
						v-for="order in openOrders" :key="order.request_id" data-test="phone-open-order" type="button"
						:aria-pressed="addTo === order.request_id" :disabled="unsure"
						class="w-full" :class="chip(addTo === order.request_id)" @click="addTo = order.request_id"
					>
						{{ orderLabel(order) }}
					</button>
				</div>

				<template v-else>
					<div class="flex gap-2">
						<button
							data-test="phone-in-store" type="button" :aria-pressed="fulfillment === 'in_store'" :disabled="unsure"
							:class="chip(fulfillment === 'in_store')" @click="fulfillment = 'in_store'"
						>
							{{ __("In the store") }}
						</button>
						<button
							data-test="phone-pickup" type="button" :aria-pressed="fulfillment === 'pickup'" :disabled="unsure"
							:class="chip(fulfillment === 'pickup')" @click="fulfillment = 'pickup'"
						>
							{{ __("Pick up") }}
						</button>
						<button
							data-test="phone-delivery" type="button" :aria-pressed="fulfillment === 'delivery'" :disabled="unsure"
							:class="chip(fulfillment === 'delivery')" @click="fulfillment = 'delivery'"
						>
							{{ __("By delivery") }}
						</button>
					</div>
					<div v-if="fulfillment === 'in_store' || fulfillment === 'pickup'" class="flex gap-2">
						<button
							data-test="phone-to-go" type="button" :aria-pressed="orderType === 'to_go'" :disabled="unsure"
							:class="chip(orderType === 'to_go')" @click="orderType = 'to_go'"
						>
							{{ __("To go") }}
						</button>
						<button
							data-test="phone-dine-in" type="button" :aria-pressed="orderType === 'dine_in'" :disabled="unsure"
							:class="chip(orderType === 'dine_in')" @click="orderType = 'dine_in'"
						>
							{{ __("Dine in") }}
						</button>
					</div>
					<label class="block">
						<span class="mb-1 block text-sm font-medium text-gray-700">{{ __("First name (optional)") }}</span>
						<input
							v-model="name" data-test="phone-name" type="text" tabindex="-1" autocomplete="off" maxlength="40"
							:disabled="unsure" class="h-11 w-full rounded-lg border border-gray-600 px-3 text-base disabled:bg-gray-100"
						/>
					</label>
					<p class="text-xs text-gray-600">
						{{ __("Only the first name. No phone number. It is erased when the order is paid or voided.") }}
					</p>
				</template>

				<p v-if="tooLow" data-test="phone-minimum" role="alert" class="rounded-lg border border-amber-300 bg-amber-50 px-2 py-1 text-sm text-amber-900">
					{{ __("Delivery needs {0} or more, before offers. {1} missing. You can choose Pick up.", [formatCurrency(deliveryMinCents / 100, currency), formatCurrency(deliveryShortCents / 100, currency)]) }}
				</p>
				<p v-if="offline" data-test="phone-offline" role="alert" class="rounded-lg border border-red-300 bg-red-50 px-2 py-1 text-sm text-red-800">
					{{ __("No internet. This order cannot be sent or saved as pending. Tell the kitchen in person.") }}
				</p>
				<p v-if="unsure" data-test="phone-unsure" role="alert" class="rounded-lg border border-amber-300 bg-amber-50 px-2 py-1 text-sm text-amber-900">
					{{ __("We could not confirm that it arrived. Try again: it will not go out twice.") }}
				</p>
				<p v-if="error" data-test="phone-error" role="alert" class="rounded-lg border border-red-300 bg-red-50 px-2 py-1 text-sm text-red-800">
					{{ error }}
				</p>

				<div class="flex gap-2 pt-1">
					<button
						data-test="phone-cancel" type="button" :disabled="busy"
						class="min-h-[48px] flex-1 rounded-lg border border-gray-300 bg-white text-base font-medium text-gray-800 disabled:opacity-50"
						@click="isOpen = false"
					>
						{{ __("Cancel") }}
					</button>
					<button
						data-test="phone-send" type="button" :disabled="!ready"
						class="min-h-[48px] flex-1 rounded-lg bg-gray-900 text-base font-semibold text-white disabled:bg-gray-300"
						@click="send"
					>
						{{ unsure ? __("Try again") : __("Send to kitchen") }}
					</button>
				</div>
			</div>
		</template>
	</Dialog>
</template>

<script setup>
import { formatCurrency } from "@/utils/currency"
import { orderNumber } from "@/utils/phoneOrders"
import { Dialog } from "frappe-ui"
import { computed, ref, watch } from "vue"

const props = defineProps({
	show: Boolean,
	total: { type: Number, default: 0 },
	currency: { type: String, default: "USD" },
	// orders that can take more (`addableOrders`)
	openOrders: { type: Array, default: () => [] },
	hasKitchen: Boolean,
	deliveryShortCents: { type: Number, default: 0 },
	deliveryMinCents: { type: Number, default: 0 },
	busy: Boolean,
	unsure: Boolean,
	error: { type: String, default: "" },
	offline: Boolean,
})

const emit = defineEmits(["update:show", "send"])

const mode = ref("new")
const addTo = ref(null)
// neither comes marked: it cannot be changed after sending (D-099c.7)
const fulfillment = ref("")
const orderType = ref("to_go")
const name = ref("")
const bodyRef = ref(null)

const isOpen = computed({
	get: () => props.show,
	// while sending it does not close: not with Cancel, Escape or a touch outside
	set: (value) => {
		if (value || !props.busy) emit("update:show", value)
	},
})
const title = computed(() => __("Send to kitchen, pay later"))
// with nothing for the kitchen only an open order takes it (D-099c.8)
const adding = computed(() => mode.value === "add" || (!props.hasKitchen && !props.unsure))
const chosenOrder = computed(() => props.openOrders.find((order) => order.request_id === addTo.value))
// the minimum is not looked at when adding
const tooLow = computed(
	() => !props.unsure && !adding.value && fulfillment.value === "delivery" && props.deliveryShortCents > 0,
)
const ready = computed(() => {
	if (props.busy || props.offline) return false
	// the same attempt again: the fields are locked and the cart may have changed
	if (props.unsure) return true
	if (adding.value) return Boolean(chosenOrder.value)
	return Boolean(fulfillment.value) && !tooLow.value
})

watch(
	() => props.show,
	(open) => {
		if (!open || props.unsure) return
		mode.value = "new"
		addTo.value = null
		fulfillment.value = ""
		orderType.value = "to_go"
		name.value = ""
	},
	{ immediate: true },
)

// The body takes the focus as soon as the window draws it
watch(bodyRef, (body) => body?.focus({ preventScroll: true }), { flush: "post" })

function chip(chosen) {
	const colors = chosen ? "border-blue-600 bg-blue-600 text-white" : "border-gray-300 bg-white text-gray-800"
	return `min-h-[48px] flex-1 rounded-lg border px-2 text-base font-medium disabled:opacity-50 ${colors}`
}

// number, first name and hour of the store
function orderLabel(order) {
	const time = String(order.opened_at ?? "").slice(11, 16)
	return [orderNumber(order), order.customer_name, time].filter(Boolean).join(" · ")
}

function choice() {
	if (adding.value) {
		const order = chosenOrder.value
		return {
			fulfillment: order?.fulfillment,
			order_type: order?.order_type,
			customer_name: "",
			add_to: order?.request_id ?? null,
		}
	}
	return {
		fulfillment: fulfillment.value,
		// delivery is always to go (D-099c.6)
		order_type: fulfillment.value === "delivery" ? "to_go" : orderType.value,
		customer_name: name.value.trim(),
		add_to: null,
	}
}

function send() {
	if (ready.value) emit("send", choice())
}
</script>
