<template>
	<Dialog v-model="isOpen" :options="{ title: __('Orders to charge'), size: 'lg' }">
		<template #body-content>
			<div class="flex flex-col gap-3" @keydown.enter.prevent>
				<p v-if="offline" data-test="phone-offline" role="alert" class="rounded-lg border border-yellow-200 bg-yellow-50 p-3 text-sm text-yellow-800">
					{{ __("No internet. The list may be old.") }}
				</p>

				<!-- Void form, in the place of the list (S099c2.2). Never with the name -->
				<template v-if="voiding">
					<p data-test="phone-which" class="rounded-lg border bg-gray-50 p-3 text-sm text-gray-900">
						<span class="block text-xl font-bold">{{ orderNumber(current) || __("No number yet") }}</span>
						<span class="block">{{ hourOf(current.opened_at) }} · {{ formatCurrency(current.quoted_cents / 100, currency) }}</span>
						<span class="block break-words">{{ current.items_summary }}</span>
					</p>
					<label class="block">
						<span class="mb-1 block text-sm font-medium text-gray-700">{{ __("Why is it voided?") }}</span>
						<textarea
							v-model="reason" data-test="phone-reason" rows="2" maxlength="80" autocomplete="off" :disabled="sending"
							class="w-full rounded-lg border border-gray-600 px-3 py-2 text-base disabled:bg-gray-100"
						></textarea>
					</label>
					<p class="text-xs text-gray-600">{{ __("Do not write names or phone numbers. The owner sees this.") }}</p>

					<p v-if="left" data-test="phone-left" class="text-sm font-medium text-amber-900">
						{{ __("It already left: the food counts as made.") }}
					</p>
					<div v-else>
						<p class="mb-1 text-sm font-medium text-gray-700">{{ __("Was the food already made?") }}</p>
						<div class="flex gap-2">
							<button
								data-test="phone-yes" type="button" :aria-pressed="answer === true" :disabled="sending"
								:class="chip(answer === true)" @click="answer = true"
							>
								{{ __("Yes") }}
							</button>
							<button
								data-test="phone-no" type="button" :aria-pressed="answer === false" :disabled="sending"
								:class="chip(answer === false)" @click="answer = false"
							>
								{{ __("No") }}
							</button>
						</div>
					</div>

					<p v-if="failed" data-test="phone-error" role="alert" class="rounded-lg border border-red-300 bg-red-50 px-2 py-1 text-sm text-red-800">
						{{ badReason ? __("Write the reason in words, without phone numbers.") : __("Could not void it. Try again.") }}
					</p>

					<div class="flex gap-2 pt-1">
						<button
							data-test="phone-back" type="button" :disabled="sending"
							class="min-h-[48px] flex-1 rounded-lg border border-gray-300 bg-white text-base font-medium text-gray-800 disabled:opacity-50"
							@click="voiding = null"
						>
							{{ __("Back") }}
						</button>
						<button
							data-test="phone-confirm" type="button" :disabled="!ready"
							class="min-h-[48px] flex-1 rounded-lg bg-red-600 text-base font-semibold text-white disabled:bg-gray-300"
							@click="confirmVoid"
						>
							{{ __("Void this order") }}
						</button>
					</div>
				</template>

				<template v-else>
					<p v-if="notice" data-test="phone-notice" role="status" class="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm font-medium text-amber-900">
						{{ notice }}
					</p>

					<p v-if="!sorted.length" data-test="phone-empty" class="py-8 text-center text-sm font-medium text-gray-900">
						{{ __("No orders to charge.") }}
					</p>

					<div v-else data-test="phone-list" class="flex max-h-96 flex-col gap-2 overflow-y-auto">
						<div
							v-for="order in sorted" :key="order.request_id" data-test="phone-order"
							class="flex shrink-0 items-center justify-between gap-3 rounded-lg border bg-white p-3"
							:class="order.old ? 'border-red-500' : 'border-gray-200'"
						>
							<div class="min-w-0 flex-1">
								<p data-test="phone-number" class="text-xl font-bold text-gray-900">
									{{ orderNumber(order) || __("No number yet") }}
								</p>
								<p v-if="order.customer_name" data-test="phone-name" class="text-sm font-semibold text-gray-900">
									{{ order.customer_name }}
								</p>
								<p data-test="phone-time" class="text-xs text-gray-600">
									{{ hourOf(order.opened_at) }} · {{ since(order.opened_at_utc) }}
								</p>
								<p data-test="phone-summary" class="break-words text-sm text-gray-700">{{ order.items_summary }}</p>
								<p data-test="phone-total" class="text-sm font-semibold text-gray-900">
									{{ formatCurrency(order.quoted_cents / 100, currency) }}
								</p>
								<div class="mt-1 flex flex-wrap gap-1 text-xs font-medium">
									<span v-if="order.fulfillment === 'in_store'" data-test="phone-in-store-tag" class="rounded border border-gray-500 px-2 py-0.5 text-gray-800">
										{{ __("In the store") }}
									</span>
									<span v-if="order.fulfillment === 'pickup'" data-test="phone-pickup-tag" class="rounded border border-gray-500 px-2 py-0.5 text-gray-800">
										{{ __("Pick up") }}
									</span>
									<span v-if="order.fulfillment === 'delivery'" data-test="phone-delivery-tag" class="rounded border border-gray-500 px-2 py-0.5 text-gray-800">
										{{ __("By delivery") }}
									</span>
									<span v-if="order.fulfillment === 'delivery' && order.left_at" data-test="phone-out" class="rounded border border-amber-300 bg-amber-100 px-2 py-0.5 text-amber-900">
										{{ __("Out since {0}", [hourOf(order.left_at)]) }}
									</span>
								</div>
								<p v-if="order.old" data-test="phone-old" class="text-xs font-medium text-red-700">
									{{ __("Open for more than {0} hours. Charge it or void it.", [maxAgeHours]) }}
								</p>
								<p v-if="hasTicket(order, 'Fallido')" data-test="phone-failed" class="text-xs font-medium text-red-700">
									{{ __("Did not reach the kitchen") }}
								</p>
								<p v-if="hasTicket(order, 'Avisado')" data-test="phone-told" class="text-xs text-gray-700">
									{{ __("Told in person") }}
								</p>
							</div>
							<div class="flex w-40 shrink-0 flex-col gap-2">
								<!-- Without internet too, left or not (spec 099c3) -->
								<button
									data-test="phone-charge" type="button" :disabled="!canCharge || busy.includes(order.request_id)"
									class="min-h-[48px] rounded-lg bg-blue-600 px-2 py-1 text-base font-semibold leading-tight text-white disabled:opacity-50"
									@click="emit('charge', order)"
								>
									{{ __("Charge") }}
								</button>
								<!-- They work without internet: the bag does not wait (spec 099d) -->
								<template v-if="order.fulfillment === 'delivery'">
									<button
										v-if="!order.left_at" data-test="phone-leave" type="button" :disabled="busy.includes(order.request_id)"
										class="min-h-[48px] rounded-lg bg-gray-900 px-2 py-1 text-base font-semibold leading-tight text-white disabled:opacity-50"
										@click="emit('left', order)"
									>
										{{ __("It left") }}
									</button>
									<button
										v-else data-test="phone-reprint" type="button" :disabled="busy.includes(order.request_id)"
										class="min-h-[48px] rounded-lg border border-gray-300 bg-white px-2 py-1 text-base font-medium leading-tight text-gray-800 disabled:opacity-50"
										@click="emit('reprint', order)"
									>
										{{ __("Print slip again") }}
									</button>
								</template>
								<button
									data-test="phone-void" type="button" :disabled="offline || busy.includes(order.request_id)"
									class="min-h-[48px] rounded-lg border border-red-300 bg-white px-4 text-base font-medium text-red-700 disabled:opacity-50"
									@click="openVoid(order)"
								>
									{{ __("Void") }}
								</button>
							</div>
						</div>
					</div>
				</template>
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
	orders: { type: Array, default: () => [] },
	maxAgeHours: { type: Number, default: 0 },
	currency: { type: String, default: "USD" },
	offline: Boolean,
	// off while the cart makes something else than a Sales Invoice (spec 099c3)
	canCharge: { type: Boolean, default: true },
	// ids of the orders with a call in flight
	busy: { type: Array, default: () => [] },
})

// `void` carries { order, reason, foodMade, done }: the register answers with done(result)
const emit = defineEmits(["update:show", "void", "left", "reprint", "charge"])

// the order being voided, as it was when the form opened
const voiding = ref(null)
const reason = ref("")
// neither comes marked (D-099c2.4)
const answer = ref(null)
const sending = ref(false)
const failed = ref(false)
// the server refused the words of the reason
const badReason = ref(false)
const notice = ref("")

const isOpen = computed({
	get: () => props.show,
	// while voiding it does not close: the answer must be seen
	set: (value) => {
		if (value || !sending.value) emit("update:show", value)
	},
})

// oldest first
const sorted = computed(() =>
	[...props.orders].sort((a, b) => String(a.opened_at).localeCompare(String(b.opened_at))),
)
const current = computed(
	() =>
		props.orders.find((order) => order.request_id === voiding.value?.request_id) ?? voiding.value,
)
// an order that left was cooked (D-099c2.6)
const left = computed(() => Boolean(current.value?.left_at))
const ready = computed(
	() =>
		!props.offline &&
		!sending.value &&
		!props.busy.includes(current.value?.request_id) &&
		reason.value.replace(/\s/g, "").length >= 3 &&
		(left.value || answer.value !== null),
)

watch(
	() => props.show,
	(open) => {
		if (!open || sending.value) return
		voiding.value = null
		notice.value = ""
	},
)

const hourOf = (value) => String(value ?? "").slice(11, 16)
const hasTicket = (order, status) => (order.tickets ?? []).some((ticket) => ticket.status === status)

function since(utc) {
	const minutes = Math.max(0, Math.floor((Date.now() - Date.parse(utc)) / 60000))
	return minutes < 60
		? __("{0} minutes ago", [minutes])
		: __("{0} hours ago", [Math.floor(minutes / 60)])
}

function chip(chosen) {
	const colors = chosen ? "border-blue-600 bg-blue-600 text-white" : "border-gray-300 bg-white text-gray-800"
	return `min-h-[48px] flex-1 rounded-lg border px-2 text-base font-medium disabled:opacity-50 ${colors}`
}

function openVoid(order) {
	voiding.value = order
	reason.value = ""
	answer.value = null
	failed.value = false
	notice.value = ""
}

function confirmVoid() {
	if (!ready.value) return
	const order = current.value.request_id
	const wasLeft = left.value
	const foodMade = wasLeft || answer.value
	sending.value = true
	failed.value = false
	emit("void", {
		order,
		reason: reason.value.trim(),
		foodMade,
		done: (result) => finish(result, wasLeft, foodMade),
	})
}

function finish(result, wasLeft, foodMade) {
	sending.value = false
	if (result.status === "busy") return
	if (result.status === "ok") {
		if (wasLeft) {
			notice.value = __("Order voided. The loss was written down. Put the store items back on the shelf.")
		} else if (foodMade) {
			notice.value = __("Order voided. The loss was written down.")
		} else {
			notice.value = __("Order voided. Tell the kitchen in person not to make it.")
		}
	} else if (result.status === "not_open" || result.gone) {
		notice.value = __("That order was already charged or voided.")
	} else {
		badReason.value = result.status === "no_reason"
		failed.value = true
		return
	}
	voiding.value = null
}
</script>
