import { createResource } from "frappe-ui"
import { computed, ref, toRaw } from "vue"
import { extrasOf, quantityFixes, wireFields } from "@/utils/dishExtras"
import { effectiveTaxRate, taxRulesFromResponse } from "@/utils/itemTax"
import { expandGift, giftClaim, pickAppGift, pickGift, toGiftLines, weekdayIn } from "@/utils/giftOffers"
import { ORDER_TYPES } from "@/utils/kitchenOrder"
import { lineKey, matchesLine } from "@/utils/itemOptions"
import { lineAmounts } from "@/utils/lineMath"
import { callTime } from "@/utils/phoneOrderCharge"
import { activeOffers, expandLines, offerClaim, planOffers, toOfferLines } from "@/utils/quantityOffers"
import { cartTaxTotals, DEFAULT_ROUNDING_METHOD, normalizeRoundingMethod } from "@/utils/taxRounding"
import { mergeQuantity } from "@/utils/weight"
import { isOffline, getSetting, setSetting } from "@/utils/offline"
import { useSerialNumberStore } from "@/stores/serialNumber"

// IndexedDB key of the site's rounding_method, so totals round the same way without network (D28.14)
const ROUNDING_CACHE_KEY = "pos_next_rounding_method"
// What a quantity offer leaves on a cart line (spec 092b)
const OFFER_FIELDS = ["offer_pieces", "offer_title", "offer_saving"]
// What a gift leaves on a cart line (spec 094b)
const GIFT_FIELDS = ["gift_offer", "gift_title", "gift_saving"]

// YYYY-MM-DD of the device, not of UTC: an offer starts and ends with the day of the store
function localToday() {
	const now = new Date()
	const two = (value) => String(value).padStart(2, "0")
	return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`
}

export function useInvoice() {
	// Serial Number Store for returning serials when items are removed
	const serialStore = useSerialNumberStore()

	// State
	const invoiceItems = ref([])
	const customer = ref(null)
	const fallbackCustomer = ref(null) // Customer name used only when the cart has none (spec 091)
	const payments = ref([])
	const salesTeam = ref([]) // Sales team for Sales Invoice
	const posProfile = ref(null)
	const posOpeningShift = ref(null) // POS Opening Shift name
	const additionalDiscount = ref(0)
	const couponCode = ref(null)
	const ageClaim = ref(null) // {user, at} once the cashier saw the ID (spec 090b)
	// The phone order being charged (spec 099c3). Memory only: it may carry a customer name
	const phoneOrder = ref(null)
	const taxRules = ref([]) // Tax rules from POS Profile
	const taxInclusive = ref(false) // Tax inclusive setting from POS Settings
	const roundingMethod = ref(DEFAULT_ROUNDING_METHOD) // System Settings.rounding_method of the site
	const quantityOffers = ref([]) // "3 for $2.00" offers of the register (spec 092b)
	// Gift offers (spec 094b). `order` is null at the counter and {gift} on an app order
	const giftSource = ref({ offers: [], timeZone: null, offsetMs: 0, order: null })
	const giftAt = ref(null) // Hour of the last calculation of the gift, on the server clock
	const giftHeld = ref(false) // The payment window is open: the hour does not move

	// Performance: Incrementally maintained aggregates (updated on add/remove/change)
	// This avoids O(n) array reductions on every reactive change
	const _cachedSubtotal = ref(0)
	const _cachedTotalTax = ref(0)
	const _cachedTotalDiscount = ref(0)
	const _cachedTotalPaid = ref(0)

	// Resources
	const updateInvoiceResource = createResource({
		url: "pos_next.api.invoices.update_invoice",
		makeParams(params) {
			return { data: JSON.stringify(params.data) }
		},
		auto: false,
	})

	const submitInvoiceResource = createResource({
		url: "pos_next.api.invoices.submit_invoice",
		makeParams(params) {
			return {
				invoice: JSON.stringify(params.invoice),
				data: JSON.stringify(params.data || {}),
			}
		},
		auto: false,
		onError(error) {
			// Store the full error details for later access
			console.error("submitInvoiceResource onError:", error)

			// Attach the resource's error data to the error object
			if (submitInvoiceResource.error) {
				error.resourceError = submitInvoiceResource.error
			}
		},
	})

	const validateCartItemsResource = createResource({
		url: "pos_next.api.invoices.validate_cart_items",
		makeParams({ items, pos_profile }) {
			return {
				items: JSON.stringify(items),
				pos_profile: pos_profile,
			}
		},
		auto: false,
	})

	const applyOffersResource = createResource({
		url: "pos_next.api.invoices.apply_offers",
		makeParams({ invoice_data, selected_offers }) {
			const params = {
				invoice_data: JSON.stringify(invoice_data),
			}

			if (selected_offers && selected_offers.length) {
				params.selected_offers = JSON.stringify(selected_offers)
			}

			return params
		},
		auto: false,
	})

	const getItemDetailsResource = createResource({
		url: "pos_next.api.items.get_item_details",
		auto: false,
	})

	const getTaxesResource = createResource({
		url: "pos_next.api.pos_profile.get_taxes",
		auto: false,
	})

	const getDefaultCustomerResource = createResource({
		url: "pos_next.api.pos_profile.get_default_customer",
		makeParams({ pos_profile }) {
			return { pos_profile }
		},
		auto: false,
	})

	const cleanupDraftsResource = createResource({
		url: "pos_next.api.invoices.cleanup_old_drafts",
		auto: false,
	})

	// ========================================================================
	// COMPUTED TOTALS - IMPORTANT: Subtotal uses price_list_rate (original price)
	// ========================================================================
	// Formula depends on tax_inclusive mode:
	//
	// TAX EXCLUSIVE (default):
	// - Subtotal: Sum of (price_list_rate × quantity) = net amounts
	// - Tax: Calculated and added on top
	// - Grand Total = Subtotal - Discount + Tax
	//
	// TAX INCLUSIVE:
	// - Subtotal: Sum of (price_list_rate × quantity) = gross amounts (includes tax)
	// - Tax: Extracted from prices (for display only)
	// - Grand Total = Subtotal - Discount (tax already included!)
	//
	// This ensures tax is not double-counted in inclusive mode!
	// ========================================================================
	// Tax and total rounded like the server (ERPNext) so the screen matches the receipt (D28.14)
	const serverTotals = computed(() =>
		cartTaxTotals(
			invoiceItems.value.map((item) => ({
				net: item.amount,
				rate: effectiveTaxRate(taxRules.value, item.item_tax_rate),
			})),
			roundingMethod.value,
		),
	)
	const subtotal = computed(() => _cachedSubtotal.value)
	const totalTax = computed(() =>
		taxInclusive.value ? _cachedTotalTax.value : serverTotals.value.taxTotal,
	)
	// The subtotal stays at the normal price: what an offer saves shows as discount
	const offerSaving = computed(() =>
		invoiceItems.value.reduce((sum, item) => sum + (item.offer_saving || 0), 0),
	)
	const giftSaving = computed(() =>
		invoiceItems.value.reduce((sum, item) => sum + (item.gift_saving || 0), 0),
	)
	const totalDiscount = computed(
		() =>
			_cachedTotalDiscount.value +
			offerSaving.value +
			giftSaving.value +
			(additionalDiscount.value || 0),
	)
	const grandTotal = computed(() => {
		const discount =
			_cachedTotalDiscount.value +
			offerSaving.value +
			giftSaving.value +
			(additionalDiscount.value || 0)

		if (taxInclusive.value) {
			// Tax inclusive: Subtotal already includes tax, so don't add it again
			return _cachedSubtotal.value - discount
		} else {
			// Tax exclusive: net + tax rounded like the server
			return serverTotals.value.grandTotal - (additionalDiscount.value || 0)
		}
	})
	const totalPaid = computed(() => _cachedTotalPaid.value)

	const remainingAmount = computed(() => {
		return grandTotal.value - totalPaid.value
	})

	const canSubmit = computed(() => {
		return (
			invoiceItems.value.length > 0 && remainingAmount.value <= 0.01 // Allow small rounding differences
		)
	})

	// Actions
	function buildLine(item, quantity) {
		const line = {
			item_code: item.item_code,
			item_name: item.item_name,
			rate: item.rate || item.price_list_rate || 0,
			price_list_rate: item.price_list_rate || item.rate || 0,
			quantity: quantity,
			discount_amount: 0,
			discount_percentage: 0,
			tax_amount: 0,
			amount: quantity * (item.rate || item.price_list_rate || 0),
			stock_qty: item.stock_qty || 0,
			image: item.image,
			uom: item.uom || item.stock_uom,
			stock_uom: item.stock_uom,
			conversion_factor: item.conversion_factor || 1,
			warehouse: item.warehouse,
			actual_batch_qty: item.actual_batch_qty || 0,
			has_batch_no: item.has_batch_no || 0,
			has_serial_no: item.has_serial_no || 0,
			batch_no: item.batch_no,
			serial_no: item.serial_no,
			item_uoms: item.item_uoms || [], // Available UOMs for this item
			// Add item_group and brand for offer eligibility checking
			item_group: item.item_group,
			brand: item.brand,
			// Per-item tax from the server (D28.13)
			item_tax_rate: item.item_tax_rate || {},
			item_tax_template: item.item_tax_template || "",
			// SNAP/EBT eligibility from the server (S10.8b)
			snap_eligible: item.snap_eligible ? 1 : 0,
		}
		// Dish options, extras and detail chosen at the register (specs 083b, 085b)
		for (const field of [
			"korvex_choices",
			"korvex_choices_text",
			"korvex_addons",
			"korvex_line_note",
			"korvex_extra_of",
		]) {
			if (typeof item[field] === "string") line[field] = item[field]
		}
		return line
	}

	// The quantity of an extra is always the one of its dish (D-085.13)
	function settleExtras() {
		const fixes = quantityFixes(invoiceItems.value)
		for (const { line, quantity } of fixes) {
			line.quantity = quantity
			recalculateItem(line)
		}
		if (fixes.length > 0) rebuildIncrementalCache()
	}

	// Replaces the extras under a dish with one line per item of `extraItems`
	function setDishExtras(line, extraItems) {
		const old = new Set(extrasOf(invoiceItems.value, line))
		const lines = invoiceItems.value.filter((i) => !old.has(i))
		const at = lines.indexOf(line)
		if (at < 0) return

		const added = (extraItems ?? []).map((item) => {
			const extra = buildLine(item, line.quantity)
			extra.korvex_extra_of = line.item_code
			recalculateItem(extra)
			return extra
		})
		lines.splice(at + 1, 0, ...added)
		invoiceItems.value = lines
		rebuildIncrementalCache()
	}

	function addItem(item, quantity = 1) {
		const itemUom = item.uom || item.stock_uom
		// A linked extra is always appended: it belongs to the dish above it
		const linked = typeof item.korvex_extra_of === "string" && item.korvex_extra_of !== ""
		const existingItem = linked
			? undefined
			: invoiceItems.value.find(
					(i) =>
						i.item_code === item.item_code &&
						i.uom === itemUom &&
						lineKey(i) === lineKey(item),
				)

		if (existingItem) {
			// Store old values before update for incremental cache adjustment
			// Use price_list_rate for subtotal calculations (before discount)
			const oldPriceListRate = existingItem.price_list_rate || existingItem.rate
			const oldAmount = existingItem.quantity * oldPriceListRate
			const oldTax = existingItem.tax_amount || 0
			const oldDiscount = existingItem.discount_amount || 0

			// For serial items, merge the serial numbers
			if (existingItem.has_serial_no && item.serial_no) {
				const existingSerials = existingItem.serial_no
					? existingItem.serial_no.split('\n').filter(s => s.trim())
					: []
				const newSerials = item.serial_no.split('\n').filter(s => s.trim())
				// Combine serials (avoid duplicates)
				const allSerials = [...new Set([...existingSerials, ...newSerials])]
				existingItem.serial_no = allSerials.join('\n')
				// For serial items, quantity must match serial count
				existingItem.quantity = allSerials.length
			} else {
				existingItem.quantity = mergeQuantity(existingItem.quantity, quantity)
			}
			recalculateItem(existingItem)

			// Update cache incrementally (new values - old values)
			// Use price_list_rate for subtotal (before discount)
			const priceListRate = existingItem.price_list_rate || existingItem.rate
			_cachedSubtotal.value +=
				existingItem.quantity * priceListRate - oldAmount
			_cachedTotalTax.value += (existingItem.tax_amount || 0) - oldTax
			_cachedTotalDiscount.value +=
				(existingItem.discount_amount || 0) - oldDiscount
			settleExtras()
		} else {
			const newItem = buildLine(item, quantity)
			invoiceItems.value.push(newItem)
			// Recalculate the newly added item to apply taxes
			recalculateItem(newItem)

			// Update cache incrementally (add new item values)
			// Use price_list_rate for subtotal (before discount)
			const priceListRate = newItem.price_list_rate || newItem.rate
			_cachedSubtotal.value += newItem.quantity * priceListRate
			_cachedTotalTax.value += newItem.tax_amount || 0
			_cachedTotalDiscount.value += newItem.discount_amount || 0
		}
		settleGift()
	}

	/**
	 * Removes an item from the invoice
	 * @param {string} itemCode - The item code to remove
	 * @param {string|null} uom - Optional UOM to match when same item exists with different UOMs.
	 *                            If provided, only removes the item with matching item_code AND uom.
	 *                            If null, removes the first item matching item_code.
	 */
	function removeItem(itemCode, uom = null, key = null) {
		const removed = invoiceItems.value.filter((i) =>
			matchesLine(i, itemCode, uom, key),
		)
		// A dish leaves with its extras (D-085.14)
		const gone = new Set(removed)
		for (const line of removed) {
			for (const extra of extrasOf(invoiceItems.value, line)) gone.add(extra)
		}

		for (const line of gone) {
			// Update cache incrementally (subtract removed item values)
			// Use price_list_rate for subtotal (before discount)
			const priceListRate = line.price_list_rate || line.rate
			_cachedSubtotal.value -= line.quantity * priceListRate
			_cachedTotalTax.value -= line.tax_amount || 0
			_cachedTotalDiscount.value -= line.discount_amount || 0

			// Return serial numbers back to cache if item has serials
			if (line.serial_no && line.has_serial_no) {
				serialStore.returnSerials(line.item_code, line.serial_no)
			}
		}

		invoiceItems.value = invoiceItems.value.filter((i) => !gone.has(i))
		settleGift()
	}

	/**
	 * Updates the quantity of an item in the invoice
	 * @param {string} itemCode - The item code to update
	 * @param {number} quantity - The new quantity value
	 * @param {string|null} uom - Optional UOM to match when same item exists with different UOMs.
	 *                            If provided, only updates the item with matching item_code AND uom.
	 *                            If null, updates the first item matching item_code.
	 */
	function updateItemQuantity(itemCode, quantity, uom = null, key = null) {
		const item = invoiceItems.value.find((i) =>
			matchesLine(i, itemCode, uom, key),
		)

		if (item) {
			// Store old values before update for incremental cache adjustment
			// Use price_list_rate for subtotal calculations (before discount)
			const oldPriceListRate = item.price_list_rate || item.rate
			const oldAmount = item.quantity * oldPriceListRate
			const oldTax = item.tax_amount || 0
			const oldDiscount = item.discount_amount || 0
			const oldQuantity = item.quantity

			const newQuantity = Number.parseFloat(quantity) || 1

			// Handle serial number items - adjust serials when quantity changes
			if (item.has_serial_no && item.serial_no) {
				const serialList = item.serial_no.split('\n').filter(s => s.trim())

				if (newQuantity < oldQuantity) {
					// Quantity decreased - return excess serials to cache
					const serialsToReturn = serialList.slice(newQuantity)
					const serialsToKeep = serialList.slice(0, newQuantity)

					if (serialsToReturn.length > 0) {
						serialStore.returnSerials(itemCode, serialsToReturn)
						item.serial_no = serialsToKeep.join('\n')
					}
				}
				// Note: Increasing quantity for serial items requires selecting new serials
				// which should be handled by reopening the serial dialog
			}

			item.quantity = newQuantity
			recalculateItem(item)

			// Update cache incrementally (new values - old values)
			// Use price_list_rate for subtotal (before discount)
			const priceListRate = item.price_list_rate || item.rate
			_cachedSubtotal.value += item.quantity * priceListRate - oldAmount
			_cachedTotalTax.value += (item.tax_amount || 0) - oldTax
			_cachedTotalDiscount.value += (item.discount_amount || 0) - oldDiscount
			settleExtras()
			settleGift()
		}
	}

	function updateItemRate(itemCode, rate) {
		const item = invoiceItems.value.find((i) => i.item_code === itemCode)
		if (item) {
			// Store old values before update for incremental cache adjustment
			// Use price_list_rate for subtotal calculations (before discount)
			const oldPriceListRate = item.price_list_rate || item.rate
			const oldAmount = item.quantity * oldPriceListRate
			const oldTax = item.tax_amount || 0
			const oldDiscount = item.discount_amount || 0

			item.rate = Number.parseFloat(rate) || 0
			recalculateItem(item)

			// Update cache incrementally (new values - old values)
			// Use price_list_rate for subtotal (before discount)
			const priceListRate = item.price_list_rate || item.rate
			_cachedSubtotal.value += item.quantity * priceListRate - oldAmount
			_cachedTotalTax.value += (item.tax_amount || 0) - oldTax
			_cachedTotalDiscount.value += (item.discount_amount || 0) - oldDiscount
			settleGift()
		}
	}

	function updateItemDiscount(itemCode, discountPercentage) {
		const item = invoiceItems.value.find((i) => i.item_code === itemCode)
		if (item) {
			// Validate discount percentage (0-100)
			let validDiscount = Number.parseFloat(discountPercentage) || 0
			if (validDiscount < 0) validDiscount = 0
			if (validDiscount > 100) validDiscount = 100

			// Store old values before update for incremental cache adjustment
			// Use price_list_rate for subtotal calculations (before discount)
			const oldPriceListRate = item.price_list_rate || item.rate
			const oldAmount = item.quantity * oldPriceListRate
			const oldTax = item.tax_amount || 0
			const oldDiscount = item.discount_amount || 0

			item.discount_percentage = validDiscount
			item.discount_amount = 0 // Let recalculateItem compute it
			recalculateItem(item)

			// Update cache incrementally (new values - old values)
			// Use price_list_rate for subtotal (before discount)
			const priceListRate = item.price_list_rate || item.rate
			_cachedSubtotal.value += item.quantity * priceListRate - oldAmount
			_cachedTotalTax.value += (item.tax_amount || 0) - oldTax
			_cachedTotalDiscount.value += (item.discount_amount || 0) - oldDiscount
			settleGift()
		}
	}

	function calculateDiscountAmount(discount, baseAmount = null) {
		/**
		 * ⭐ SINGLE SOURCE OF TRUTH FOR ALL DISCOUNT CALCULATIONS ⭐
		 *
		 * This function centralizes discount calculation logic.
		 * All components should use this for consistency.
		 *
		 * IMPORTANT: Discounts are ALWAYS calculated on SUBTOTAL (before tax)
		 * This ensures tax is applied AFTER discount, which is the correct order.
		 *
		 * Calculation Order:
		 * 1. Subtotal (item total)
		 * 2. - Discount (calculated here)
		 * 3. = Net Amount
		 * 4. + Tax (on net amount)
		 * 5. = Grand Total
		 *
		 * @param {Object} discount - { percentage, amount, offer }
		 * @param {Number} baseAmount - Base amount to calculate on (defaults to subtotal)
		 * @returns {Number} Calculated discount amount
		 */
		if (!discount) return 0

		const base = baseAmount !== null ? baseAmount : subtotal.value

		if (discount.percentage > 0) {
			// Percentage discount on SUBTOTAL (before tax)
			return (base * discount.percentage) / 100
		} else if (discount.amount > 0) {
			// Fixed amount discount
			return discount.amount
		}

		return 0
	}

	function applyDiscount(discount) {
		/**
		 * Apply discount as Additional Discount (grand total level)
		 * This prevents conflicts with item-level pricing rules
		 * @param {Object} discount - { percentage, amount, name, code, apply_on }
		 */
		if (!discount) return

		// Store coupon code for tracking
		couponCode.value = discount.code || discount.name

		// Use centralized calculation to handle percentage/amount and clamping
		let discountAmount = calculateDiscountAmount(discount, subtotal.value)

		// Clamp discount to subtotal (cannot exceed total)
		if (discountAmount > subtotal.value) {
			discountAmount = subtotal.value
		}

		// Ensure non-negative
		if (discountAmount < 0) {
			discountAmount = 0
		}

		// Apply discount as Additional Discount on grand total
		// This preserves item-level pricing rules while applying coupon discount
		additionalDiscount.value = discountAmount

		// Rebuild cache after applying additional discount
		rebuildIncrementalCache()
	}

	function removeDiscount() {
		/**
		 * Remove additional discount (coupon discount)
		 */
		// Clear additional discount
		additionalDiscount.value = 0

		// Clear coupon code
		couponCode.value = null

		// Rebuild cache after removing discount
		rebuildIncrementalCache()
	}

	// Splits the lines that enter an offer (spec 092b). A line keeps its rate, discount and tax:
	// only its amount and the three offer fields change, so the cached totals stay right.
	// It never calls rebuildIncrementalCache, which calls it.
	function settleOffers() {
		const lines = invoiceItems.value
		const marked = lines.filter((line) => line.offer_pieces)
		if (quantityOffers.value.length === 0 && marked.length === 0) return

		for (const line of marked) {
			for (const field of OFFER_FIELDS) delete line[field]
			recalculateItem(line)
		}
		if (taxInclusive.value) return

		const offers = activeOffers(quantityOffers.value, localToday())
		const plan = planOffers(toOfferLines(lines), offers)
		plan.forEach((pieces, i) => {
			if (!pieces) return
			const line = lines[i]
			const normal = Math.round((line.price_list_rate || line.rate) * 100)
			const paid = pieces.reduce((sum, piece) => sum + piece.qty * piece.unitCents, 0)
			const name = pieces.find((piece) => piece.offer).offer
			line.offer_pieces = pieces
			line.offer_title = offers.find((offer) => offer.name === name).title
			line.offer_saving = (line.quantity * normal - paid) / 100
			line.amount = paid / 100
		})
	}

	function setQuantityOffers(list) {
		if (list.length === 0 && quantityOffers.value.length === 0) return
		quantityOffers.value = list
		rebuildIncrementalCache()
	}

	// Gives one unit of the soda free (spec 094b). As with the offers, a line keeps its rate,
	// discount and tax: only its amount and the three gift fields change.
	function settleGift() {
		const lines = invoiceItems.value
		const marked = lines.filter((line) => line.gift_offer)
		const { offers, timeZone, offsetMs, order } = giftSource.value
		if (offers.length === 0 && !order && marked.length === 0) {
			settleOffers()
			return
		}

		for (const line of marked) {
			for (const field of GIFT_FIELDS) delete line[field]
			recalculateItem(line)
		}
		// The offers first: a soda or a dish inside one does not count
		settleOffers()
		// a phone order keeps the day of the call: the slip already promised it (D-099c3.6)
		if (!giftHeld.value) {
			giftAt.value = callTime(phoneOrder.value, Date.now()) ?? Date.now() + offsetMs
		}
		if (taxInclusive.value) return

		// An app order says what it gives; the day and the minimum are not looked at
		const giftLines = toGiftLines(lines)
		let picked = null
		if (!order) picked = pickGift(giftLines, offers, weekdayIn(timeZone, giftAt.value))
		else if (order.gift) {
			const { product_id, trigger_product_ids } = order.gift
			picked = pickAppGift(giftLines, product_id, trigger_product_ids)
		}
		if (!picked) return

		const line = lines[picked.position]
		const normal = Math.round((line.price_list_rate || line.rate) * 100)
		line.gift_offer = order ? order.gift.offer_id : picked.offer
		line.gift_title = order ? "" : offers.find((offer) => offer.name === picked.offer).title
		line.gift_saving = picked.saving_cents / 100
		line.amount = Math.round(line.quantity * normal - normal) / 100
	}

	function setGiftSource(source) {
		const empty = (value) => value.offers.length === 0 && !value.order
		if (empty(source) && empty(giftSource.value)) return
		giftSource.value = source
		rebuildIncrementalCache()
	}

	function holdGift(held) {
		giftHeld.value = held
	}

	function refreshGift() {
		rebuildIncrementalCache()
	}

	function giftClaimNow() {
		return giftClaim(toRaw(invoiceItems.value), giftAt.value)
	}

	// The lines as they travel: split by price, with the free unit apart
	function offerRows() {
		return expandGift(expandLines(toRaw(invoiceItems.value)))
	}

	function offerClaimNow() {
		return offerClaim(toRaw(invoiceItems.value), Date.now())
	}

	function rebuildIncrementalCache() {
		/**
		 * Rebuild cache from scratch - used when bulk operations modify all items
		 * (e.g., loading tax rules, applying discounts to all items)
		 */
		settleGift()
		_cachedSubtotal.value = 0
		_cachedTotalTax.value = 0
		_cachedTotalDiscount.value = 0

		for (const item of invoiceItems.value) {
			// Use price_list_rate for subtotal (before discount)
			const priceListRate = item.price_list_rate || item.rate
			_cachedSubtotal.value += item.quantity * priceListRate
			_cachedTotalTax.value += item.tax_amount || 0
			_cachedTotalDiscount.value += item.discount_amount || 0
		}

		_cachedTotalPaid.value = 0
		for (const payment of payments.value) {
			_cachedTotalPaid.value += payment.amount || 0
		}
	}

	/**
	 * Recalculates all pricing fields for an invoice item.
	 *
	 * This function is the single source of truth for item-level calculations,
	 * ensuring consistency between UI display and backend invoice data.
	 *
	 * Calculation Flow:
	 * 1. Base Amount    = price_list_rate × quantity
	 * 2. Discount       = Applied based on percentage or fixed amount
	 * 3. Net Amount     = Base Amount - Discount (may include/exclude tax)
	 * 4. Tax Amount     = Calculated based on tax_inclusive mode
	 * 5. Final Amount   = Stored in item.amount for backend processing
	 *
	 * Important Design Decisions:
	 * - item.rate always reflects the original list price (price_list_rate)
	 * - Discounts are stored separately (discount_amount, discount_percentage)
	 * - This allows UI to display original prices with clear discount visibility
	 * - Backend receives calculated net rate (amount/quantity) for accurate totals
	 *
	 * Tax Modes:
	 * - Tax Inclusive: Price includes tax. Extract net = gross / (1 + tax_rate)
	 * - Tax Exclusive: Tax added on top. Tax = net × tax_rate
	 *
	 * @param {Object} item - Invoice item object with quantity, rates, and discount fields
	 */
	function recalculateItem(item) {
		// Determine the base unit price (original list price)
		const priceListRate = item.price_list_rate || item.rate
		const baseAmount = item.quantity * priceListRate

		// Calculate discount from either percentage or fixed amount
		let discountAmount = 0
		if (item.discount_percentage > 0) {
			discountAmount = (baseAmount * item.discount_percentage) / 100
		} else if (item.discount_amount > 0) {
			discountAmount = item.discount_amount
			// Sync percentage when amount is provided directly
			item.discount_percentage =
				baseAmount > 0 ? (discountAmount / baseAmount) * 100 : 0
		}
		item.discount_amount = discountAmount

		// Calculate tax based on inclusive/exclusive mode
		const totalTaxRate = effectiveTaxRate(taxRules.value, item.item_tax_rate)
		let netAmount = 0
		let taxAmount = 0

		if (taxInclusive.value && totalTaxRate > 0) {
			// Tax-inclusive: Work backwards from gross to extract net and tax
			const grossAmount = baseAmount - discountAmount
			netAmount = grossAmount / (1 + totalTaxRate / 100)
			taxAmount = grossAmount - netAmount
		} else {
			// Tax-exclusive: same cents as ERPNext (taxes_and_totals.py:186-196): the unit
			// discount and the unit rate are rounded, then the line net
			const amounts = lineAmounts({
				priceListRate,
				qty: item.quantity,
				discountPercentage: item.discount_percentage,
				method: roundingMethod.value,
			})
			item.discount_percentage = amounts.discountPercentage
			item.discount_amount = amounts.lineDiscount
			item.unit_rate = amounts.unitRate
			netAmount = amounts.net
			taxAmount = (netAmount * totalTaxRate) / 100
		}

		// Update item fields
		item.tax_amount = taxAmount
		item.tax_rate = totalTaxRate
		item.rate = priceListRate  // Preserve original price for display
		item.amount = netAmount    // Net amount for backend calculations
	}

	function addPayment(payment) {
		const amount = Number.parseFloat(payment.amount) || 0
		payments.value.push({
			mode_of_payment: payment.mode_of_payment,
			amount: amount,
			type: payment.type,
		})
		// Update cache incrementally
		_cachedTotalPaid.value += amount
	}

	function removePayment(index) {
		if (payments.value[index]) {
			// Update cache incrementally (subtract removed payment)
			_cachedTotalPaid.value -= payments.value[index].amount || 0
		}
		payments.value.splice(index, 1)
	}

	function updatePayment(index, amount) {
		if (payments.value[index]) {
			// Store old value before update for incremental cache adjustment
			const oldAmount = payments.value[index].amount || 0
			const newAmount = Number.parseFloat(amount) || 0

			payments.value[index].amount = newAmount

			// Update cache incrementally (new value - old value)
			_cachedTotalPaid.value += newAmount - oldAmount
		}
	}

	async function validateStock() {
		/**
		 * Validate stock availability before submission
		 * Returns array of errors if stock is insufficient
		 */
		// Use toRaw() to ensure we get current, non-reactive values (prevents stale cached quantities)
		const rawItems = toRaw(invoiceItems.value)

		const items = rawItems.map((item) => ({
			item_code: item.item_code,
			qty: item.quantity,
			warehouse: item.warehouse,
			conversion_factor: item.conversion_factor || 1,
			stock_qty: item.quantity * (item.conversion_factor || 1),
			is_stock_item: item.is_stock_item !== false, // default to true
		}))

		try {
			const result = await validateCartItemsResource.submit({
				items: items,
				pos_profile: posProfile.value,
			})
			return result || []
		} catch (error) {
			console.error("Stock validation error:", error)
			return []
		}
	}

	async function saveDraft(targetDoctype = "Sales Invoice") {
		/**
		 * Save invoice as draft (Step 1)
		 * This creates the invoice with docstatus=0
		 */
		// Use toRaw() to ensure we get current, non-reactive values (prevents stale cached quantities)
		const rawItems = toRaw(invoiceItems.value)
		const rawPayments = toRaw(payments.value)

		const invoiceData = {
			doctype: targetDoctype,
			pos_profile: posProfile.value,
			posa_pos_opening_shift: posOpeningShift.value,
			customer: customer.value?.name || customer.value,
			items: expandGift(expandLines(rawItems)).map((item) => ({
				item_code: item.item_code,
				item_name: item.item_name,
				qty: item.quantity,
				// IMPORTANT: Rate calculation depends on tax mode and discounts
				// Tax-inclusive mode: Send gross amount (price after discount, before tax extraction)
				//   - With discount: price_list_rate - discount_amount
				//   - Without discount: price_list_rate
				//   ERPNext will extract net amount based on included_in_print_rate flag
				// Tax-exclusive mode: Send net amount (after discount, before tax addition)
				rate: taxInclusive.value
					? ((item.price_list_rate || item.rate) - (item.discount_amount || 0) / (item.quantity || 1))
					: (item.unit_rate ?? (item.quantity > 0 ? item.amount / item.quantity : item.rate)),
				price_list_rate: item.price_list_rate || item.rate,
				uom: item.uom,
				warehouse: item.warehouse,
				batch_no: item.batch_no,
				serial_no: item.serial_no,
				conversion_factor: item.conversion_factor || 1,
				discount_percentage: item.discount_percentage || 0,
				discount_amount: item.discount_amount || 0,
				// Dish options travel only when the line has them; the text is written by the server
				...(lineKey(item) !== "" ? { korvex_choices: item.korvex_choices, ...wireFields(item) } : {}),
				...(item.korvex_offer ? { korvex_offer: item.korvex_offer } : {}),
				...(item.korvex_gift_offer ? { korvex_gift_offer: item.korvex_gift_offer } : {}),
			})),
			payments: rawPayments.map((p) => ({
				mode_of_payment: p.mode_of_payment,
				amount: p.amount,
				type: p.type,
			})),
			discount_amount: additionalDiscount.value || 0,
			coupon_code: couponCode.value,
			is_pos: 1,
			update_stock: 1,
		}

		// Quantity offers used (spec 092b): the server does the sum again
		const claim = targetDoctype === "Sales Invoice" ? offerClaim(rawItems, Date.now()) : null
		if (claim) invoiceData.korvex_offer_claim = claim
		// Gift used (spec 094b), with the hour it was calculated at
		const gift = targetDoctype === "Sales Invoice" ? giftClaim(rawItems, giftAt.value) : null
		if (gift) invoiceData.korvex_gift_claim = gift

		if (targetDoctype === "Sales Order") {
			const today = new Date().toISOString().split('T')[0]
			invoiceData.delivery_date = today
			invoiceData.transaction_date = today
		}

		const result = await updateInvoiceResource.submit({ data: invoiceData })
		return result?.data || result
	}

	async function submitInvoice(targetDoctype = "Sales Invoice", deliveryDate = null, kitchenOrderType = null, bodegaOrderId = null, bodegaLinesRev = null) {
		/**
		 * Two-step submission process:
		 * 1. Create/update draft invoice
		 * 2. Validate stock and submit
		 */
		try {
			// Step 1: Create invoice draft
			// Use toRaw() to ensure we get current, non-reactive values (prevents stale cached quantities)
			const rawItems = toRaw(invoiceItems.value)
			const rawPayments = toRaw(payments.value)
			const rawSalesTeam = toRaw(salesTeam.value)

			const invoiceData = {
				doctype: targetDoctype,
				pos_profile: posProfile.value,
				posa_pos_opening_shift: posOpeningShift.value,
				customer: customer.value?.name || customer.value || fallbackCustomer.value,
				items: expandGift(expandLines(rawItems)).map((item) => ({
					item_code: item.item_code,
					item_name: item.item_name,
					qty: item.quantity,
					// IMPORTANT: Rate calculation depends on tax mode and discounts
					// Tax-inclusive mode: Send gross amount (price after discount, before tax extraction)
					//   - With discount: price_list_rate - discount_amount
					//   - Without discount: price_list_rate
					//   ERPNext will extract net amount based on included_in_print_rate flag
					// Tax-exclusive mode: Send net amount (after discount, before tax addition)
					rate: taxInclusive.value
						? ((item.price_list_rate || item.rate) - (item.discount_amount || 0) / (item.quantity || 1))
						: (item.unit_rate ?? (item.quantity > 0 ? item.amount / item.quantity : item.rate)),
					price_list_rate: item.price_list_rate || item.rate,
					uom: item.uom,
					warehouse: item.warehouse,
					batch_no: item.batch_no,
					serial_no: item.serial_no,
					conversion_factor: item.conversion_factor || 1,
					discount_percentage: item.discount_percentage || 0,
					discount_amount: item.discount_amount || 0,
					// Dish options travel only when the line has them; the text is written by the server
					...(lineKey(item) !== "" ? { korvex_choices: item.korvex_choices, ...wireFields(item) } : {}),
					...(item.korvex_offer ? { korvex_offer: item.korvex_offer } : {}),
					...(item.korvex_gift_offer ? { korvex_gift_offer: item.korvex_gift_offer } : {}),
				})),
				payments: rawPayments.map((p) => ({
					mode_of_payment: p.mode_of_payment,
					amount: p.amount,
					type: p.type,
				})),
				discount_amount: additionalDiscount.value || 0,
				coupon_code: couponCode.value,
				is_pos: 1,
				update_stock: 1, // Critical: Ensures stock is updated
			}

			if (targetDoctype === "Sales Order" && deliveryDate) {
				invoiceData.delivery_date = deliveryDate
			}

			// Counter order for the BODEGA kitchen (spec 031b2): only a valid choice on a Sales Invoice
			if (targetDoctype === "Sales Invoice" && ORDER_TYPES.includes(kitchenOrderType)) {
				invoiceData.korvex_order_type = kitchenOrderType
			}

			// BODEGA app order being charged (spec 031a4): the server validates it on submit
			if (targetDoctype === "Sales Invoice" && typeof bodegaOrderId === "string" && bodegaOrderId) {
				invoiceData.bodega_order_id = bodegaOrderId
				if (Number.isInteger(bodegaLinesRev)) {
					invoiceData.bodega_lines_rev = bodegaLinesRev
				}
			}

			// Age check (spec 090b): the server records it on the invoice
			if (targetDoctype === "Sales Invoice" && ageClaim.value) {
				invoiceData.korvex_age_claim = JSON.stringify(ageClaim.value)
			}

			// Phone order being charged (spec 099c3): the server validates it on submit
			const phoneOrderId = phoneOrder.value?.request_id
			if (targetDoctype === "Sales Invoice" && typeof phoneOrderId === "string" && phoneOrderId) {
				invoiceData.korvex_phone_order = phoneOrderId
			}

			// Quantity offers used (spec 092b): the server does the sum again
			const claim = targetDoctype === "Sales Invoice" ? offerClaim(rawItems, Date.now()) : null
			if (claim) invoiceData.korvex_offer_claim = claim
			// Gift used (spec 094b), with the hour it was calculated at
			const gift = targetDoctype === "Sales Invoice" ? giftClaim(rawItems, giftAt.value) : null
			if (gift) invoiceData.korvex_gift_claim = gift

			// The change of what was sent: an offer list that lands while saving cannot move it
			const change = remainingAmount.value < 0 ? Math.abs(remainingAmount.value) : 0

			// Add sales_team if provided
			if (rawSalesTeam && rawSalesTeam.length > 0) {
				invoiceData.sales_team = rawSalesTeam.map((member) => ({
					sales_person: member.sales_person,
					allocated_percentage: member.allocated_percentage || 0,
				}))
			}

			const draftInvoice = await updateInvoiceResource.submit({
				data: invoiceData,
			})

			let invoiceDoc = draftInvoice
			if (
				draftInvoice &&
				typeof draftInvoice === "object" &&
				"data" in draftInvoice
			) {
				invoiceDoc = draftInvoice.data
			}

			if (!invoiceDoc || !invoiceDoc.name) {
				throw new Error(
					"Failed to create draft invoice - no invoice name returned",
				)
			}

			const submitData = {
				change_amount: change,
			}

			try {
				const result = await submitInvoiceResource.submit({
					invoice: invoiceDoc,
					data: submitData,
				})

				// Check if resource has error (frappe-ui pattern)
				if (submitInvoiceResource.error) {
					const resourceError = submitInvoiceResource.error
					console.error("Submit invoice resource error:", resourceError)

					// Create a detailed error object
					const detailedError = new Error(
						resourceError.message || "Invoice submission failed",
					)
					detailedError.exc_type = resourceError.exc_type
					detailedError._server_messages = resourceError._server_messages
					detailedError.httpStatus = resourceError.httpStatus
					detailedError.messages = resourceError.messages

					throw detailedError
				}

				resetInvoice()
				return result
			} catch (error) {
				// Preserve original error object with all its properties
				console.error("Submit invoice error:", error)
				console.log("submitInvoiceResource.error:", submitInvoiceResource.error)

				// If resource has error data, extract and attach it
				if (submitInvoiceResource.error) {
					const resourceError = submitInvoiceResource.error
					console.log("Resource error details:", {
						exc_type: resourceError.exc_type,
						_server_messages: resourceError._server_messages,
						httpStatus: resourceError.httpStatus,
						messages: resourceError.messages,
						messagesContent: JSON.stringify(resourceError.messages),
						data: resourceError.data,
						exception: resourceError.exception,
						keys: Object.keys(resourceError),
					})

					// The messages array likely contains the detailed error info
					if (resourceError.messages && resourceError.messages.length > 0) {
						console.log("First message:", resourceError.messages[0])
					}

					// Attach all resource error properties to the error
					error.exc_type = resourceError.exc_type || error.exc_type
					error._server_messages = resourceError._server_messages
					error.httpStatus = resourceError.httpStatus
					error.messages = resourceError.messages
					error.exception = resourceError.exception
					error.data = resourceError.data

					console.log("After attaching, error.messages:", error.messages)
				}

				throw error
			}
		} catch (error) {
			// Outer catch to ensure error propagates
			console.error("Submit invoice outer error:", error)
			throw error
		}
	}

	/**
	 * Sets the default customer from POS Profile if available.
	 * This is called when resetting/clearing the cart to auto-select
	 * the default customer configured in the POS Profile.
	 */
	async function setDefaultCustomer() {
		// Reset to null first
		customer.value = null

		// Only fetch default customer if we have a POS Profile
		if (!posProfile.value) {
			return
		}

		try {
			const result = await getDefaultCustomerResource.submit({
				pos_profile: posProfile.value,
			})

			// Set the default customer if one is configured and none was picked meanwhile
			if (result && result.customer && !customer.value) {
				// Create customer object matching the structure from customer selection
				customer.value = {
					name: result.customer,
					customer_name: result.customer_name || result.customer,
					customer_group: result.customer_group,
				}
			}
		} catch (error) {
			// Silently fail - default customer is optional
			console.log("No default customer set in POS Profile")
		}
	}

	/**
	 * Resets the invoice to a clean state.
	 * If a POS Profile is active and has a default customer, it will be pre-selected.
	 */
	function resetInvoice() {
		invoiceItems.value = []
		payments.value = []
		additionalDiscount.value = 0
		couponCode.value = null
		ageClaim.value = null
		phoneOrder.value = null

		// Reset incremental cache
		_cachedSubtotal.value = 0
		_cachedTotalTax.value = 0
		_cachedTotalDiscount.value = 0
		_cachedTotalPaid.value = 0

		// Set default customer from POS Profile if available
		setDefaultCustomer()
	}

	/**
	 * Clears the cart and resets to default state.
	 * If a POS Profile is active and has a default customer, it will be pre-selected.
	 */
	async function clearCart() {
		// Return all serial numbers back to cache before clearing
		for (const item of invoiceItems.value) {
			if (item.has_serial_no && item.serial_no) {
				serialStore.returnSerials(item.item_code, item.serial_no)
			}
		}

		invoiceItems.value = []
		payments.value = []
		additionalDiscount.value = 0
		couponCode.value = null
		ageClaim.value = null
		phoneOrder.value = null

		// Reset incremental cache
		_cachedSubtotal.value = 0
		_cachedTotalTax.value = 0
		_cachedTotalDiscount.value = 0
		_cachedTotalPaid.value = 0

		// Set default customer from POS Profile if available
		setDefaultCustomer()

		// Cleanup old draft invoices (older than 1 hour) in background
		// Skip if offline to avoid network errors
		if (!isOffline()) {
			try {
				await cleanupDraftsResource.submit({
					pos_profile: posProfile.value,
					max_age_hours: 1,
				})
			} catch (error) {
				// Silent fail - don't block cart clearing
				console.warn("Failed to cleanup old drafts:", error)
			}
		}
	}

	async function loadTaxRules(profileName, posSettings = null) {
		/**
		 * Load tax rules from POS Profile and tax inclusive setting from POS Settings
		 */
		try {
			// Offline: keep the last rules in IndexedDB so totals match without network
			const cacheKey = `pos_next_tax_rules:${profileName}`
			let rules
			try {
				const result = await getTaxesResource.submit({ pos_profile: profileName })
				rules = taxRulesFromResponse(result)
				if (rules === null) {
					// Invalid response: keep the stored rules, never overwrite them
					rules = await getSetting(cacheKey, [])
				} else {
					try {
						await setSetting(cacheKey, rules)
					} catch (cacheError) {
						console.warn("Failed to cache tax rules:", cacheError)
					}
				}
			} catch {
				rules = await getSetting(cacheKey, [])
			}
			taxRules.value = rules

			// Load tax inclusive setting from POS Settings if provided
			if (posSettings && posSettings.tax_inclusive !== undefined) {
				taxInclusive.value = posSettings.tax_inclusive || false
			}

			// Rounding method of the site: from the POS Settings, else the one stored for offline use
			const method = normalizeRoundingMethod(posSettings?.rounding_method)
			if (method) {
				roundingMethod.value = method
				try {
					await setSetting(ROUNDING_CACHE_KEY, method)
				} catch (cacheError) {
					console.warn("Failed to cache rounding method:", cacheError)
				}
			} else {
				roundingMethod.value =
					normalizeRoundingMethod(await getSetting(ROUNDING_CACHE_KEY, null)) ?? roundingMethod.value
			}

			// Recalculate all items with new tax rules and tax inclusive setting
			invoiceItems.value.forEach((item) => recalculateItem(item))

			// Rebuild cache after bulk operation
			rebuildIncrementalCache()

			return taxRules.value
		} catch (error) {
			console.error("Error loading tax rules:", error)
			taxRules.value = []
			return []
		}
	}

	function setTaxInclusive(value) {
		/**
		 * Set tax inclusive mode and recalculate all items
		 */
		taxInclusive.value = value

		// Recalculate all items with new tax inclusive setting
		invoiceItems.value.forEach((item) => recalculateItem(item))

		// Rebuild cache after bulk operation
		rebuildIncrementalCache()
	}

	return {
		// State
		invoiceItems,
		customer,
		fallbackCustomer,
		payments,
		salesTeam,
		posProfile,
		posOpeningShift,
		additionalDiscount,
		couponCode,
		ageClaim,
		phoneOrder,
		taxRules,
		taxInclusive,
		roundingMethod,

		// Computed
		subtotal,
		totalTax,
		totalDiscount,
		grandTotal,
		totalPaid,
		remainingAmount,
		canSubmit,

		// Actions
		addItem,
		removeItem,
		updateItemQuantity,
		updateItemRate,
		updateItemDiscount,
		settleExtras,
		setDishExtras,
		calculateDiscountAmount,
		applyDiscount,
		removeDiscount,
		addPayment,
		removePayment,
		updatePayment,
		validateStock,
		saveDraft,
		submitInvoice,
		resetInvoice,
		clearCart,
		setDefaultCustomer,
		loadTaxRules,
		setTaxInclusive,
		recalculateItem,
		rebuildIncrementalCache,
		setQuantityOffers,
		offerRows,
		offerClaimNow,
		setGiftSource,
		holdGift,
		refreshGift,
		giftClaimNow,

		// Resources
		updateInvoiceResource,
		submitInvoiceResource,
		validateCartItemsResource,
		applyOffersResource,
		getItemDetailsResource,
		getTaxesResource,
	}
}
