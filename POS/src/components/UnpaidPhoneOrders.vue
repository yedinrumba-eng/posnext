<template>
	<!-- Phone orders not charged (spec 099c3): it warns, it never blocks the close -->
	<div v-if="groups.length" class="flex flex-col gap-3 rounded-lg border border-yellow-200 bg-yellow-50 p-3 md:p-4">
		<div v-for="group in groups" :key="group.name" :data-test="`unpaid-${group.name}`">
			<p class="text-sm font-semibold text-yellow-800">{{ group.title }}</p>
			<ul class="mt-1 text-xs text-yellow-700 md:text-sm">
				<li v-for="order in group.shown" :key="order.request_id">
					{{ orderNumber(order) || __("No number yet") }} · {{ hourOf(order.opened_at) }} · {{ formatCurrency(order.quoted_cents / 100) }}
				</li>
			</ul>
			<p v-if="group.more" class="text-xs text-yellow-700 md:text-sm">{{ __("And {0} more", [group.more]) }}</p>
		</div>
	</div>
</template>

<script setup>
import { useFormatters } from "@/composables/useFormatters"
import { orderNumber } from "@/utils/phoneOrders"
import { computed } from "vue"

const MAX_ROWS = 5

const props = defineProps({
	orders: { type: Array, default: () => [] },
})

const { formatCurrency } = useFormatters()
const hourOf = (value) => String(value ?? "").slice(11, 16)

function group(name, title, list) {
	return {
		name,
		title,
		shown: list.slice(0, MAX_ROWS),
		more: Math.max(0, list.length - MAX_ROWS),
	}
}

// the ones in the street first (D-099c3.5)
const groups = computed(() => {
	const out = props.orders.filter((order) => order.left_at)
	const waiting = props.orders.filter((order) => !order.left_at)
	const list = []
	if (out.length) {
		const title = __(
			"Out for delivery, not charged: {0}. You can close the shift. The money goes to the shift that charges it.",
			[out.length],
		)
		list.push(group("out", title, out))
	}
	if (waiting.length) {
		const title = __(
			"Phone orders not charged: {0}. You can close the shift. They stay open for the next one.",
			[waiting.length],
		)
		list.push(group("waiting", title, waiting))
	}
	return list
})
</script>
