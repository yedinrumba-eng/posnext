<template>
	<div
		class="flex flex-col bg-gray-50 overflow-x-hidden"
		style="height: 100vh; max-height: 100vh"
	>
		<!-- Loading State -->
		<LoadingSpinner v-if="uiStore.isLoading" />

		<!-- Main App -->
		<template v-else>
			<!-- Header -->
			<POSHeader
				:current-time="shiftStore.currentTime"
				:shift-duration="shiftStore.shiftDuration"
				:has-open-shift="shiftStore.hasOpenShift"
				:profile-name="shiftStore.profileName"
				:user-name="userName"
				:user-image="userImage"
				:is-offline="offlineStore.isOffline"
				:is-syncing="offlineStore.isSyncing"
				:pending-invoices-count="offlineStore.pendingInvoicesCount"
				:is-any-dialog-open="uiStore.isAnyDialogOpen"
				:cache-syncing="itemStore.cacheSyncing"
				:cache-stats="itemStore.cacheStats"
				:stock-sync-active="isStockSyncActive"
				:is-refreshing="stockStore.refreshing"
				@sync-click="handleSyncClick"
				@printer-click="uiStore.showHistoryDialog = true"
				@refresh-click="handleRefresh"
				@clear-cache="handleClearCache"
				@logout="uiStore.showLogoutDialog = true"
			>
				<template #menu-items>
					<button
						v-if="shiftStore.hasOpenShift"
						@click="openShiftDialog(true)"
						class="w-full text-start px-4 py-2.5 text-sm text-gray-700 hover:bg-blue-50 flex items-center gap-3 transition-colors"
					>
						<svg
							class="w-5 h-5 text-blue-600"
							fill="none"
							stroke="currentColor"
							viewBox="0 0 24 24"
						>
							<path
								stroke-linecap="round"
								stroke-linejoin="round"
								stroke-width="2"
								d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
							/>
						</svg>
						<span>{{ __("View Shift") }}</span>
					</button>
					<button
						@click="uiStore.showDraftDialog = true"
						class="w-full text-start px-4 py-2.5 text-sm text-gray-700 hover:bg-purple-50 flex items-center gap-3 transition-colors relative"
					>
						<svg
							class="w-5 h-5 text-purple-600"
							fill="none"
							stroke="currentColor"
							viewBox="0 0 24 24"
						>
							<path
								stroke-linecap="round"
								stroke-linejoin="round"
								stroke-width="2"
								d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
							/>
						</svg>
						<span>{{ __("Draft Invoices") }}</span>
						<span
							v-if="draftsStore.draftsCount > 0"
							class="ms-auto text-xs bg-purple-600 text-white px-1.5 py-0.5 rounded-full"
						>
							{{ draftsStore.draftsCount }}
						</span>
					</button>
					<button
						v-if="appOrders.enabled"
						@click="uiStore.showAppOrdersDialog = true"
						class="w-full text-start px-4 py-2.5 text-sm text-gray-700 hover:bg-purple-50 flex items-center gap-3 transition-colors relative"
					>
						<svg
							class="w-5 h-5 text-purple-600"
							fill="none"
							stroke="currentColor"
							viewBox="0 0 24 24"
						>
							<path
								stroke-linecap="round"
								stroke-linejoin="round"
								stroke-width="2"
								d="M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z"
							/>
						</svg>
						<span>{{ __("App orders") }}</span>
						<span
							v-if="appOrders.toChargeTotal > 0"
							class="ms-auto text-xs bg-purple-600 text-white px-1.5 py-0.5 rounded-full"
						>
							{{ appOrders.toChargeTotal }}
						</span>
					</button>
					<button
						v-if="showPhoneOrders"
						@click="uiStore.showPhoneOrdersDialog = true"
						class="w-full text-start px-4 py-2.5 text-sm text-gray-700 hover:bg-amber-50 flex items-center gap-3 transition-colors relative"
					>
						<svg
							class="w-5 h-5 text-amber-600"
							fill="none"
							stroke="currentColor"
							viewBox="0 0 24 24"
						>
							<path
								stroke-linecap="round"
								stroke-linejoin="round"
								stroke-width="2"
								d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z"
							/>
						</svg>
						<span>{{ __("Orders to charge") }}</span>
						<span
							v-if="phoneOrders.orders.length > 0"
							class="ms-auto text-xs bg-amber-600 text-white px-1.5 py-0.5 rounded-full"
						>
							{{ phoneOrders.orders.length }}
						</span>
					</button>
					<button
						@click="uiStore.showHistoryDialog = true"
						class="w-full text-start px-4 py-2.5 text-sm text-gray-700 hover:bg-indigo-50 flex items-center gap-3 transition-colors"
					>
						<svg
							class="w-5 h-5 text-indigo-600"
							fill="none"
							stroke="currentColor"
							viewBox="0 0 24 24"
						>
							<path
								stroke-linecap="round"
								stroke-linejoin="round"
								stroke-width="2"
								d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
							/>
						</svg>
						<span>{{ __("Invoice History") }}</span>
					</button>
					<button
						v-if="offlineStore.pendingInvoicesCount > 0"
						@click="
							uiStore.showOfflineInvoicesDialog = true;
							offlineStore.loadPendingInvoices();
						"
						class="w-full text-start px-4 py-2.5 text-sm text-gray-700 hover:bg-orange-50 flex items-center gap-3 transition-colors relative"
					>
						<svg
							class="w-5 h-5 text-orange-600"
							fill="none"
							stroke="currentColor"
							viewBox="0 0 24 24"
						>
							<path
								stroke-linecap="round"
								stroke-linejoin="round"
								stroke-width="2"
								d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
							/>
						</svg>
						<span>{{ __("Offline Invoices") }}</span>
						<span
							class="ms-auto text-xs bg-orange-600 text-white px-1.5 py-0.5 rounded-full"
						>
							{{ offlineStore.pendingInvoicesCount }}
						</span>
					</button>
					<button
						v-if="posSettingsStore.allowReturn"
						@click="openReturnDialog"
						class="w-full text-start px-4 py-2.5 text-sm text-gray-700 hover:bg-red-50 flex items-center gap-3 transition-colors"
					>
						<svg
							class="w-5 h-5 text-red-600"
							fill="none"
							stroke="currentColor"
							viewBox="0 0 24 24"
						>
							<path
								stroke-linecap="round"
								stroke-linejoin="round"
								stroke-width="2"
								d="M3 10h10a8 8 0 018 8v2M3 10l6 6m-6-6l6-6"
							/>
						</svg>
						<span>{{ __("Return Invoice") }}</span>
					</button>
				</template>
				<template #additional-actions>
					<button
						@click="handleCloseShift()"
						class="w-full text-start px-4 py-2.5 text-sm text-gray-700 hover:bg-orange-50 flex items-center gap-3 transition-colors"
					>
						<svg
							class="w-5 h-5 text-orange-600"
							fill="none"
							stroke="currentColor"
							viewBox="0 0 24 24"
						>
							<path
								stroke-linecap="round"
								stroke-linejoin="round"
								stroke-width="2"
								d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
							/>
						</svg>
						<span>{{ __("Close Shift") }}</span>
					</button>
					<button
						type="button"
						data-switch-cashier
						v-if="isPinRegisterMode"
						:disabled="cashierSwitching"
						@click="uiStore.showLogoutDialog = true"
						class="w-full text-start px-4 py-2.5 text-sm text-gray-700 hover:bg-orange-50 flex items-center gap-3 transition-colors"
					>
						<span>{{ __("Switch cashier") }}</span>
					</button>
				</template>
			</POSHeader>

			<!-- Bands + content share one height cap: a band shrinks the cart list instead of pushing Checkout under the fixed footer (spec 073k) -->
			<div
				class="flex-1 min-h-0 flex flex-col"
				style="max-height: calc(100vh - 60px - var(--header-height, 60px))"
			>
			<!-- Orders that did not reach the kitchen (spec 031b2) -->
			<KitchenBand :rows="kitchenRows" :busy="kitchenBand.busy" @retry="handleKitchenRetry" @told="handleKitchenTold" :phone-busy="phoneOrders.busy" @phone-retry="handlePhoneRetry" @phone-told="handlePhoneTold" />

			<!-- BODEGA app order loaded in the cart (spec 031a4) -->
			<div v-if="cartStore.appOrder" class="bg-purple-50 border-b border-purple-200 px-4 py-2 text-sm text-purple-800 flex flex-wrap items-center gap-3">
				<span class="font-medium">{{ __("App order {0} · {1}", [appOrderCode(cartStore.appOrder.short_code, cartStore.appOrder.customer_ref), __(fulfillmentText(cartStore.appOrder.fulfillment))]) }}</span>
				<button
					type="button"
					class="underline"
					@click="handleUnlinkAppOrder"
				>
					{{ __("Unlink") }}
				</button>
				<span v-if="appOrders.missing.length > 0" class="text-red-700 font-medium">
					{{ __("Not in the register: {0}. Add them by hand.", [appOrders.missing.join(", ")]) }}
				</span>
			</div>

			<!-- Phone order loaded in the cart (spec 099c3) -->
			<div v-if="cartStore.phoneOrder" class="bg-amber-50 border-b border-amber-200 px-4 py-2 text-sm text-amber-900 flex flex-wrap items-center gap-3">
				<span class="font-medium">{{ __("Charging order {0}", [phoneOrderLabel]) }}</span>
				<button
					type="button"
					class="underline"
					@click="handlePutBack"
				>
					{{ __("Put back") }}
				</button>
				<span v-if="phoneMissing.length > 0" class="text-red-700 font-medium">
					{{ __("Not loaded: {0}. Add them by hand.", [phoneMissing.join(", ")]) }}
				</span>
			</div>

			<!-- Main Content: Responsive Layout -->
			<div
				v-if="shiftStore.hasOpenShift"
				class="flex-1 min-h-0 flex overflow-hidden relative"
			>
				<!-- Icon-Only Management Slider - Always Visible -->
				<ManagementSlider :can-edit-settings="canEditSettings" :can-lookup-stock="canLookupStock" @menu-clicked="handleManagementMenuClick" />

				<!-- Main Content Container -->
				<div
					ref="containerRef"
					class="flex-1 flex flex-col lg:flex-row overflow-hidden relative"
				>
					<!-- Mobile Tab Navigation -->
					<div
						class="lg:hidden bg-white border-b border-gray-200 flex shadow-sm sticky top-0 z-[100]"
					>
						<button
							@click="handleTabSwitch('items')"
							:class="[
								'flex-1 px-3 py-3 text-sm font-semibold transition-[color,background-color,border-color] duration-100 relative touch-manipulation',
								uiStore.mobileActiveTab === 'items'
									? 'text-blue-600 border-b-3 border-blue-600 bg-blue-50'
									: 'text-gray-600 hover:text-gray-800 hover:bg-gray-50 active:bg-gray-100',
							]"
							:aria-label="__('View items')"
							:aria-selected="uiStore.mobileActiveTab === 'items'"
							role="tab"
						>
							<div class="flex items-center justify-center gap-1.5">
								<svg
									class="w-5 h-5"
									fill="none"
									stroke="currentColor"
									viewBox="0 0 24 24"
								>
									<path
										stroke-linecap="round"
										stroke-linejoin="round"
										stroke-width="2"
										d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4"
									/>
								</svg>
								<span>{{ __("Items") }}</span>
							</div>
						</button>
						<button
							@click="handleTabSwitch('cart')"
							:class="[
								'flex-1 px-3 py-3 text-sm font-semibold transition-[color,background-color,border-color] duration-100 relative touch-manipulation',
								uiStore.mobileActiveTab === 'cart'
									? 'text-blue-600 border-b-3 border-blue-600 bg-blue-50'
									: 'text-gray-600 hover:text-gray-800 hover:bg-gray-50 active:bg-gray-100',
							]"
							:aria-label="__('View cart')"
							:aria-selected="uiStore.mobileActiveTab === 'cart'"
							role="tab"
						>
							<div class="flex items-center justify-center gap-1.5">
								<svg
									class="w-5 h-5"
									fill="none"
									stroke="currentColor"
									viewBox="0 0 24 24"
								>
									<path
										stroke-linecap="round"
										stroke-linejoin="round"
										stroke-width="2"
										d="M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z"
									/>
								</svg>
								<span>{{ __("Cart") }}</span>
								<span
									v-if="cartStore.itemCount > 0"
									class="bg-blue-600 text-white text-[10px] font-bold rounded-full min-w-[20px] h-5 px-1.5 flex items-center justify-center shadow-sm"
								>
									{{ cartStore.itemCount }}
								</span>
							</div>
						</button>
					</div>

					<!-- Left: Items Selector (Desktop) / Tab Content (Mobile) -->
					<keep-alive>
						<div
							v-if="uiStore.isDesktop || uiStore.mobileActiveTab === 'items'"
							:style="{
								width: uiStore.isDesktop ? uiStore.leftPanelWidth + 'px' : '100%',
							}"
							:class="[
								'flex flex-col bg-white overflow-hidden',
								uiStore.isDesktop ? 'flex-shrink-0' : 'flex-1',
							]"
							style="contain: layout style paint"
						>
							<ItemsSelector
								ref="itemsSelectorRef"
								:pos-profile="shiftStore.profileName"
								:cart-items="cartStore.invoiceItems"
								:currency="shiftStore.profileCurrency"
								:scan-queue="scanQueue"
								:can-lookup-stock="canLookupStock"
								:quick-item-enabled="quickItem.setup.enabled && !offlineStore.isOffline"
								@item-selected="handleItemSelected"
								@add-missing="openQuickItem($event, false)"
							/>
						</div>
					</keep-alive>

					<!-- Draggable Divider (Desktop Only) -->
					<div
						v-if="uiStore.isDesktop"
						ref="dividerRef"
						role="separator"
						aria-orientation="vertical"
						@pointerdown="startResize"
						class="w-1 bg-gray-200 hover:bg-blue-400 cursor-col-resize relative flex-shrink-0 transition-[background-color] duration-100 hidden lg:block"
						:class="{
							'bg-blue-500': uiStore.isResizing,
							'pointer-events-none opacity-0': uiStore.isAnyDialogOpen,
							'z-[1]': !uiStore.isAnyDialogOpen,
						}"
					>
						<div
							class="absolute inset-y-0 -left-2 -right-2"
							style="cursor: col-resize"
						></div>
						<div
							class="absolute top-1/2 left-1/2 transform -translate-x-1/2 -translate-y-1/2 w-1 h-12 bg-gray-400 rounded-full"
							:class="{
								'bg-blue-600': uiStore.isResizing,
								'bg-blue-500': !uiStore.isResizing,
							}"
							style="transition: background-color 0.1s ease; opacity: 0.8"
						></div>
					</div>

					<!-- Right: Invoice Cart (Desktop) / Tab Content (Mobile) -->
					<keep-alive>
						<div
							v-if="uiStore.isDesktop || uiStore.mobileActiveTab === 'cart'"
							:class="[
								'flex flex-col bg-gray-50 overflow-hidden',
								uiStore.isDesktop ? 'flex-1' : 'flex-1',
							]"
							style="min-width: 300px; contain: layout style paint"
						>
							<InvoiceCart
								:items="cartStore.invoiceItems"
								:customer="cartStore.customer"
								:subtotal="cartStore.subtotal"
								:allow-return="posSettingsStore.allowReturn"
								:is-age-restricted="ageCheck.isRestricted"
								:minimum-age="ageCheck.setup.minimum_age"
								:opens-options="opensOptions"
								:tax-amount="cartStore.totalTax"
								:discount-amount="cartStore.totalDiscount"
								:grand-total="cartStore.grandTotal"
								:pos-profile="shiftStore.profileName"
								:currency="shiftStore.profileCurrency"
								:applied-offers="cartStore.appliedOffers"
								:warehouses="profileWarehouses"
								@update-quantity="cartStore.updateItemQuantity"
								@remove-item="
									(itemCode, uom, key) => cartStore.removeItem(itemCode, uom, key)
								"
								@select-customer="handleCustomerSelected"
								@create-customer="handleCreateCustomer"
								@edit-customer="handleEditCustomer"
								@proceed-to-payment="handleProceedToPayment"
								@clear-cart="handleClearCart"
								@save-draft="handleSaveDraft"
								@apply-coupon="uiStore.showCouponDialog = true"
								@show-offers="uiStore.showOffersDialog = true"
								@remove-offer="
									(offer) =>
										cartStore.removeOffer(
											offer,
											shiftStore.currentProfile,
											offersDialogRef.value
										)
								"
								@update-uom="cartStore.changeItemUOM"
								@edit-item="handleEditItem"
								@change-options="handleChangeOptions"
								@view-shift="openShiftDialog(true)"
								@show-drafts="uiStore.showDraftDialog = true"
								@show-history="uiStore.showHistoryDialog = true"
								@show-return="openReturnDialog"
								@close-shift="handleCloseShift()"
								@show-app-orders="uiStore.showAppOrdersDialog = true"
								@show-phone-orders="uiStore.showPhoneOrdersDialog = true"
								:show-send-to-kitchen="showSendToKitchen"
								@send-to-kitchen="handleSendToKitchen"
							/>
						</div>
					</keep-alive>

					<!-- Mobile Floating Cart Button -->
					<button
						v-if="
							!uiStore.isDesktop &&
							uiStore.mobileActiveTab === 'items' &&
							cartStore.itemCount > 0
						"
						@click="uiStore.setMobileTab('cart')"
						class="lg:hidden fixed bottom-20 end-4 bg-gradient-to-r from-blue-600 to-blue-700 text-white rounded-full p-4 shadow-2xl hover:shadow-3xl hover:from-blue-700 hover:to-blue-800 active:from-blue-800 active:to-blue-900 transition-[background,box-shadow,transform] duration-200 z-50 touch-manipulation active:scale-95 ring-4 ring-blue-100"
						:aria-label="__('View cart with {0} items', [cartStore.itemCount])"
					>
						<div class="relative">
							<svg
								class="w-7 h-7"
								fill="none"
								stroke="currentColor"
								viewBox="0 0 24 24"
								stroke-width="2.5"
							>
								<path
									stroke-linecap="round"
									stroke-linejoin="round"
									d="M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z"
								/>
							</svg>
							<span
								class="absolute -top-2 -end-2 bg-red-500 text-white text-xs font-bold rounded-full min-w-[22px] h-[22px] px-1 flex items-center justify-center shadow-lg animate-pulse"
							>
								{{ cartStore.itemCount }}
							</span>
						</div>
					</button>

					<!-- PWA Install Badge (Mobile Only) -->
					<InstallAppBadge />
				</div>
			</div>

			<!-- No Shift Placeholder -->
			<div
				v-else
				class="flex-1 min-h-0 flex items-center justify-center bg-gray-50"
			>
				<div class="text-center">
					<div
						class="mx-auto flex items-center justify-center h-24 w-24 rounded-full bg-blue-100"
					>
						<svg
							class="h-12 w-12 text-blue-600"
							fill="none"
							stroke="currentColor"
							viewBox="0 0 24 24"
						>
							<path
								stroke-linecap="round"
								stroke-linejoin="round"
								stroke-width="2"
								d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
							/>
						</svg>
					</div>
					<h3 class="mt-4 text-lg font-medium text-gray-900">
						{{ __("Welcome to POS Next") }}
					</h3>
					<p class="mt-2 text-sm text-gray-500">
						{{ __("Please open a shift to start making sales") }}
					</p>
					<Button
						variant="solid"
						theme="blue"
						@click="openShiftDialog(false)"
						class="mt-6"
					>
						{{ __("Open Shift") }}
					</Button>
				</div>
			</div>
			</div>

			<!-- Payment Dialog -->
		<PaymentDialog
			v-model="uiStore.showPaymentDialog"
			:grand-total="cartStore.grandTotal"
			:subtotal="cartStore.subtotal"
			:pos-profile="shiftStore.profileName"
			:currency="shiftStore.profileCurrency"
			:is-offline="offlineStore.isOffline"
			:allow-partial-payment="posSettingsStore.allowPartialPayment"
			:allow-credit-sale="posSettingsStore.allowCreditSale"
			:receipt-choice="receiptChoice"
			:customer="cartStore.customer"
			:company="shiftStore.profileCompany"
			:additional-discount="cartStore.additionalDiscount"
			:items="cartStore.invoiceItems"
			:tax-amount="cartStore.totalTax"
			:discount-amount="cartStore.totalDiscount"
			:target-doctype="cartStore.targetDoctype"
			:kitchen-item-groups="kitchenBand.kitchenItemGroups"
			:app-order="cartStore.appOrder"
			:phone-order="cartStore.phoneOrder"
			:app-order-missing="appOrders.missing"
			:driver-card-mode="appOrders.driverCardMode"
			@payment-completed="handlePaymentCompleted"
			@update-additional-discount="handleAdditionalDiscountUpdate"
		/>

			<!-- Customer Selection Dialog -->
			<CustomerDialog
				v-model="uiStore.showCustomerDialog"
				:pos-profile="shiftStore.profileName"
				@customer-selected="handleCustomerSelected"
			/>

			<!-- Shift Opening Dialog -->
			<ShiftOpeningDialog
				v-model="uiStore.showOpenShiftDialog"
				:view-only="shiftViewOnly"
				@shift-opened="handleShiftOpened"
			/>

			<!-- Shift Closing Dialog -->
			<ShiftClosingDialog
				v-model="uiStore.showCloseShiftDialog"
				:opening-shift="shiftStore.currentShift?.name"
				@shift-closed="handleShiftClosed"
			/>

			<!-- Draft Invoices Dialog -->
			<DraftInvoicesDialog
				v-model="uiStore.showDraftDialog"
				:currency="shiftStore.profileCurrency"
				@load-draft="handleLoadDraft"
				@drafts-updated="draftsStore.updateDraftsCount"
			/>

			<!-- App Orders Dialog (spec 031a4) -->
			<AppOrdersDialog
				v-model="uiStore.showAppOrdersDialog"
				:to-charge="appOrders.toCharge"
				:cancelled-after-charge="appOrders.cancelledAfterCharge"
				:lines-changed-after-charge="appOrders.linesChangedAfterCharge"
				:sync="appOrders.sync"
				:is-offline="offlineStore.isOffline"
				:cart-empty="cartStore.isEmpty"
				:busy="appOrderBusy"
				:to-charge-total="appOrders.toChargeTotal"
				:truncated="appOrders.toChargeTruncated"
				:unresolved="appOrders.unresolved"
				:currency="shiftStore.profileCurrency"
				:today="localToday()"
				@charge="handleChargeAppOrder"
			/>

			<!-- Return Invoice Dialog -->
			<ReturnInvoiceDialog
				v-model="uiStore.showReturnDialog"
				:pos-profile="shiftStore.profileName"
				:pos-opening-shift="shiftStore.currentShift?.name"
				:currency="shiftStore.profileCurrency"
				@return-created="handleReturnCreated"
			/>

			<!-- Coupon Dialog -->
			<CouponDialog
				v-model="uiStore.showCouponDialog"
				:subtotal="cartStore.subtotal"
				:items="cartStore.invoiceItems"
				:pos-profile="shiftStore.profileName"
				:customer="cartStore.customer?.name || cartStore.customer"
				:company="shiftStore.profileCompany"
				:currency="shiftStore.profileCurrency"
				:applied-coupon="cartStore.appliedCoupon"
				@discount-applied="handleDiscountApplied"
				@discount-removed="handleDiscountRemoved"
			/>

			<!-- Offers Dialog -->
			<OffersDialog
				ref="offersDialogRef"
				v-model="uiStore.showOffersDialog"
				:subtotal="cartStore.subtotal"
				:items="cartStore.invoiceItems"
				:pos-profile="shiftStore.profileName"
				:customer="cartStore.customer?.name || cartStore.customer"
				:company="shiftStore.profileCompany"
				:currency="shiftStore.profileCurrency"
				:applied-offers="cartStore.appliedOffers"
				@apply-offer="handleApplyOffer"
				@remove-offer="
					(offer) =>
						cartStore.removeOffer(
							offer,
							shiftStore.currentProfile,
							offersDialogRef.value
						)
				"
			/>

			<!-- Batch/Serial Dialog -->
			<BatchSerialDialog
				v-model="uiStore.showBatchSerialDialog"
				:item="cartStore.pendingItem"
				:quantity="cartStore.pendingItemQty"
				:warehouse="shiftStore.profileWarehouse"
				@batch-serial-selected="handleBatchSerialSelected"
			/>

			<!-- Generic Item Selection Dialog -->
			<ItemSelectionDialog
				v-model="uiStore.showItemSelectionDialog"
				:item="cartStore.pendingItem"
				:mode="cartStore.selectionMode"
				:pos-profile="shiftStore.profileName"
				:currency="shiftStore.profileCurrency"
				@option-selected="handleOptionSelected"
			/>

			<!-- Typed weight dialog (S9.1) -->
			<WeightDialog
				v-model="weightDialogOpen"
				:item="weightItem"
				:currency="shiftStore.profileCurrency"
				@confirm="handleWeightConfirmed"
			/>

			<!-- Dish options window (spec 083b) -->
			<ItemOptionsDialog
				v-model="optionsDialogOpen"
				:item="optionsItem"
				:groups="optionsGroups"
				:last-step="optionsLastStep"
				:initial="optionsInitial"
				:currency="shiftStore.profileCurrency"
				@confirm="handleOptionsConfirmed"
			/>

			<!-- ID check before the payment (spec 090b) -->
			<AgeCheckDialog
				:model-value="ageCheckOpen"
				:minimum-age="ageCheck.setup.minimum_age"
				:items="ageRestrictedLines"
				:app-order="Boolean(cartStore.appOrder)"
				@update:model-value="(open) => open || closeAgeCheck()"
				@confirm="confirmAge"
				@remove="removeRestricted"
			/>

			<!-- Send to kitchen, pay later (spec 099c) -->
			<PhoneOrderSendDialog
				:show="phoneSendOpen"
				:total="phoneTotal"
				:currency="shiftStore.profileCurrency"
				:open-orders="phoneAddable"
				:has-kitchen="hasKitchenLines(cartStore.invoiceItems, kitchenBand.kitchenItemGroups)"
				:delivery-short-cents="deliveryShort(cartStore.invoiceItems, phoneOrders.deliveryMinCents)"
				:delivery-min-cents="phoneOrders.deliveryMinCents"
				:busy="phoneOrders.sending"
				:unsure="phoneOrders.pendingSend?.unsure === true"
				:error="phoneSendError"
				:offline="offlineStore.isOffline"
				@update:show="phoneSendOpen = $event"
				@send="handlePhoneSend"
			/>

			<!-- Open phone orders (spec 099c2) -->
			<PhoneOrdersDialog
				:show="uiStore.showPhoneOrdersDialog"
				:orders="phoneOrders.orders"
				:max-age-hours="phoneOrders.maxAgeHours"
				:currency="shiftStore.profileCurrency"
				:offline="offlineStore.isOffline"
				:busy="phoneOrders.busy"
				@update:show="uiStore.showPhoneOrdersDialog = $event"
				@void="handlePhoneVoid"
				:can-charge="cartStore.targetDoctype === 'Sales Invoice'"
				@charge="handleChargePhoneOrder"
				@left="handlePhoneOrderLeft"
				@reprint="handlePhoneOrderReprint"
			/>

			<!-- New product at the register (spec 086b) -->
			<QuickItemDialog
				:model-value="quickItemOpen"
				:mode="quickItemMode"
				:code="quickItemCode"
				:item="quickItemFound"
				:groups="quickItem.setup.groups"
				:max-price-cents="quickItem.setup.max_price_cents"
				:uom="quickItem.setup.uom"
				:size-max="quickItem.setup.size_max"
				:suggestion="quickItemSuggestion"
				:currency="shiftStore.profileCurrency"
				:saving="quickItemSaving"
				:error-text="quickItemErrorText"
				@update:model-value="(open) => open || closeQuickItem()"
				@save="saveQuickItem"
			/>

			<!-- Invoice History Dialog -->
			<InvoiceHistoryDialog
				v-model="uiStore.showHistoryDialog"
				:pos-profile="shiftStore.profileName"
				:currency="shiftStore.profileCurrency"
				:allow-return="posSettingsStore.allowReturn"
				@create-return="handleCreateReturnFromHistory"
				@view-invoice="handleViewInvoice"
				@print-invoice="handlePrintInvoice"
			/>

			<!-- Offline Invoices Dialog -->
			<OfflineInvoicesDialog
				v-model="uiStore.showOfflineInvoicesDialog"
				:is-offline="offlineStore.isOffline"
				:pending-invoices="offlineStore.pendingInvoicesList"
				:is-syncing="offlineStore.isSyncing"
				:currency="shiftStore.profileCurrency"
				@sync-all="handleSyncAll"
				:allow-delete="posSettingsStore.allowDeleteOfflineInvoice"
				@delete-invoice="handleDeleteOfflineInvoice"
				@edit-invoice="handleEditOfflineInvoice"
				@refresh="offlineStore.loadPendingInvoices"
			/>

			<!-- Create/Edit Customer Dialog -->
			<CreateCustomerDialog
				v-model="uiStore.showCreateCustomerDialog"
				:pos-profile="shiftStore.profileName"
				:initial-name="uiStore.initialCustomerName"
				:customer="editCustomer"
				@customer-created="handleCustomerCreated"
				@customer-updated="handleCustomerUpdated"
			/>

			<!-- Promotion Management -->
			<PromotionManagement
				v-model="showPromotionManagement"
				:pos-profile="shiftStore.profileName"
				:company="shiftStore.profileCompany"
				:currency="shiftStore.profileCurrency"
				@promotion-saved="handlePromotionSaved"
			/>

			<!-- POS Settings -->
			<POSSettings
				v-model="showPOSSettings"
				:pos-profile="shiftStore.profileName"
				:current-warehouse="shiftStore.profileWarehouse"
				@warehouse-changed="handleWarehouseChanged"
			/>

			<!-- Stock Lookup Dialog (Products Menu) -->
			<WarehouseAvailabilityDialog
				v-model="showStockLookup"
				mode="search"
				:pos-profile="shiftStore.profileName"
				:company="shiftStore.profileCompany"
			/>

			<!-- Invoice Management -->
			<InvoiceManagement
				v-model="showInvoiceManagement"
				:pos-profile="shiftStore.profileName"
				:currency="shiftStore.profileCurrency"
				:history-invoices="invoiceHistoryData"
				:draft-invoices="draftsStore.drafts"
				@view-invoice="handleViewInvoice"
				@print-invoice="handlePrintInvoice"
				@load-draft="handleLoadDraftFromManagement"
				@delete-draft="handleDeleteDraft"
				@refresh-history="loadInvoiceHistoryData"
			/>

			<!-- Invoice Detail Dialog -->
			<InvoiceDetailDialog
				v-model="showInvoiceDetail"
				:invoice-name="selectedInvoiceForView"
				:pos-profile="shiftStore.profileName"
				:currency="shiftStore.profileCurrency"
				@print-invoice="handlePrintInvoice"
			/>

			<!-- Clear Cart Confirmation Dialog -->
			<Dialog
				v-model="uiStore.showClearCartDialog"
				:options="{ title: __('Clear Cart?'), size: 'xs' }"
			>
				<template #body-content>
					<div class="py-3">
						<p class="text-sm text-gray-600">
							{{ __("Remove all {0} items from cart?", [cartStore.itemCount]) }}
						</p>
					</div>
				</template>
				<template #actions>
					<div class="flex gap-2 w-full">
						<Button
							class="flex-1"
							variant="subtle"
							@click="uiStore.showClearCartDialog = false"
						>
							{{ __("Cancel") }}
						</Button>
						<Button
							class="flex-1"
							variant="solid"
							theme="red"
							@click="confirmClearCart"
						>
							{{ __("Clear All") }}
						</Button>
					</div>
				</template>
			</Dialog>

			<!-- Logout Confirmation Dialog -->
			<Dialog
				v-model="uiStore.showLogoutDialog"
				:options="{ title: __('Sign Out Confirmation'), size: 'md' }"
				:dismissable="!(session.logout.loading || cashierSwitching)"
				:disable-outside-click-to-close="cashierSwitching"
			>
				<template #body-content>
					<!-- WITH SHIFT OPEN -->
					<div v-if="shiftStore.hasOpenShift" class="px-4 py-5">
						<div class="text-center mb-6">
							<div
								class="mx-auto flex items-center justify-center h-16 w-16 rounded-full bg-gradient-to-br from-red-100 to-red-200 shadow-md mb-4"
							>
								<svg
									class="h-8 w-8 text-red-600"
									fill="none"
									stroke="currentColor"
									viewBox="0 0 24 24"
								>
									<path
										stroke-linecap="round"
										stroke-linejoin="round"
										stroke-width="2"
										d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
									/>
								</svg>
							</div>
							<h3 class="text-lg font-bold text-red-600 mb-2">
								{{ __("Your Shift is Still Open!") }}
							</h3>
							<p class="text-sm text-gray-600 max-w-sm mx-auto">
								{{
									__("Close your shift first to save all transactions properly")
								}}
							</p>
						</div>

						<!-- Action Buttons -->
						<div class="space-y-3 max-w-md mx-auto">
							<!-- Recommended Action - BLUE -->
							<button
								@click="logoutWithCloseShift"
								:disabled="session.logout.loading || cashierSwitching"
								class="w-full flex items-center justify-center px-5 py-4 bg-gradient-to-r from-blue-600 to-blue-700 hover:from-blue-700 hover:to-blue-800 text-white font-semibold rounded-lg shadow-lg hover:shadow-blue-500/30 transition-[background,box-shadow,opacity,transform] duration-200 disabled:opacity-50 disabled:cursor-not-allowed transform hover:scale-[1.02] active:scale-[0.98]"
							>
								<svg
									class="w-5 h-5 me-2"
									fill="none"
									stroke="currentColor"
									viewBox="0 0 24 24"
								>
									<path
										stroke-linecap="round"
										stroke-linejoin="round"
										stroke-width="2"
										d="M9 12l2 2 4-4M7.835 4.697a3.42 3.42 0 001.946-.806 3.42 3.42 0 014.438 0 3.42 3.42 0 001.946.806 3.42 3.42 0 013.138 3.138 3.42 3.42 0 00.806 1.946 3.42 3.42 0 010 4.438 3.42 3.42 0 00-.806 1.946 3.42 3.42 0 01-3.138 3.138 3.42 3.42 0 00-1.946.806 3.42 3.42 0 01-4.438 0 3.42 3.42 0 00-1.946-.806 3.42 3.42 0 01-3.138-3.138 3.42 3.42 0 00-.806-1.946 3.42 3.42 0 010-4.438 3.42 3.42 0 00.806-1.946 3.42 3.42 0 013.138-3.138z"
									/>
								</svg>
								{{ __("Close Shift & Sign Out") }}
							</button>

							<!-- Alternative Actions -->
							<div class="grid grid-cols-2 gap-2">
								<button
									@click="confirmLogout"
									:disabled="session.logout.loading || cashierSwitching"
									class="px-4 py-3 bg-gradient-to-r from-red-500 to-red-600 hover:from-red-600 hover:to-red-700 text-white font-semibold text-sm rounded-lg shadow-md hover:shadow-red-500/30 transition-[background,box-shadow,opacity] duration-200 disabled:opacity-50 disabled:cursor-not-allowed"
								>
									{{ __("Skip & Sign Out") }}
								</button>
								<button
									@click="uiStore.showLogoutDialog = false"
									:disabled="session.logout.loading || cashierSwitching"
									class="px-4 py-3 bg-white hover:bg-gray-50 text-gray-700 font-semibold text-sm rounded-lg transition-[background-color,border-color,opacity] duration-200 disabled:opacity-50 disabled:cursor-not-allowed border border-gray-300 hover:border-gray-400"
								>
									{{ __("Cancel") }}
								</button>
							</div>
						</div>
					</div>

					<!-- WITHOUT SHIFT (Simple confirmation) -->
					<div v-else class="px-4 py-5">
						<div class="text-center mb-6">
							<div
								class="mx-auto flex items-center justify-center h-16 w-16 rounded-full bg-gradient-to-br from-red-100 to-red-200 shadow-md mb-4"
							>
								<svg
									class="h-8 w-8 text-red-600"
									fill="none"
									stroke="currentColor"
									viewBox="0 0 24 24"
								>
									<path
										stroke-linecap="round"
										stroke-linejoin="round"
										stroke-width="2"
										d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1"
									/>
								</svg>
							</div>
							<h3 class="text-lg font-bold text-red-600 mb-2">
								{{ __("Sign Out?") }}
							</h3>
							<p class="text-sm text-gray-600">
								{{ __("You will be logged out of POS Next") }}
							</p>
						</div>

						<div class="grid grid-cols-2 gap-3 max-w-sm mx-auto">
							<button
								@click="uiStore.showLogoutDialog = false"
								:disabled="session.logout.loading || cashierSwitching"
								class="px-5 py-4 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-lg shadow-md hover:shadow-blue-500/30 transition-[background-color,box-shadow,opacity,transform] duration-200 disabled:opacity-50 transform hover:scale-[1.02] active:scale-[0.98]"
							>
								{{ __("Cancel") }}
							</button>
							<button
								@click="confirmLogout"
								:disabled="session.logout.loading || cashierSwitching"
								class="px-5 py-4 bg-gradient-to-r from-red-600 to-red-700 hover:from-red-700 hover:to-red-800 text-white font-semibold rounded-lg shadow-lg hover:shadow-red-500/30 transition-[background,box-shadow,opacity,transform] duration-200 disabled:opacity-50 disabled:cursor-not-allowed transform hover:scale-[1.02] active:scale-[0.98]"
							>
								<span v-if="!(session.logout.loading || cashierSwitching)">{{ __("Sign Out") }}</span>
								<span v-else class="flex items-center justify-center">
									<svg
										class="animate-spin h-5 w-5 me-2"
										fill="none"
										viewBox="0 0 24 24"
									>
										<circle
											class="opacity-25"
											cx="12"
											cy="12"
											r="10"
											stroke="currentColor"
											stroke-width="4"
										></circle>
										<path
											class="opacity-75"
											fill="currentColor"
											d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
										></path>
									</svg>
									{{ __("Signing Out...") }}
								</span>
							</button>
						</div>
					</div>
				</template>
			</Dialog>

			<Teleport to="body">
				<div
					v-if="cashierSwitching"
					data-switch-overlay
					role="status"
					class="fixed inset-0 flex items-center justify-center"
					style="z-index: 1000; pointer-events: auto; background: rgba(0, 0, 0, 0.4)"
				>
					<span class="rounded-lg bg-white px-5 py-3 text-sm font-semibold text-gray-700 shadow-lg">
						{{ __("Signing Out...") }}
					</span>
				</div>
			</Teleport>

			<!-- Success Dialog -->
			<Dialog
				v-model="uiStore.showSuccessDialog"
				:options="{ title: __('Invoice Created Successfully'), size: 'md' }"
			>
				<template #body-content>
					<div class="text-center py-6">
						<div
							class="mx-auto flex items-center justify-center h-12 w-12 rounded-full bg-green-100"
						>
							<svg
								class="h-6 w-6 text-green-600"
								fill="none"
								stroke="currentColor"
								viewBox="0 0 24 24"
							>
								<path
									stroke-linecap="round"
									stroke-linejoin="round"
									stroke-width="2"
									d="M5 13l4 4L19 7"
								/>
							</svg>
						</div>
						<h3 class="mt-4 text-lg font-medium text-gray-900">
							{{
								__("Invoice {0} created successfully!", [uiStore.lastInvoiceName])
							}}
						</h3>
						<p class="mt-2 text-sm text-gray-500">
							{{ __("Paid: {0}", [formatCurrency(uiStore.lastPaidAmount)]) }}
						</p>
					</div>
				</template>
				<template #actions>
					<div class="flex gap-2">
						<Button variant="subtle" @click="uiStore.showSuccessDialog = false">
							{{ __("Close") }}
						</Button>
						<Button
							variant="solid"
							theme="blue"
							@click="
								() => {
									handlePrintInvoice({ name: uiStore.lastInvoiceName });
									uiStore.showSuccessDialog = false;
								}
							"
						>
							{{ __("Print Invoice") }}
						</Button>
					</div>
				</template>
			</Dialog>

			<!-- Error Dialog -->
			<Dialog
				v-model="uiStore.showErrorDialog"
				:options="{ title: uiStore.errorDialogTitle || __('Error'), size: 'md' }"
			>
				<template #body-content>
					<div class="py-3">
						<p class="text-sm text-gray-700 whitespace-pre-line">
							{{ uiStore.errorDialogMessage || __("An unexpected error occurred.") }}
						</p>
						<div
							v-if="uiStore.errorDetails"
							class="mt-3 pt-3 border-t border-gray-200"
						>
							<p class="text-xs text-gray-500">{{ uiStore.errorDetails }}</p>
						</div>
					</div>
				</template>
				<template #actions>
					<div class="flex justify-between items-center w-full">
						<Button
							v-if="
								uiStore.errorRetryAction === 'sync' &&
								uiStore.errorRetryActionData?.failedInvoiceId &&
								posSettingsStore.allowDeleteOfflineInvoice
							"
							variant="outline"
							theme="red"
							@click="handleDeleteFailedInvoice"
						>
							{{ __("Delete Invoice") }}
						</Button>
						<div v-else></div>
						<div class="flex gap-2">
							<Button variant="subtle" @click="uiStore.clearError()">
								{{ __("Close") }}
							</Button>
							<Button
								v-if="uiStore.errorRetryAction"
								variant="solid"
								@click="handleErrorRetry"
							>
								{{ __("Try Again") }}
							</Button>
						</div>
					</div>
				</template>
			</Dialog>

			<!-- Clear Cache Overlay -->
			<ClearCacheOverlay
				ref="clearCacheOverlayRef"
				:show="showClearCacheDialog"
				@cancel="showClearCacheDialog = false"
				@confirm="confirmClearCache"
			/>

			<!-- Footer -->
			<POSFooter />
		</template>
	</div>
</template>

<script setup>
import ShiftClosingDialog from "@/components/ShiftClosingDialog.vue";
import ShiftOpeningDialog from "@/components/ShiftOpeningDialog.vue";
import ClearCacheOverlay from "@/components/common/ClearCacheOverlay.vue";
import LoadingSpinner from "@/components/common/LoadingSpinner.vue";
import POSFooter from "@/components/common/POSFooter.vue";
import ManagementSlider from "@/components/pos/ManagementSlider.vue";
import POSHeader from "@/components/pos/POSHeader.vue";
import BatchSerialDialog from "@/components/sale/BatchSerialDialog.vue";
import CouponDialog from "@/components/sale/CouponDialog.vue";
import CreateCustomerDialog from "@/components/sale/CreateCustomerDialog.vue";
import CustomerDialog from "@/components/sale/CustomerDialog.vue";
import AppOrdersDialog from "@/components/sale/AppOrdersDialog.vue";
import DraftInvoicesDialog from "@/components/sale/DraftInvoicesDialog.vue";
import InvoiceCart from "@/components/sale/InvoiceCart.vue";
import KitchenBand from "@/components/sale/KitchenBand.vue";
import InvoiceHistoryDialog from "@/components/sale/InvoiceHistoryDialog.vue";
import ItemSelectionDialog from "@/components/sale/ItemSelectionDialog.vue";
import WeightDialog from "@/components/sale/WeightDialog.vue";
import ItemsSelector from "@/components/sale/ItemsSelector.vue";
import OffersDialog from "@/components/sale/OffersDialog.vue";
import OfflineInvoicesDialog from "@/components/sale/OfflineInvoicesDialog.vue";
import PaymentDialog from "@/components/sale/PaymentDialog.vue";
import PromotionManagement from "@/components/sale/PromotionManagement.vue";
import ReturnInvoiceDialog from "@/components/sale/ReturnInvoiceDialog.vue";
import WarehouseAvailabilityDialog from "@/components/sale/WarehouseAvailabilityDialog.vue";
import POSSettings from "@/components/settings/POSSettings.vue";
import InvoiceManagement from "@/components/invoices/InvoiceManagement.vue";
import InvoiceDetailDialog from "@/components/invoices/InvoiceDetailDialog.vue";
import { useRealtimeStock } from "@/composables/useRealtimeStock";
import { usePOSEvents } from "@/composables/usePOSEvents";
import { useLocale } from "@/composables/useLocale";
import { session } from "@/data/session";
import { useUserData } from "@/data/user";
import { parseError } from "@/utils/errorHandler";
import { hasUomChoice } from "@/utils/uomChoice";
import { needsWeightPrompt } from "@/utils/weight";
import { offlineWorker } from "@/utils/offline/workerClient";
import { createScanQueue } from "@/utils/scanQueue";
import { printInvoiceByName } from "@/utils/printInvoice";
import { Button, Dialog, createResource } from "frappe-ui";
import { call } from "@/utils/apiWrapper";
import { computed, onMounted, onUnmounted, reactive, ref, watch } from "vue";
import { useToast } from "@/composables/useToast";
import { usePermissions } from "@/composables/usePermissions";
import { canOpenManagementItem } from "@/utils/managementMenu";

import { useCustomerSearchStore } from "@/stores/customerSearch";
import { useItemSearchStore } from "@/stores/itemSearch";
import { useStockStore } from "@/stores/stock";
// Pinia Stores
import { usePOSCartStore } from "@/stores/posCart";
import { usePOSDraftsStore } from "@/stores/posDrafts";
import { usePOSSettingsStore } from "@/stores/posSettings";
import { usePOSShiftStore } from "@/stores/posShift";
import { usePOSSyncStore } from "@/stores/posSync";
import { usePOSUIStore } from "@/stores/posUI";
import { logger } from "@/utils/logger";
import { useKitchenBandStore } from "@/stores/kitchenBand";
import { useAppOrdersStore } from "@/stores/appOrders";
import { appOrderCode, fulfillmentText } from "@/utils/appOrders";
import { registerPriceMatches } from "@/utils/appOrders";
import { createAppOrderCharger } from "@/utils/appOrderCharge";
import { lineKey } from "@/utils/itemOptions";
import { choiceFields } from "@/utils/itemOptions";
import {
	addonFields,
	blockedByStock,
	extraCache,
	extrasOf,
	lineStep,
	noteRoom,
	opensWindow,
	readAddons,
	windowAnswer,
} from "@/utils/dishExtras";
import { useItemOptionsStore } from "@/stores/itemOptions";
import ItemOptionsDialog from "@/components/sale/ItemOptionsDialog.vue";
import QuickItemDialog from "@/components/sale/QuickItemDialog.vue";
import { createQuickItemFlow, useQuickItemStore } from "@/stores/quickItem";
import AgeCheckDialog from "@/components/sale/AgeCheckDialog.vue";
import { createAgeCheckFlow, useAgeCheckStore } from "@/stores/ageCheck";
import { useDrawerSlipStore } from "@/stores/drawerSlip";
import { finishWithoutReceipt, printDrawerSlip } from "@/utils/drawerSlip";
import { useQuantityOffersStore } from "@/stores/quantityOffers";
import { useGiftOffersStore } from "@/stores/giftOffers";
import { isWindowOpen } from "@/utils/scanCatcher";
import { hasKitchenLines, offlineKitchenRows, serverKitchenRows } from "@/utils/kitchenOrder";
import PhoneOrderSendDialog from "@/components/sale/PhoneOrderSendDialog.vue";
import PhoneOrdersDialog from "@/components/sale/PhoneOrdersDialog.vue";
import { printBagSlip } from "@/utils/bagSlip";
import { formatCurrency as formatCurrencyUtil } from "@/utils/currency";
import { usePhoneOrdersStore } from "@/stores/phoneOrders";
import { createPhoneOrderCharger, resolvePhoneItem } from "@/utils/phoneOrderCharge";
import { getCachedItem } from "@/utils/offline/cache";
import {
	addableOrders,
	canSendPhone,
	deliveryShort,
	orderNumber,
	phoneLines,
	phoneReasonKey,
} from "@/utils/phoneOrders";
import { useCashierSwitch } from "@/composables/useCashierSwitch";
import { useWidthObserver } from "@/composables/useWidthObserver";

// Initialize stores
const cartStore = usePOSCartStore();
const shiftStore = usePOSShiftStore();
const uiStore = usePOSUIStore();
const offlineStore = usePOSSyncStore();
const kitchenBand = useKitchenBandStore();
const appOrders = useAppOrdersStore();
const phoneOrders = usePhoneOrdersStore();
const itemOptions = useItemOptionsStore();
itemOptions.load(offlineStore.isOffline);
// New products at the register (spec 086b): asked for each POS Profile
const quickItem = useQuickItemStore();
watch(
	() => shiftStore.profileName,
	(profile) => quickItem.load(profile),
	{ immediate: true }
);
// Blank slip that opens the drawer (spec 098): asked for each POS Profile
const drawerSlip = useDrawerSlipStore();
watch(
	() => shiftStore.profileName,
	(profile) => drawerSlip.load(profile),
	{ immediate: true }
);
// Age restricted products (spec 090b): the list is kept for each POS Profile
const ageCheck = useAgeCheckStore();
watch(
	() => shiftStore.profileName,
	(profile) => ageCheck.load(profile, offlineStore.isOffline),
	{ immediate: true }
);
const ageCheckFlow = createAgeCheckFlow({
	store: ageCheck,
	cart: cartStore,
	currentUser: () => session.user,
	now: Date.now,
	openPayment,
	closePayment: () => {
		uiStore.showPaymentDialog = false;
	},
});
const {
	open: ageCheckOpen,
	requestPayment,
	stopCompletion,
	confirm: confirmAge,
	remove: removeRestricted,
	close: closeAgeCheck,
	dropStaleClaim,
} = ageCheckFlow;
const ageRestrictedLines = computed(() =>
	cartStore.invoiceItems.filter((line) => ageCheck.isRestricted(line))
);
// no restricted line left: the confirmation goes with it, before anything else is added
watch(() => ageRestrictedLines.value.length > 0, dropStaleClaim, { flush: "sync" });
// Quantity offers (spec 092b): the list is kept for each POS Profile
const quantityOffers = useQuantityOffersStore();
watch(
	() => shiftStore.profileName,
	(profile) => quantityOffers.load(profile, offlineStore.isOffline),
	{ immediate: true }
);
// A new list waits while the payment window is open: the total on screen does not move
watch(
	[() => quantityOffers.offers, () => uiStore.showPaymentDialog],
	([offers, paying]) => {
		if (!paying) cartStore.setOfferList(offers);
	},
	{ immediate: true }
);
// Gift offers (spec 094b): loaded like the quantity offers
const giftOffers = useGiftOffersStore();
watch(
	() => shiftStore.profileName,
	(profile) => giftOffers.load(profile, offlineStore.isOffline),
	{ immediate: true }
);
// With the payment window open the hour of the gift is fixed and a new list waits
watch(
	[() => giftOffers.gifts, () => uiStore.showPaymentDialog],
	([gifts, paying]) => {
		cartStore.holdGift(paying);
		if (!paying) cartStore.setGiftList(gifts);
	},
	{ immediate: true }
);
// a load lost without network is asked again when the connection is back
watch(
	() => offlineStore.isOffline,
	(offline) => {
		if (!offline) quickItem.retry();
		if (!offline) ageCheck.poll(offline);
		if (!offline) quantityOffers.poll(offline);
		if (!offline) giftOffers.poll(offline);
	}
);
const draftsStore = usePOSDraftsStore();
const posSettingsStore = usePOSSettingsStore();
// Finish with or without receipt: only where "without" avoids a silent print (spec 098)
const receiptChoice = computed(
	() =>
		Boolean(
			shiftStore.autoPrintEnabled &&
			posSettingsStore.silentPrint &&
			cartStore.targetDoctype === "Sales Invoice"
		)
);
const itemStore = useItemSearchStore();
// The register opens on All Items: a login does not reload, so the store keeps the last category
itemStore.setSelectedItemGroup(null);
const stockStore = useStockStore();
const customerSearchStore = useCustomerSearchStore();
// Note: settingsStore is an alias to posSettingsStore (same Pinia store singleton)
const settingsStore = posSettingsStore;

// Real-time stock updates
const { onStockUpdate } = useRealtimeStock();

// POS Events system
const {
	onWarehouseChanged,
	onPricingChanged,
	onStockPolicyChanged,
	onSettingsChanged,
	onSalesOperationsChanged,
} = usePOSEvents();

// Initialize toast
const { showSuccess, showError, showWarning } = useToast();
const { pinRegister: isPinRegisterMode, switching: cashierSwitching, switchCashier } = useCashierSwitch();

// Initialize logger
const log = logger.create("POSSale");

// User data composable
const { userName, userImage } = useUserData();

// Locale composable for RTL support
const { isRTL } = useLocale();

// Component refs
const itemsSelectorRef = ref(null);
const offersDialogRef = ref(null);
const containerRef = ref(null);
const dividerRef = ref(null);
// Spec 072: re-clamp the splitter when the layout container appears or resizes
useWidthObserver(containerRef, (width) => uiStore.updateLayoutBounds(width), { isPaused: () => uiStore.isResizing });
const pendingPaymentAfterCustomer = ref(false);
const logoutAfterClose = ref(false);
// Only a POS Settings writer (a dev) sees the gear (spec 073a). The permission cache outlives a
// logout (no page reload), so it is cleared before asking.
const { checkPermission, clearCache: clearPermissionCache } = usePermissions();
clearPermissionCache();
const canEditSettings = ref(false);
checkPermission("POS Settings", "write").then((allowed) => {
	canEditSettings.value = allowed === true;
});
// Stock Lookup (the Products button and the stock badge) is for who may read Warehouse (spec 073h).
const canLookupStock = ref(false);
checkPermission("Warehouse", "read").then((allowed) => {
	canLookupStock.value = allowed === true;
});
// "View Shift" opens the shift dialog view-only (no Close & Open New); closing it resets that.
const shiftViewOnly = ref(false);
watch(
	() => uiStore.showOpenShiftDialog,
	(isOpen) => {
		if (!isOpen) shiftViewOnly.value = false;
	},
);
const editCustomer = ref(null); // Customer being edited (null for create mode)
const showClearCacheDialog = ref(false);
const clearCacheOverlayRef = ref(null);

// Debounce timer for offer reapplication
const offerReapplyTimer = ref(null);

// Performance: Cache previous cart state to avoid unnecessary reapplications
let previousCartHash = "";

// Helper function to compute cart hash
function computeCartHash() {
	return cartStore.invoiceItems
		.map(
			(i) =>
				`${i.item_code}-${i.quantity}-${i.rate}-${i.discount_percentage || 0}-${
					i.discount_amount || 0
				}-${i.uom || ""}-${i.warehouse || ""}`
		)
		.join("|");
}

// Promotion dialog
const showPromotionManagement = ref(false);

// Settings dialog
const showPOSSettings = ref(false);

// Stock Lookup dialog (Products menu)
const showStockLookup = ref(false);

// Invoice Management dialog
const showInvoiceManagement = ref(false);

// Invoice Detail dialog
const showInvoiceDetail = ref(false);
const selectedInvoiceForView = ref(null);

// Invoice history data (used by InvoiceManagement component)
const invoiceHistoryData = ref([]);

// Stock sync status
const isStockSyncActive = ref(false);

// Warehouses state and resource
const warehousesList = ref([]);

const warehousesResource = createResource({
	url: "pos_next.api.pos_profile.get_warehouses",
	makeParams() {
		return {
			pos_profile: shiftStore.profileName,
		};
	},
	auto: false,
	onSuccess(data) {
		const warehouses = data?.message || data || [];
		warehousesList.value = warehouses;
	},
	onError(error) {
		log.error("Error loading warehouses:", error);
		warehousesList.value = [];
	},
});

// Watch for profile changes to load warehouses
watch(
	() => shiftStore.profileName,
	(newProfile) => {
		if (newProfile) {
			warehousesResource.reload();
		}
	},
	{ immediate: true }
);

// Computed for warehouses - returns all warehouses for the company
const profileWarehouses = computed(() => {
	if (warehousesList.value.length > 0) {
		return warehousesList.value.map((w) => ({
			name: w.name,
			warehouse: w.warehouse_name || w.name,
		}));
	}
	// Fallback to profile warehouse if API hasn't loaded yet
	if (shiftStore.profileWarehouse) {
		return [
			{
				name: shiftStore.profileWarehouse,
				warehouse: shiftStore.profileWarehouse,
			},
		];
	}
	return [];
});

// Resize state
let resizeState = null;
let bodyStyleSnapshot = null;

// Kitchen band (spec 031b2): server rows plus the offline sales still waiting in the queue
const kitchenRows = computed(() => [
	...serverKitchenRows(kitchenBand.serverRows),
	...offlineKitchenRows(offlineStore.pendingInvoicesList),
	...phoneOrders.kitchenRows,
]);

let kitchenUnmounted = false;

async function tick() {
	try {
		await offlineStore.loadPendingInvoices();
	} catch (error) {
		log.warn("Kitchen band: could not read the offline queue", error);
	}
	await kitchenBand.poll(cartStore.posOpeningShift, offlineStore.isOffline);
	await appOrders.poll(offlineStore.isOffline);
	await phoneOrders.poll(shiftStore.profileName, offlineStore.isOffline);
	await itemOptions.poll(offlineStore.isOffline);
	await ageCheck.poll(offlineStore.isOffline);
	await quantityOffers.poll(offlineStore.isOffline);
	await giftOffers.poll(offlineStore.isOffline);
	if (!offlineStore.isOffline) drawerSlip.retry();
	// Not awaited: a slow item cache must not delay the next round
	extraCopies.read();
}

// The configured extras, kept here so the window never waits (spec 085b)
const cachedExtras = reactive(new Map());
const allItemsByCode = computed(
	() => new Map(itemStore.allItems.map((item) => [item.item_code, item]))
);
const extraCopies = extraCache({
	items: cachedExtras,
	codes: () => [...new Set(Object.values(itemOptions.extras).flat())],
	listed: (code) => allItemsByCode.value.get(code),
	stamp: () => offlineWorker.getCacheStats().then((stats) => stats?.lastSync),
	search: (code) => offlineWorker.searchCachedItems(code, 20),
	warn: (error) => log.warn("Dish extras: could not read the item cache", error),
});
// Copy what is on screen as soon as it is there: the list may reload without it
watch([allItemsByCode, () => itemOptions.extras], () => extraCopies.keepListed(), {
	immediate: true,
});

// An extra the register can sell with one tap: it has a price and asks for nothing else (D-085.15)
function extraItem(code) {
	const item = allItemsByCode.value.get(code) ?? cachedExtras.get(code);
	if (
		!item ||
		!(Number(item.price_list_rate) > 0) ||
		item.has_variants ||
		item.has_batch_no ||
		item.has_serial_no ||
		needsWeightPrompt(posSettingsStore.kioskMode, item) ||
		blockedByStock(
			item,
			settingsStore.shouldEnforceStockValidation(),
			// what is left on screen, when the register tracks it; else what the cached row says
			stockStore.server.has(code) ? stockStore.getDisplayStock(code) : undefined
		)
	) {
		return null;
	}
	return item;
}

// The last step of the options window, or null when the dish takes no extras and no detail
function lastStepFor(code) {
	const extras = itemOptions
		.extrasFor(code)
		.map((extraCode) => extraItem(extraCode))
		.filter(Boolean)
		.map((item) => ({
			code: item.item_code,
			name: item.item_name,
			price: Number(item.price_list_rate),
			item,
		}));
	const details = itemOptions.detailsFor(code);
	return extras.length === 0 && details === null ? null : { extras, details };
}

// The last step of a cart line: the extras and the detail it already has are always offered
function lineLastStep(line, step) {
	return lineStep(step, {
		listed: itemOptions.extrasFor(line?.item_code),
		details: itemOptions.detailsFor(line?.item_code),
		block: extrasOf(cartStore.invoiceItems, line),
		saved: readAddons(line),
	});
}

// Whether tapping a cart line opens the window: the cart shows its empty button only then
function opensOptions(line) {
	const code = line?.item_code;
	// Asked on every paint of the cart: a dish without a list has no last step to build
	const listed = itemOptions.extrasFor(code).length > 0 || itemOptions.detailsFor(code) !== null;
	const step = listed ? lineLastStep(line, lastStepFor(code)) : null;
	return opensWindow(cartStore.appOrder, itemOptions.groupsFor(code), step);
}

// Local calendar day as YYYY-MM-DD (spec 031a4)
function localToday() {
	const now = new Date();
	const month = String(now.getMonth() + 1).padStart(2, "0");
	const day = String(now.getDate()).padStart(2, "0");
	return `${now.getFullYear()}-${month}-${day}`;
}

function handleUnlinkAppOrder() {
	cartStore.setAppOrder(null);
	appOrders.missing = [];
}

// Opening App orders reads the list now (spec 082)
watch(
	() => uiStore.showAppOrdersDialog,
	(open) => {
		if (open) appOrders.refreshNow(offlineStore.isOffline);
	}
);

// Opening Phone orders reads the list now (spec 099c2)
watch(
	() => uiStore.showPhoneOrdersDialog,
	(open) => {
		if (open) phoneOrders.refreshNow(shiftStore.profileName, offlineStore.isOffline);
	}
);
// Turned off, the access stays while there is something to charge (D-099c2.2)
const showPhoneOrders = computed(() => phoneOrders.enabled || phoneOrders.orders.length > 0);

// What of the loaded phone order did not enter the cart (spec 099c3)
const phoneMissing = ref([]);

// Emptying the cart drops the link to the app order
watch(
	() => cartStore.isEmpty,
	(empty) => {
		if (empty) {
			cartStore.setAppOrder(null);
			appOrders.missing = [];
			const dropped = cartStore.phoneOrder;
			cartStore.setPhoneOrder(null);
			phoneMissing.value = [];
			// still linked here: the lines were removed one by one, not charged nor cleared
			if (dropped) {
				showWarning(__("The order went back to Orders to charge. To charge it, load it again. Do not add it by hand."));
			}
		}
	}
);

// An order with its sale in the offline queue is not offered again (spec 099c3)
watch(
	() => offlineStore.pendingInvoicesList,
	(pending) => phoneOrders.followQueue(pending, shiftStore.profileName, offlineStore.isOffline),
	{ immediate: true }
);

// Load a phone order into the empty cart with the prices of today (spec 099c3)
const { charge: chargePhoneOrder } = createPhoneOrderCharger({
	isCartEmpty: () => cartStore.isEmpty,
	// with internet the list is read again first: another register may have charged it
	loadOrder: async (order) => {
		await phoneOrders.refreshNow(shiftStore.profileName, offlineStore.isOffline);
		return phoneOrders.orders.find((entry) => entry.request_id === order.request_id) ?? null;
	},
	resolveItem: (code) =>
		resolvePhoneItem(code, {
			offline: offlineStore.isOffline,
			search: (value) => itemStore.searchByBarcode(value),
			read: getCachedItem,
		}),
	addBlock: (item, extraItems, qty) =>
		cartStore.addPhoneBlock(item, extraItems, qty, shiftStore.currentProfile),
	setPhoneOrder: (order) => cartStore.setPhoneOrder(order),
	setMissing: (names) => {
		phoneMissing.value = names;
	},
});

// number and first name, on screen only
const phoneOrderLabel = computed(() =>
	[orderNumber(cartStore.phoneOrder) || __("No number yet"), cartStore.phoneOrder?.customer_name]
		.filter(Boolean)
		.join(" · ")
);

async function handleChargePhoneOrder(order) {
	if (scansPending()) return;
	// a Sales Order would leave the order open
	if (cartStore.targetDoctype !== "Sales Invoice") return;
	const outcome = await chargePhoneOrder(order);
	if (outcome === "cart_not_empty") {
		showWarning(__("Clear the cart first to charge that order."));
	} else if (outcome === "not_open") {
		showWarning(__("That order to charge is no longer open. The list was updated."));
	} else if (outcome === "nothing_resolved") {
		// never by hand here: without the link the kitchen would get the order again
		showWarning(
			__("This order could not be loaded: {0}. Do not add it by hand: the kitchen would get it again. Try again or tell the owner.", [
				phoneMissing.value.join(", "),
			])
		);
	} else if (outcome === "timeout") {
		showError(__("Could not reach the server. Try again."));
	} else if (outcome === "loaded") {
		uiStore.showPhoneOrdersDialog = false;
	}
}

// The cart empties and the order stays open (D-099c3.2)
function handlePutBack() {
	cartStore.clearCart();
	previousCartHash = "";
}

// Load an app order into the empty cart with the POS prices (spec 031a4a, D-031a.10, D-031a.12, D-031a.17)
const { busy: appOrderBusy, charge: chargeAppOrder } = createAppOrderCharger({
	isCartEmpty: () => cartStore.isEmpty,
	loadOrder: (id) => appOrders.loadOrder(id),
	refresh: () => appOrders.refresh(),
	deliveryFeeItem: () => appOrders.deliveryFeeItem,
	resolveItem: async (code, unitCents) => {
		const item = await itemStore.searchByBarcode(code);
		if (
			!item ||
			item.has_variants ||
			item.has_serial_no ||
			item.has_batch_no ||
			(needsWeightPrompt(posSettingsStore.kioskMode, item) &&
				!registerPriceMatches(item, unitCents))
		) {
			return null;
		}
		return item;
	},
	withChoices: (item, choices) => itemOptions.withAppChoices(item, choices),
	addItem: (item, qty) => cartStore.addItem(item, qty, true, shiftStore.currentProfile),
	setAppOrder: (v) => cartStore.setAppOrder(v),
	setMissing: (codes) => {
		appOrders.missing = codes;
	},
	setUnresolved: (v) => {
		appOrders.unresolved = v;
	},
});

async function handleChargeAppOrder(orderId) {
	if (scansPending()) return;
	const outcome = await chargeAppOrder(orderId);
	if (outcome === "cart_not_empty") {
		showWarning(__("Clear the cart first to charge an app order."));
	} else if (outcome === "load_failed") {
		showError(__("Could not load the app order. Try again."));
	} else if (outcome === "not_chargeable") {
		showWarning(__("This app order can no longer be charged."));
	} else if (outcome === "nothing_resolved") {
		showWarning(__("No item of this order is in the POS catalog. See App orders."));
	} else if (outcome === "fee_only") {
		showWarning(__("Only the delivery fee was added. Add the products by hand, then charge."));
		uiStore.showAppOrdersDialog = false;
	} else if (outcome === "timeout") {
		showError(__("The app order took too long to load. Try again."));
	} else if (outcome === "charged") {
		uiStore.showAppOrdersDialog = false;
	}
}

async function handleKitchenRetry(invoice) {
	const result = await kitchenBand.retry(invoice);
	if (result === null) return;
	await tick();
	if (!result) showWarning(__("Could not update. Tell the kitchen in person"));
}

async function handleKitchenTold(invoice) {
	const result = await kitchenBand.markTold(invoice);
	if (result === null) return;
	await tick();
	if (!result) showWarning(__("Could not update. Tell the kitchen in person"));
}

// The store reads the list when each call ends
async function handlePhoneRetry(ticket) {
	const { status } = await phoneOrders.retry(ticket);
	if (status !== "ok" && status !== "busy") {
		showWarning(__("Could not update. Tell the kitchen in person"));
	}
}

async function handlePhoneTold(ticket) {
	const { status } = await phoneOrders.markTold(ticket);
	if (status !== "ok" && status !== "busy") {
		showWarning(__("Could not update. Tell the kitchen in person"));
	}
}

// The window shows what happened, so it gets the result back
async function handlePhoneVoid({ order, reason, foodMade, done }) {
	done(await phoneOrders.voidOrder(order, reason, foodMade));
}

// The paper of the bag (spec 099d)
function bagTexts(order) {
	return {
		number: orderNumber(order) || __("No number yet"),
		kind: __("By delivery"),
		time: String(order.opened_at ?? "").slice(11, 16),
		total: __("Total: {0}", [
			formatCurrencyUtil(order.quoted_cents / 100, shiftStore.profileCurrency),
		]),
		address: __("Address"),
		phone: __("Phone"),
		// only where the server names groups that need an id on delivery
		...(phoneOrders.idCheckGroups?.length
			? { idCheck: { groups: phoneOrders.idCheckGroups, age: phoneOrders.idCheckAge } }
			: {}),
	};
}

// `saved`: the system has that it left. A printer that fails never marks or charges anything
async function printBag(order, saved) {
	try {
		await printBagSlip(order, bagTexts(order));
		return true;
	} catch (error) {
		showWarning(
			saved
				? __("It is marked as out, but the slip did not print. Tap Print slip again.")
				: __("The slip did not print and the system did not save that it left. Tap It left again, or write the slip by hand.")
		);
		return false;
	}
}

// The bag does not wait for the network (D-099d.2)
async function handlePhoneOrderLeft(order) {
	if (!offlineStore.isOffline) {
		const result = await phoneOrders.markLeft(order.request_id);
		if (result.status === "busy") return;
		if (result.status === "not_open") {
			showWarning(__("That order was already charged or voided."));
			return;
		}
		if (result.status === "not_delivery") {
			showWarning(__("That order is not for delivery."));
			return;
		}
		if (result.status === "ok") {
			await printBag(result.order, true);
			return;
		}
	}
	if (await printBag(order, false)) {
		showWarning(
			__("The slip was printed, but the system did not save that it left. Tap It left again when the internet is back.")
		);
	}
}

function handlePhoneOrderReprint(order) {
	return printBag(order, true);
}

watch(() => offlineStore.pendingInvoicesCount, () => {
	tick();
});

onUnmounted(() => {
	kitchenUnmounted = true;
	kitchenBand.stopPolling();
});

onMounted(async () => {
	// Window resize listeners (passive for better performance)
	const handleResize = () => {
		uiStore.setWindowWidth(window.innerWidth);
		updateLayoutBounds();
	};
	window.addEventListener("resize", handleResize, { passive: true });

	// Set up real-time stock update listener
	const cleanup = onStockUpdate(async (stockUpdates) => {
		// Filter updates to only include items from our warehouse(s)
		const profileWarehouses = shiftStore.profileWarehouse
			? [shiftStore.profileWarehouse]
			: warehousesList.value.map((w) => w.warehouse_name || w.name);

		const relevantUpdates = stockUpdates.filter((update) =>
			profileWarehouses.includes(update.warehouse)
		);

		if (relevantUpdates.length > 0) {
			// Apply stock updates - Pinia auto-updates UI!
			stockStore.update(relevantUpdates);
			await offlineWorker.updateStockQuantities(relevantUpdates);
		}
	});

	// Set up POS events listeners
	// Listen to warehouse changes from settings
	onWarehouseChanged(async ({ newWarehouse, oldWarehouse }) => {
		log.info(`Event: Warehouse changed from ${oldWarehouse} to ${newWarehouse}`);
		await handleWarehouseChanged(newWarehouse);
	});

	// Listen to pricing changes from settings
	onPricingChanged(async ({ changes }) => {
		log.info("Event: Pricing settings changed", changes);

		// Update tax_inclusive setting if it changed
		if (changes.hasOwnProperty("tax_inclusive")) {
			const newTaxInclusive = changes.tax_inclusive.new;
			log.info(
				`Updating tax_inclusive from ${changes.tax_inclusive.old} to ${newTaxInclusive}`
			);

			// Update the cart store tax inclusive setting
			cartStore.setTaxInclusive(newTaxInclusive);

			// Reload tax rules to ensure they're applied with the new setting
			// This is critical because tax_inclusive affects how taxes are calculated
			try {
				log.info("Reloading tax rules with new tax_inclusive setting...");
				await cartStore.loadTaxRules(shiftStore.currentShift?.pos_profile, {
					tax_inclusive: newTaxInclusive,
				});
				log.info("Tax rules reloaded successfully");
			} catch (error) {
				log.error("Failed to reload tax rules:", error);
			}
		}

		// Recalculate cart items if there are any
		if (cartStore.invoiceItems.length > 0) {
			cartStore.invoiceItems.forEach((item) => {
				cartStore.recalculateItem(item);
			});
			cartStore.rebuildIncrementalCache();

			const message = changes.hasOwnProperty("tax_inclusive")
				? __("Tax mode updated. Cart recalculated with new tax settings.")
				: __("Discount settings changed. Cart recalculated.");

			showSuccess(message);
		} else if (changes.hasOwnProperty("tax_inclusive")) {
			// Show feedback even if cart is empty
			showSuccess(
				changes.tax_inclusive.new
					? __(
							"Prices are now tax-inclusive. This will apply to new items added to cart."
					  )
					: __(
							"Prices are now tax-exclusive. This will apply to new items added to cart."
					  )
			);
		}
	});

	// Listen to stock policy changes
	onStockPolicyChanged(({ changes, requiresReload }) => {
		log.info("Event: Stock policy changed", changes);

		if (changes.allow_negative_stock) {
			const isNowAllowed = changes.allow_negative_stock.new;

			const message = isNowAllowed
				? __("Negative stock sales are now allowed")
				: __("Negative stock sales are now restricted");

			showSuccess(message);
		}
	});

	// Listen to sales operations changes
	onSalesOperationsChanged(({ changes }) => {
		log.info("Event: Sales operations settings changed", changes);

		// Reload settings in the store to get fresh values
		posSettingsStore.reloadSettings();

		// Show notification for specific important changes
		const changeLabels = {
			allow_credit_sale: __("Credit Sale"),
			allow_return: __("Returns"),
			allow_write_off_change: __("Write Off Change"),
			allow_partial_payment: __("Partial Payment"),
			silent_print: __("Silent Print"),
		};

		const changedSettings = Object.keys(changes)
			.map((key) => changeLabels[key])
			.filter(Boolean)
			.join(", ");

		if (changedSettings) {
			showSuccess(__("{0} settings applied immediately", [changedSettings]));
		}
	});

	// Listen to general settings changes (catch-all for any setting change)
	onSettingsChanged(async ({ changes }) => {
		log.info("Event: Settings changed", changes);

		// Reload settings to ensure all computed properties are fresh
		await posSettingsStore.reloadSettings();
	});

	// Store cleanup function for unmount
	onUnmounted(cleanup);

	try {
		// Start timers for current time and shift duration
		shiftStore.startTimers();

		// Check for existing open shift
		const hasShift = await shiftStore.checkShift();

		if (!hasShift) {
			openShiftDialog(false);
		} else {
			// Set POS profile and load tax rules
			if (shiftStore.currentProfile) {
				cartStore.posProfile = shiftStore.profileName;
				cartStore.posOpeningShift = shiftStore.currentShift?.name;

				// Load POS Settings
				await posSettingsStore.loadSettings(shiftStore.profileName);
				log.info("POS Settings loaded:", {
					allowPartialPayment: posSettingsStore.allowPartialPayment,
					settings: posSettingsStore.settings,
				});

				// Load tax rules with tax_inclusive setting from POS Settings
				await cartStore.loadTaxRules(shiftStore.profileName, posSettingsStore.settings);

				// Set default customer from POS Profile if configured
				await cartStore.ensureDefaultCustomer();

				// Note: POS Settings already loaded above via posSettingsStore.loadSettings()
				// No need to call again since settingsStore is an alias to posSettingsStore

				// Set warehouse context in stock store for stock operations
				if (shiftStore.profileWarehouse) {
					stockStore.setWarehouse(shiftStore.profileWarehouse);

					// Note: Periodic stock sync will be configured after items load
					// See watch() on itemStore.allItems below
				}

				// Pre-load data for offline use
				if (!offlineStore.isOffline) {
					await offlineStore.preloadDataForOffline(shiftStore.currentProfile);
				} else {
					await offlineStore.checkOfflineCacheAvailability();
				}
			}
		}

		updateLayoutBounds();
		await draftsStore.updateDraftsCount();
	} catch (error) {
		log.error("Error checking shift:", error);
	} finally {
		uiStore.setLoading(false);
	}

	// BODEGA kitchen band: runs even if the shift check threw; tick never throws
	await tick();
	if (kitchenUnmounted) return;
	kitchenBand.startPolling(tick);
});

watch(
	() => shiftStore.hasOpenShift,
	(value) => {
		if (value && typeof window !== "undefined") {
			updateLayoutBounds();
		}
	}
);

// Watch for cart changes to re-apply offers
// Comprehensive watcher that detects all cart changes including:
// - Items added/removed (length changes)
// - Quantity changes
// - Rate/price changes
// - Discount changes
// - Item properties that affect offers
watch(
	() => computeCartHash(),
	(newHash) => {
		// Only proceed if there are applied offers
		if (cartStore.appliedOffers.length === 0) {
			return;
		}

		// Skip if cart content hasn't actually changed
		if (newHash === previousCartHash) {
			return;
		}

		previousCartHash = newHash;

		// Clear existing timer to prevent multiple API calls
		if (offerReapplyTimer.value) {
			clearTimeout(offerReapplyTimer.value);
		}

		// Set new timer - reapply offers after 500ms of no changes
		offerReapplyTimer.value = setTimeout(async () => {
			await cartStore.reapplyOffer(shiftStore.currentProfile);
		}, 500);
	}
);

// Watch for customer changes - customer affects which offers are applicable
watch(
	() => cartStore.customer,
	(newCustomer, oldCustomer) => {
		const newCustomerName = newCustomer?.name || newCustomer;
		const oldCustomerName = oldCustomer?.name || oldCustomer;

		// Only reapply if customer actually changed
		if (newCustomerName !== oldCustomerName) {
			// Clear existing timer
			if (offerReapplyTimer.value) {
				clearTimeout(offerReapplyTimer.value);
			}

			// Reapply offers immediately when customer changes
			// This will discover newly eligible offers even if cart has no current offers
			offerReapplyTimer.value = setTimeout(async () => {
				await cartStore.reapplyOffer(shiftStore.currentProfile);
			}, 300);
		}
	},
	{ deep: true }
);

// Watch for applied offers changes - handle when offers are added/removed
watch(
	() => cartStore.appliedOffers.length,
	() => {
		// When offers are added or removed, update the cart hash to reflect new state
		if (cartStore.invoiceItems.length > 0) {
			previousCartHash = computeCartHash();
		}
	}
);

// ============================================================================
// PERIODIC STOCK SYNC - Setup when items are loaded
// ============================================================================

// Track if periodic sync has been initialized
let periodicSyncConfigured = false;
let lastSyncWarehouse = null;
let lastSyncItemSignature = "";

// Watch for items to be loaded or changed, then configure periodic stock sync
watch(
	() => {
		const items = itemStore.allItems;
		const warehouse = shiftStore.profileWarehouse;
		const count = items.length;

		// Create signature from item codes to detect catalog changes even with same count
		const signature =
			count > 0
				? `${items[0]?.item_code || ""}-${items[Math.floor(count / 2)]?.item_code || ""}-${
						items[count - 1]?.item_code || ""
				  }`
				: "";

		return { count, warehouse, signature };
	},
	async ({ count, warehouse, signature }, oldValue) => {
		// Only proceed if we have a warehouse and items are loaded
		if (!warehouse || count === 0) return;

		const warehouseChanged = warehouse !== lastSyncWarehouse;
		const itemsChanged = signature !== lastSyncItemSignature;

		// Initial configuration when items first load
		if (!periodicSyncConfigured && count > 0) {
			log.info(`Items loaded (${count}), configuring periodic stock sync`);
			await setupPeriodicStockSync(warehouse);
			periodicSyncConfigured = true;
			lastSyncWarehouse = warehouse;
			lastSyncItemSignature = signature;
		}
		// Update configuration when warehouse changes or items change (including replacements)
		else if (periodicSyncConfigured && (warehouseChanged || itemsChanged)) {
			if (warehouseChanged) {
				log.info(
					`Warehouse changed (${lastSyncWarehouse} → ${warehouse}), updating periodic stock sync`
				);
			} else {
				log.info(
					`Items changed (catalog replacement or new items), updating periodic stock sync`
				);
			}
			await updatePeriodicStockSyncItems(warehouse);
			lastSyncWarehouse = warehouse;
			lastSyncItemSignature = signature;
		}
	}
);

onUnmounted(() => {
	window.removeEventListener("resize", () => {
		uiStore.setWindowWidth(window.innerWidth);
		updateLayoutBounds();
	});
	stopResize();

	// Stop periodic stock sync on unmount
	offlineWorker.stopStockSync().catch(() => {});
});

// ============================================================================
// PERIODIC STOCK SYNC
// ============================================================================

/**
 * Setup and start periodic stock sync from worker (called when items first load)
 */
async function setupPeriodicStockSync(warehouse) {
	try {
		// Check if user has enabled stock sync in settings
		let syncEnabled = false;
		let syncIntervalMs = 60000; // Default 60 seconds

		try {
			const savedSettings = localStorage.getItem("pos_stock_sync_settings");
			if (savedSettings) {
				const parsed = JSON.parse(savedSettings);
				syncEnabled = parsed.enabled ?? false;
				syncIntervalMs = (parsed.intervalSeconds ?? 60) * 1000;
			}
		} catch (error) {
			log.error("Failed to load stock sync settings:", error);
		}

		// Get all currently loaded item codes from the item store
		const itemCodes = itemStore.allItems.map((item) => item.item_code);

		// Configure stock sync with warehouse and items
		const config = await offlineWorker.configureStockSync({
			warehouse,
			itemCodes,
			intervalMs: syncIntervalMs,
		});

		log.info("Periodic stock sync configured:", config);

		// Only start sync if user has enabled it
		if (syncEnabled) {
			const result = await offlineWorker.startStockSync();
			log.success("Periodic stock sync started:", result.status);
			isStockSyncActive.value = true;
		} else {
			log.info("Stock sync is disabled in settings (not starting)");
			isStockSyncActive.value = false;
		}

		// Listen for stock sync completion events (regardless of enabled state)
		window.addEventListener("stockSyncComplete", handleStockSyncComplete);
		window.addEventListener("stockSyncError", handleStockSyncError);

		// Poll stock sync status every 10 seconds to update the indicator
		const statusPollInterval = setInterval(async () => {
			try {
				const status = await offlineWorker.getStockSyncStatus();
				isStockSyncActive.value = status.enabled;
			} catch (error) {
				// Ignore errors
			}
		}, 10000);

		// Cleanup on unmount
		onUnmounted(() => {
			clearInterval(statusPollInterval);
		});
	} catch (error) {
		log.error("Failed to setup periodic stock sync:", error);
	}
}

/**
 * Handle stock sync completion from worker
 */
async function handleStockSyncComplete(event) {
	const { updated, total, duration } = event.detail;

	log.success(`Background stock sync: ${updated}/${total} items updated in ${duration}ms`);

	// The worker has already updated IndexedDB
	// Now we need to refresh the Pinia stock store from IndexedDB or server
	if (updated > 0) {
		// Trigger a refresh of displayed stock
		// Note: refresh() now preserves reservations internally
		try {
			await stockStore.refresh(null, shiftStore.profileWarehouse);
		} catch (err) {
			log.error("Failed to refresh stock after background sync:", err);
		}

		// Refresh cache stats to update the "Last Sync" timestamp in the tooltip
		try {
			const stats = await offlineWorker.getCacheStats();
			itemStore.cacheStats = stats;
		} catch (error) {
			log.error("Failed to refresh cache stats:", error);
		}
	}
}

/**
 * Handle stock sync errors from worker
 */
function handleStockSyncError(event) {
	const { message } = event.detail;
	log.warn("Background stock sync error:", message);
}

/**
 * Update periodic stock sync with newly loaded items
 * Called when more items are loaded dynamically (pagination, background cache)
 */
async function updatePeriodicStockSyncItems(warehouse) {
	try {
		// Get all currently loaded item codes
		const itemCodes = itemStore.allItems.map((item) => item.item_code);

		// Reconfigure worker with updated item list
		await offlineWorker.configureStockSync({
			warehouse,
			itemCodes,
			// Keep existing interval setting
		});

		log.info(`Updated periodic stock sync with ${itemCodes.length} items`);
	} catch (error) {
		log.error("Failed to update periodic stock sync items:", error);
	}
}

// Cleanup event listeners on unmount
onUnmounted(() => {
	window.removeEventListener("stockSyncComplete", handleStockSyncComplete);
	window.removeEventListener("stockSyncError", handleStockSyncError);
});

// Handlers
async function handleShiftOpened() {
	uiStore.showOpenShiftDialog = false;
	// A new shift starts on All Items
	itemStore.setSelectedItemGroup(null);
	if (shiftStore.currentProfile) {
		cartStore.posProfile = shiftStore.profileName;
		cartStore.posOpeningShift = shiftStore.currentShift?.name;
		// Not awaited: the cashier can pick a customer while the settings load
		cartStore.ensureDefaultCustomer();
		// Load POS Settings first to get tax_inclusive setting
		await posSettingsStore.loadSettings(shiftStore.profileName);
		// Load tax rules with tax_inclusive setting
		await cartStore.loadTaxRules(shiftStore.profileName, posSettingsStore.settings);
	}
	showSuccess(__("You can now start making sales"));
}

function handleShiftClosed() {
	// the order stays open for the next shift, and its link does not stay with the register
	if (cartStore.phoneOrder) handlePutBack();
	uiStore.showCloseShiftDialog = false;
	showSuccess(__("Shift closed successfully"));

	// Check if logout should happen after closing shift
	if (logoutAfterClose.value) {
		logoutAfterClose.value = false;
		// Clear all dialog states to prevent stale state on next login
		uiStore.resetAllDialogs();
		if (isPinRegisterMode) switchCashier("manual");
		else session.logout.submit();
	} else {
		setTimeout(() => {
			openShiftDialog(false);
		}, 500);
	}
}

const weightDialogOpen = ref(false);
const weightItem = ref(null);

// Dish options window (spec 083b): optionsTarget is null when adding, {item_code, uom, key} when correcting
const optionsDialogOpen = ref(false);
const optionsItem = ref(null);
const optionsGroups = ref([]);
const optionsTarget = ref(null);
const optionsLastStep = ref(null);
const optionsInitial = ref(null);

// Scanned codes wait here and enter the cart one at a time (spec 073g)
const scanQueue = createScanQueue({
	search: (code) => (offlineStore.isOffline ? null : itemStore.searchByBarcode(code)),
	searchCache: (code) => offlineWorker.searchCachedItems(code, 500),
	add: handleItemSelected,
	// a product without price asks for it first (spec 086g); the flow is created below
	checkPrice: (item, code) => quickItemFlow.checkPrice(item, code),
	onUnpriced: (verdict, code) => quickItemFlow.onUnpriced(verdict, code),
	quantity: (code) =>
		cartStore.invoiceItems.reduce(
			(sum, line) => (line.item_code === code ? sum + (Number(line.quantity) || 0) : sum),
			0
		),
	isBlocked: () =>
		weightDialogOpen.value ||
		uiStore.showItemSelectionDialog ||
		uiStore.showBatchSerialDialog ||
		uiStore.showPaymentDialog ||
		optionsDialogOpen.value ||
		quickItemOpen.value ||
		ageCheckOpen.value,
});

// A missing code becomes a new product (spec 086b)
const quickItemFlow = createQuickItemFlow({
	store: quickItem,
	queue: scanQueue,
	isOffline: () => offlineStore.isOffline,
	// any other window or a sale on its way: the window does not open by itself
	isBlocked: () =>
		scanQueue.holds > 0 ||
		weightDialogOpen.value ||
		uiStore.showItemSelectionDialog ||
		uiStore.showBatchSerialDialog ||
		uiStore.showPaymentDialog ||
		optionsDialogOpen.value ||
		ageCheckOpen.value ||
		isWindowOpen(),
	warn: showWarning,
	refresh: (itemCode) => itemStore.addFreshItem(itemCode),
});
const {
	open: quickItemOpen,
	mode: quickItemMode,
	code: quickItemCode,
	found: quickItemFound,
	saving: quickItemSaving,
	errorKey: quickItemErrorKey,
	openQuickItem,
	saveQuickItem,
	suggestion: quickItemSuggestion,
	close: closeQuickItem,
} = quickItemFlow;
const quickItemErrorText = computed(() =>
	quickItemErrorKey.value
		? __(quickItemErrorKey.value, [formatCurrency(quickItem.setup.max_price_cents / 100)])
		: ""
);
watch(
	[() => scanQueue.missing.join("|"), () => scanQueue.pending],
	() => quickItemFlow.autoOpen(),
	{ flush: "post" }
);

cartStore.$onAction(({ name }) => {
	if (name === "clearCart") scanQueue.clear();
	if (name === "clearCart") quickItemFlow.reset();
});
onUnmounted(() => scanQueue.clear());
onUnmounted(() => quickItemFlow.reset());

function scansPending() {
	const unfinished = itemsSelectorRef.value?.scanUnfinished() === true;
	if (scanQueue.pending === 0 && !unfinished) return false;
	showWarning(__("Wait until the scanned items are in the cart."));
	return true;
}

function handleWeightConfirmed(weight) {
	try {
		cartStore.addItem(weightItem.value, weight, false, shiftStore.currentProfile);
	} catch (error) {
		uiStore.showError(
			__("Insufficient Stock"),
			error.message,
			__("Item: {0}", [weightItem.value.item_code])
		);
	}
}

// `addons` comes only when the window had a last step
function handleOptionsConfirmed(picks, addons) {
	const fields = choiceFields(optionsGroups.value, picks);
	const { extraItems, config, kept } = windowAnswer(
		optionsLastStep.value,
		addons,
		optionsTarget.value ? optionsItem.value : null
	);
	// The window asked: what was marked. It did not: the line keeps what it had
	Object.assign(
		fields,
		config ? addonFields(addons, config, noteRoom(fields.korvex_choices_text)) : kept
	);
	if (optionsTarget.value) {
		const { item_code, uom, key } = optionsTarget.value;
		cartStore.changeItemChoices(item_code, uom, key, fields, extraItems);
		return;
	}
	try {
		cartStore.addDish(
			{ ...optionsItem.value, ...fields },
			extraItems ?? [],
			shiftStore.currentProfile
		);
	} catch (error) {
		uiStore.showError(
			__("Insufficient Stock"),
			error.message,
			__("Item: {0}", [optionsItem.value.item_code])
		);
	}
}

// Tap on the choice under a cart line: the same window, from step 1 (D-083b.4)
function handleChangeOptions(line) {
	const groups = itemOptions.groupsFor(line?.item_code);
	const lastStep = lineLastStep(line, lastStepFor(line?.item_code));
	if (!opensWindow(cartStore.appOrder, groups, lastStep)) return;
	optionsItem.value = line;
	optionsGroups.value = groups;
	optionsLastStep.value = lastStep;
	// What is marked is what the line has under it
	optionsInitial.value = {
		...readAddons(line),
		extras: extrasOf(cartStore.invoiceItems, line).map((extra) => extra.item_code),
	};
	optionsTarget.value = { item_code: line.item_code, uom: line.uom, key: lineKey(line) };
	optionsDialogOpen.value = true;
}

function handleItemSelected(item, autoAdd = false) {
	if (needsWeightPrompt(posSettingsStore.kioskMode, item)) {
		weightItem.value = item;
		weightDialogOpen.value = true;
		return;
	}
	// Check stock availability first (before any dialogs); the extras follow the same rule
	if (blockedByStock(item, settingsStore.shouldEnforceStockValidation())) {
		showError(
			item.is_bundle
				? __(
						'"{0}" cannot be added to cart. Bundle is out of stock. Allow Negative Stock is disabled.',
						[item.item_name]
				  )
				: __(
						'"{0}" cannot be added to cart. Item is out of stock. Allow Negative Stock is disabled.',
						[item.item_name]
				  )
		);
		return;
	}

	// Dish options: ask first, nothing enters the cart until the last tap (spec 083b)
	const lastStep = lastStepFor(item.item_code);
	if (
		(itemOptions.groupsFor(item.item_code).length > 0 || lastStep) &&
		!item.has_variants &&
		!item.has_batch_no &&
		!item.has_serial_no
	) {
		optionsItem.value = item;
		optionsGroups.value = itemOptions.groupsFor(item.item_code);
		optionsLastStep.value = lastStep;
		optionsInitial.value = null;
		optionsTarget.value = null;
		optionsDialogOpen.value = true;
		return;
	}

	// Auto-add mode
	if (autoAdd) {
		try {
			cartStore.addItem(item, 1, true, shiftStore.currentProfile);
		} catch (error) {
			uiStore.showError(
				__("Insufficient Stock"),
				error.message,
				__("Item: {0}", [item.item_code])
			);
		}
		return;
	}

	// Check for variants
	if (item.has_variants) {
		cartStore.setPendingItem(item, 1, "variant");
		uiStore.showItemSelectionDialog = true;
		return;
	}

	// Check for UOMs
	if (hasUomChoice(item)) {
		cartStore.setPendingItem(item, 1, "uom");
		uiStore.showItemSelectionDialog = true;
		return;
	}

	// Check for batch/serial
	if (item.has_batch_no || item.has_serial_no) {
		cartStore.setPendingItem(item, 1);
		uiStore.showBatchSerialDialog = true;
		return;
	}

	// Add to cart
	try {
		cartStore.addItem(item, 1, false, shiftStore.currentProfile);
	} catch (error) {
		uiStore.showError(
			__("Insufficient Stock"),
			error.message,
			__("Item: {0}", [item.item_code])
		);
	}
}

async function handleEditItem(updatedItem) {
	await cartStore.updateItemDetails(
		updatedItem.item_code,
		updatedItem,
		null,
		lineKey(updatedItem)
	);
}

function handleAdditionalDiscountUpdate(discountAmount) {
	// Update the additional discount value in the cart store
	cartStore.additionalDiscount = discountAmount;

	// Rebuild the cache to recalculate totals
	cartStore.rebuildIncrementalCache();
}

function handleCustomerSelected(selectedCustomer) {
	if (selectedCustomer) {
		cartStore.setCustomer(selectedCustomer);
		uiStore.showCustomerDialog = false;
		showSuccess(__("{0} selected", [selectedCustomer.customer_name]));

		if (pendingPaymentAfterCustomer.value) {
			pendingPaymentAfterCustomer.value = false;
			if (!scansPending()) requestPayment();
		}
	} else {
		cartStore.setCustomer(null);
	}
}

function handleCreateCustomer(searchValue) {
	editCustomer.value = null; // Clear edit mode
	uiStore.setInitialCustomerName(searchValue || "");
	uiStore.showCreateCustomerDialog = true;
}

function handleEditCustomer(customer) {
	editCustomer.value = customer; // Set customer for edit mode
	uiStore.setInitialCustomerName("");
	uiStore.showCreateCustomerDialog = true;
}

function handleProceedToPayment() {
	if (scansPending()) return;
	if (scanQueue.holds > 0) {
		showWarning(__("The last sale is still being saved. Wait a moment."));
		return;
	}
	if (cartStore.isEmpty) {
		showWarning(__("Please add items to cart before proceeding to payment"));
		return;
	}

	const customerValue = cartStore.customer?.name || cartStore.customer;
	if (!customerValue && !shiftStore.profileCustomer) {
		showWarning(__("Please select a customer before proceeding"));
		uiStore.showCustomerDialog = true;
		pendingPaymentAfterCustomer.value = true;
		return;
	}

	requestPayment();
}

// The only place that opens the payment window: `requestPayment` asks for ID first (spec 090b)
function openPayment() {
	// the gift of another day leaves before the total is shown (spec 094b)
	cartStore.refreshGift();
	uiStore.showPaymentDialog = true;
}

async function handleDeleteFailedInvoice() {
	if (!posSettingsStore.allowDeleteOfflineInvoice) return;
	if (!uiStore.errorRetryActionData?.failedInvoiceId) return;

	const invoiceId = uiStore.errorRetryActionData.failedInvoiceId;
	uiStore.clearError();

	try {
		await offlineStore.deleteOfflineInvoice(invoiceId);
	} catch (error) {
		// Error is handled in the store
	}
}

async function handleErrorRetry() {
	uiStore.clearError();
	if (uiStore.errorRetryAction === "payment") {
		setTimeout(() => {
			if (!scansPending()) requestPayment();
		}, 300);
	} else if (uiStore.errorRetryAction === "sync") {
		await offlineStore.loadPendingInvoices();
		setTimeout(() => {
			handleSyncClick();
		}, 300);
	}
}

async function handlePaymentCompleted(paymentData) {
	const releaseScans = scanQueue.hold();
	try {
		if (stopCompletion()) return;
		cartStore.setKitchenOrderType(paymentData.kitchen_order_type ?? null);
		const customerValue = cartStore.customer?.name || cartStore.customer;
		if (!customerValue && !shiftStore.profileCustomer) {
			showWarning(__("Please select a customer before proceeding"));
			uiStore.showPaymentDialog = false;
			uiStore.showCustomerDialog = true;
			return;
		}

		cartStore.payments = [];
		if (paymentData.payments && Array.isArray(paymentData.payments)) {
			paymentData.payments.forEach((p) => {
				cartStore.payments.push({
					mode_of_payment: p.mode_of_payment,
					amount: p.amount,
					type: p.type,
				});
			});
		}

		// Store sales team data if provided
		if (paymentData.sales_team && Array.isArray(paymentData.sales_team)) {
			cartStore.salesTeam = paymentData.sales_team;
		} else {
			cartStore.salesTeam = [];
		}

		// Set delivery date for Sales Orders
		if (paymentData.delivery_date) {
			cartStore.setDeliveryDate(paymentData.delivery_date);
		}

		// Delete draft if it exists (since we're submitting/saving invoice)
		const draftIdToDelete = cartStore.currentDraftId;

		if (offlineStore.isOffline) {
			const invoiceData = {
				pos_profile: cartStore.posProfile,
				posa_pos_opening_shift: cartStore.posOpeningShift,
				customer: customerValue || shiftStore.profileCustomer,
				items: JSON.parse(JSON.stringify(cartStore.offerRows())),
				payments: JSON.parse(JSON.stringify(cartStore.payments)),
				sales_team: JSON.parse(JSON.stringify(cartStore.salesTeam || [])),
				grand_total: cartStore.grandTotal,
				total_tax: cartStore.totalTax,
				total_discount: cartStore.totalDiscount,
			};

			// Quantity offers used (spec 092b): the server does the sum again when it syncs
			const offerClaim = cartStore.offerClaimNow();
			if (offerClaim !== null) invoiceData.korvex_offer_claim = offerClaim;

			// Gift used (spec 094b): the server checks it at sync, a wrong one is refused and
			// without one there is no gift. `?.`: a store without gifts has nothing to declare
			const giftClaim = cartStore.giftClaimNow?.();
			if (giftClaim) invoiceData.korvex_gift_claim = giftClaim;

			// Offline kitchen sale: the type travels with the queued sale and goes out when it syncs
			if (paymentData.kitchen_order_type) {
				invoiceData.korvex_order_type = paymentData.kitchen_order_type;
			}

			// App order: the server validates it when the queued sale syncs (D-031a.13)
			if (cartStore.appOrder?.order_id) {
				invoiceData.bodega_order_id = cartStore.appOrder.order_id;
				if (Number.isInteger(cartStore.appOrder.lines_rev)) {
					invoiceData.bodega_lines_rev = cartStore.appOrder.lines_rev;
				}
			}

			// Age check: the confirmation travels with the queued sale (spec 090b)
			if (cartStore.ageClaim && cartStore.targetDoctype === "Sales Invoice") {
				invoiceData.korvex_age_claim = JSON.stringify(cartStore.ageClaim);
			}

			// Phone order: only its id, validated when the queued sale syncs (D-099c3.3)
			if (cartStore.phoneOrder?.request_id && cartStore.targetDoctype === "Sales Invoice") {
				invoiceData.korvex_phone_order = cartStore.phoneOrder.request_id;
			}

			await offlineStore.saveInvoiceOffline(invoiceData);
			tick();
			const autoPrint = Boolean(shiftStore.autoPrintEnabled);
			if (!autoPrint) {
				uiStore.showSuccess(
					`OFFLINE-${Date.now()}`,
					invoiceData.grand_total,
					paymentData.paid_amount
				);
			}
			uiStore.showPaymentDialog = false;
			cartStore.clearCart();
			releaseScans();
			// Reset cart hash after successful payment
			previousCartHash = "";

			// Delete draft after successful save
			if (draftIdToDelete) {
				draftsStore.deleteDraft(draftIdToDelete);
			}

			if (autoPrint && paymentData.print_receipt !== false) {
				showWarning(__("Invoice saved offline. No receipt was printed."));
			} else {
				showSuccess(__("Invoice saved offline. Will sync when online"));
			}
		} else {
			// Get item codes from cart before clearing
			const soldItemCodes = cartStore.invoiceItems.map((item) => item.item_code);

			const result = await cartStore.submitInvoice();

			if (result) {
				const invoiceName = result.name || result.message?.name || __("Unknown");
				const invoiceTotal = result.grand_total || result.total || 0;
				const paidAmount = paymentData.paid_amount || invoiceTotal;

				uiStore.showPaymentDialog = false;
				cartStore.clearCart();
				releaseScans();
				// Reset cart hash after successful payment
				previousCartHash = "";

				// Refresh the app orders list now, without waiting for it (spec 082)
				appOrders.refreshNow(offlineStore.isOffline);
				// The charged phone order leaves the list (spec 099c3)
				phoneOrders.refreshNow(shiftStore.profileName, offlineStore.isOffline);

				// Delete draft after successful submission
				if (draftIdToDelete) {
					draftsStore.deleteDraft(draftIdToDelete);
				}

				// Refresh stock - Direct API (50-200ms), no Socket.IO lag!
				await stockStore.refresh(soldItemCodes, shiftStore.profileWarehouse);

				if (paymentData.print_receipt === false) {
					await finishWithoutReceipt({
						invoiceName,
						payments: paymentData.payments,
						slip: drawerSlip.setup,
						print: printDrawerSlip,
						success: showSuccess,
						warn: showWarning,
					});
				} else if (shiftStore.autoPrintEnabled) {
					try {
						const printed = await handlePrintInvoice({ name: invoiceName });
						if (printed || !posSettingsStore.silentPrint) {
							showSuccess(__("Invoice {0} created and sent to printer", [invoiceName]));
						}
					} catch (error) {
						log.error("Auto-print error:", error);
						showWarning(__("Invoice {0} created but print failed", [invoiceName]));
					}
				} else {
					uiStore.showSuccess(invoiceName, invoiceTotal, paidAmount);
					showSuccess(__("Invoice {0} created successfully", [invoiceName]));
				}
			}
		}
	} catch (error) {
		log.error("Error submitting invoice:", error);
		uiStore.showPaymentDialog = false;

		const errorContext = parseError(error);
		uiStore.showError(
			errorContext.title || __("Error"),
			errorContext.message || __("An unexpected error occurred"),
			errorContext.technicalDetails || null,
			errorContext.retryable ? "payment" : null
		);

		if (errorContext.type === "error") {
			showError(errorContext.message);
		} else if (errorContext.type === "warning") {
			showWarning(errorContext.message);
		} else {
			showWarning(errorContext.message);
		}
	} finally {
		releaseScans();
	}
}

function handleClearCart() {
	if (cartStore.isEmpty) return;
	uiStore.showClearCartDialog = true;
}

function confirmClearCart() {
	cartStore.clearCart();
	// Reset cart hash when cart is cleared
	previousCartHash = "";
	uiStore.showClearCartDialog = false;
	showSuccess(__("All items removed from cart"));
}

async function handleOptionSelected(option) {
	if (!cartStore.pendingItem) return;

	try {
		if (option.type === "variant") {
			const variant = option.data;

			if (variant.item_uoms && variant.item_uoms.length > 0) {
				cartStore.setPendingItem(variant, cartStore.pendingItemQty, "uom");
				return;
			}

			if (variant.has_batch_no || variant.has_serial_no) {
				cartStore.setPendingItem(variant, cartStore.pendingItemQty);
				uiStore.showItemSelectionDialog = false;
				uiStore.showBatchSerialDialog = true;
			} else {
				try {
					cartStore.addItem(
						variant,
						cartStore.pendingItemQty,
						false,
						shiftStore.currentProfile
					);
					uiStore.showItemSelectionDialog = false;
					cartStore.clearPendingItem();
					showSuccess(__("{0} added to cart", [variant.item_name]));
				} catch (error) {
					showError(error.message);
				}
			}
		} else if (option.type === "uom") {
			const qty = option.quantity || cartStore.pendingItemQty;
			const itemDetails = await cartStore.getItemDetailsResource.submit({
				item_code: cartStore.pendingItem.item_code,
				pos_profile: cartStore.posProfile,
				customer: cartStore.customer?.name || cartStore.customer,
				qty: qty,
				uom: option.uom,
			});

			const itemToAdd = {
				...cartStore.pendingItem,
				uom: option.uom,
				conversion_factor: option.conversion_factor,
				rate: itemDetails.price_list_rate || itemDetails.rate,
				price_list_rate: itemDetails.price_list_rate,
			};

			if (itemToAdd.has_batch_no || itemToAdd.has_serial_no) {
				cartStore.setPendingItem(itemToAdd, qty);
				uiStore.showItemSelectionDialog = false;
				uiStore.showBatchSerialDialog = true;
			} else {
				try {
					cartStore.addItem(itemToAdd, qty, false, shiftStore.currentProfile);
					uiStore.showItemSelectionDialog = false;
					cartStore.clearPendingItem();
					showSuccess(__("{0} ({1}) added to cart", [itemToAdd.item_name, option.uom]));
				} catch (error) {
					showError(error.message);
				}
			}
		}
	} catch (error) {
		log.error("Error handling option selection:", error);
		showError(__("Failed to process selection. Please try again."));
	}
}

function handleCloseShift() {
	uiStore.showCloseShiftDialog = true;
}

function formatCurrency(amount) {
	return Number.parseFloat(amount || 0).toFixed(2);
}

function confirmLogout() {
	logoutAfterClose.value = false;
	if (isPinRegisterMode) {
		switchCashier("manual");
		return;
	}
	// Clear cart to prevent stale items on next login
	cartStore.clearCart();
	// Clear all dialog states to prevent stale state on next login
	uiStore.resetAllDialogs();
	session.logout.submit();
}

function logoutWithCloseShift() {
	// Open close shift dialog and remember to logout after closing
	logoutAfterClose.value = true;
	uiStore.showLogoutDialog = false;
	uiStore.showCloseShiftDialog = true;
}

async function handleSaveDraft() {
	if (scansPending()) return;
	// the server has it: a draft would be a copy that can be charged late (D-099c3.4)
	if (cartStore.phoneOrder) {
		showWarning(__("This order is already saved. Tap Put back instead."));
		return;
	}
	const savedDraft = await draftsStore.saveDraftInvoice(
		cartStore.invoiceItems,
		cartStore.customer,
		cartStore.posProfile,
		cartStore.appliedOffers,
		cartStore.currentDraftId,
		cartStore.appOrder,
		appOrders.missing
	);
	if (savedDraft) {
		cartStore.clearCart();
		// Reset cart hash when cart is saved as draft and cleared
		previousCartHash = "";
	}
}

// Phone orders (spec 099c): to the kitchen now, charged later
const phoneSendOpen = ref(false);
const phoneSendError = ref("");
const showSendToKitchen = computed(() =>
	canSendPhone({
		enabled: phoneOrders.enabled,
		items: cartStore.invoiceItems,
		groups: kitchenBand.kitchenItemGroups,
		targetDoctype: cartStore.targetDoctype,
		appOrder: cartStore.appOrder,
		phoneOrder: cartStore.phoneOrder,
		orders: phoneOrders.orders,
		unsure: phoneOrders.pendingSend?.unsure === true,
	})
);
const phoneAddable = computed(() => addableOrders(phoneOrders.orders));
// A send without an answer travels with its own total, whatever the cart says now
const phoneTotal = computed(() =>
	phoneOrders.pendingSend
		? phoneOrders.pendingSend.payload.quoted_cents / 100
		: cartStore.grandTotal
);

// No customer, payment or ID here: those are asked when charging (D-099c.5)
function handleSendToKitchen() {
	if (scansPending()) return;
	if (scanQueue.holds > 0) {
		showWarning(__("The last sale is still being saved. Wait a moment."));
		return;
	}
	if (offlineStore.isOffline) {
		showWarning(
			__("No internet. This order cannot be sent or saved as pending. Tell the kitchen in person.")
		);
		return;
	}
	phoneSendError.value = "";
	phoneSendOpen.value = true;
}

async function handlePhoneSend(choice) {
	if (offlineStore.isOffline) return;
	phoneSendError.value = "";
	const request = phoneOrders.send(() => ({
		pos_profile: shiftStore.profileName,
		pos_opening_shift: shiftStore.currentShift?.name,
		fulfillment: choice.fulfillment,
		order_type: choice.order_type,
		lines: phoneLines(cartStore.invoiceItems),
		quoted_cents: Math.round(cartStore.grandTotal * 100),
		customer_name: choice.customer_name,
		add_to: choice.add_to,
	}));
	// the body that is travelling: a retry sends the first one again
	const sent = phoneOrders.pendingSend?.payload;
	const result = await request;
	if (result.status === "busy" || result.status === "unsure") return;
	if (result.status !== "ok") {
		const key = phoneReasonKey(result.status);
		phoneSendError.value = __(key);
		return;
	}
	phoneSendOpen.value = false;
	// a cart that changed since that body was sent stays
	if (JSON.stringify(phoneLines(cartStore.invoiceItems)) === JSON.stringify(sent.lines)) {
		const draftIdToDelete = cartStore.currentDraftId;
		cartStore.clearCart();
		previousCartHash = "";
		if (draftIdToDelete) draftsStore.deleteDraft(draftIdToDelete);
	}
	if (!sent.add_to) {
		showSuccess(__("Sent to the kitchen. It stays in Orders to charge until you charge it."));
		return;
	}
	const number = orderNumber(result.order);
	const added = result.order.tickets?.find((ticket) => ticket.request_id === sent.request_id);
	if (added?.reason === "no_kitchen_lines") {
		showWarning(
			__("Added to order {0}. The kitchen gets no slip: put it in the bag yourself.", [number])
		);
	} else {
		showSuccess(__("Added to order {0}.", [number]));
	}
}

async function handleLoadDraft(draft) {
	if (scansPending()) return;
	try {
		// A phone order is never kept as a draft: it stays open on the server (D-099c3.4)
		if (cartStore.phoneOrder) handlePutBack();

		// If current cart has items, save it as draft before loading new one
		if (!cartStore.isEmpty) {
			const saved = await draftsStore.saveDraftInvoice(
				cartStore.invoiceItems,
				cartStore.customer,
				cartStore.posProfile,
				cartStore.appliedOffers,
				cartStore.currentDraftId,
				cartStore.appOrder,
				appOrders.missing
			);

			if (!saved) {
				showError(
					__(
						"Failed to save current cart. Draft loading cancelled to prevent data loss."
					)
				);
				return;
			}
			// No need to clear here as we're about to overwrite cart contents
		}

		const draftData = await draftsStore.loadDraft(draft);
		cartStore.setAppOrder(null);
		appOrders.missing = [];
		// one could have been loaded while the draft was being read
		cartStore.setPhoneOrder(null);
		cartStore.invoiceItems = draftData.items;
		cartStore.setAgeClaim(null);
		cartStore.setCustomer(draftData.customer);
		cartStore.currentDraftId = draft.draft_id; // Set current draft ID

		// Restore the app order link before offers, so an offers failure keeps it (spec 082)
		if (draftData.app_order && !cartStore.isEmpty) {
			cartStore.setAppOrder(draftData.app_order);
			appOrders.missing = draftData.app_order_missing;
		}

		// Rebuild incremental cache to recalculate totals
		cartStore.rebuildIncrementalCache();

		// Restore applied offers if they were saved
		if (draftData.applied_offers && draftData.applied_offers.length > 0) {
			cartStore.appliedOffers = draftData.applied_offers;
			// Trigger offer reapplication to ensure they apply to all items
			await cartStore.reapplyOffer(shiftStore.currentProfile);
		}

		// Initialize cart hash for the loaded cart so watchers work correctly
		previousCartHash = computeCartHash();

		uiStore.showDraftDialog = false;
	} catch (error) {
		log.error("Error loading draft:", error);
	}
}

function handleReturnCreated(returnInvoice) {
	showSuccess(__("Return invoice {0} created successfully", [returnInvoice.name]));
}

function handleDiscountApplied(discount) {
	cartStore.applyDiscountToCart(discount);
	uiStore.showCouponDialog = false;
}

function handleDiscountRemoved() {
	cartStore.removeDiscountFromCart();
}

async function handleApplyOffer(offer) {
	const success = await cartStore.applyOffer(
		offer,
		shiftStore.currentProfile,
		offersDialogRef.value
	);
	if (success) {
		uiStore.showOffersDialog = false;
	}
}

function handleBatchSerialSelected(batchSerial) {
	if (cartStore.pendingItem) {
		// Use quantity from batchSerial if provided (for multiple serial numbers), otherwise use pendingItemQty
		const qty = batchSerial.quantity || cartStore.pendingItemQty;
		const itemToAdd = {
			...cartStore.pendingItem,
			quantity: qty,
			...batchSerial,
		};
		try {
			cartStore.addItem(itemToAdd, qty, false, shiftStore.currentProfile);
			cartStore.clearPendingItem();
		} catch (error) {
			showError(error.message);
		}
	}
}

function openShiftDialog(viewOnly) {
	shiftViewOnly.value = viewOnly === true;
	uiStore.showOpenShiftDialog = true;
}

function openReturnDialog() {
	if (!posSettingsStore.allowReturn) return;
	uiStore.showReturnDialog = true;
}

function handleCreateReturnFromHistory(invoice) {
	if (!posSettingsStore.allowReturn) return;
	uiStore.showReturnDialog = true;
	showWarning(__("Creating return for invoice {0}", [invoice.name]));
}

async function handleCustomerCreated(newCustomer) {
	cartStore.setCustomer(newCustomer);
	uiStore.showCreateCustomerDialog = false;
	editCustomer.value = null; // Clear edit mode

	// Add new customer to IndexedDB cache for instant search availability
	await customerSearchStore.addCustomerToCache(newCustomer);

	showSuccess(__("{0} created and selected", [newCustomer.customer_name]));
}

async function handleCustomerUpdated(updatedCustomer) {
	cartStore.setCustomer(updatedCustomer);
	uiStore.showCreateCustomerDialog = false;
	editCustomer.value = null; // Clear edit mode

	// Update customer in IndexedDB cache for instant search availability
	await customerSearchStore.addCustomerToCache(updatedCustomer);

	showSuccess(__("{0} updated", [updatedCustomer.customer_name]));
}

async function handleRefresh() {
	try {
		log.info("Manual stock refresh initiated");

		// Refresh stock from server
		// Note: refresh() now preserves reservations internally
		await stockStore.refresh(null, shiftStore.profileWarehouse);

		// Refresh cache stats to update "Last Updated" timestamp
		const stats = await offlineWorker.getCacheStats();
		itemStore.cacheStats = stats;

		log.success("Manual stock refresh completed");
	} catch (error) {
		log.error("Manual stock refresh failed:", error);
	}
}

function handleClearCache() {
	showClearCacheDialog.value = true;
}

async function confirmClearCache() {
	try {
		// Keep overlay open to show clearing animation
		log.info("Clearing cached data...");

		// Import the clear functions from db.js
		const { clearCachedData, clearBrowserCache } = await import("@/utils/offline/db.js");

		// Clear IndexedDB cache (preserves invoices, drafts, and settings by default)
		const dbResult = await clearCachedData({
			preserveInvoices: true,
			preserveDrafts: true,
			preserveSettings: true,
		});

		// Clear browser localStorage and sessionStorage
		const browserResult = clearBrowserCache();

		if (dbResult.success && browserResult.success) {
			log.success("Cache cleared successfully", {
				db: dbResult.cleared,
				browser: browserResult.cleared,
			});

			// Invalidate item store cache
			itemStore.invalidateCache();

			// Reload items to fetch fresh data
			if (itemsSelectorRef.value) {
				await itemsSelectorRef.value.loadItems();
			}

			// Refresh stock
			await stockStore.refresh(null, shiftStore.profileWarehouse);

			// Update cache stats
			const stats = await offlineWorker.getCacheStats();
			itemStore.cacheStats = stats;

			// Close overlay and reset state
			showClearCacheDialog.value = false;
			if (clearCacheOverlayRef.value) {
				clearCacheOverlayRef.value.reset();
			}

			showSuccess(__("All cached data has been cleared successfully"));
		} else {
			throw new Error("Failed to clear cache completely");
		}
	} catch (error) {
		log.error("Error clearing cache:", error);

		// Close overlay on error
		showClearCacheDialog.value = false;
		if (clearCacheOverlayRef.value) {
			clearCacheOverlayRef.value.reset();
		}

		showError(__("Failed to clear cache. Please try again."));
	}
}

async function handleEditOfflineInvoice(invoice) {
	if (!posSettingsStore.allowDeleteOfflineInvoice) return;
	try {
		cartStore.clearCart();

		const invoiceData = invoice.data;

		if (invoiceData.customer) {
			cartStore.setCustomer(invoiceData.customer);
		}

		if (invoiceData.items && invoiceData.items.length > 0) {
			for (const item of invoiceData.items) {
				// Use autoAdd=true to skip stock validation when loading saved invoices
				// Check both quantity and qty fields since items are stored with 'quantity'
				cartStore.addItem(
					item,
					item.quantity || item.qty || 1,
					true,
					shiftStore.currentProfile
				);
			}
		}

		// A phone order keeps its link, so charging again still closes it (spec 099c3). Without it
		// in the list only the id is known
		phoneMissing.value = [];
		const phoneOrderId = invoiceData.korvex_phone_order;
		if (phoneOrderId) {
			cartStore.setPhoneOrder(phoneOrders.find(phoneOrderId) ?? { request_id: phoneOrderId });
		}

		// Initialize cart hash for the loaded cart so watchers work correctly
		previousCartHash = computeCartHash();

		await offlineStore.deleteOfflineInvoice(invoice.id);

		showSuccess(__("Invoice loaded to cart for editing"));
	} catch (error) {
		log.error("Error editing offline invoice:", error);
	}
}

async function handleDeleteOfflineInvoice(invoiceId) {
	if (!posSettingsStore.allowDeleteOfflineInvoice) return;
	try {
		await offlineStore.deleteOfflineInvoice(invoiceId);
	} catch (error) {
		log.error("Error deleting offline invoice:", error);
	}
}

async function handleSyncClick() {
	if (offlineStore.hasPendingInvoices) {
		await offlineStore.loadPendingInvoices();
		uiStore.showOfflineInvoicesDialog = true;
		return;
	}

	showSuccess(__("No pending invoices to sync"));
}

async function handleSyncAll() {
	if (offlineStore.isOffline) {
		showWarning(__("Cannot sync while offline"));
		return;
	}

	try {
		const result = await offlineStore.syncAllPending();

		// Refresh stock after successful sync (when online)
		if (result.success > 0 && itemsSelectorRef.value) {
			await itemsSelectorRef.value.loadItems();
		}

		if (result.failed > 0 && result.errors && result.errors.length > 0) {
			const firstError = result.errors[0];
			const errorContext = parseError(firstError.error);

			uiStore.showError(
				errorContext.title,
				__(
					"Failed to sync invoice for {0}\n\n${1}\n\nYou can delete this invoice from the offline queue if you don't need it.",
					[firstError.customer, errorContext.message]
				),
				errorContext.technicalDetails || __("Invoice ID: {0}", [firstError.invoiceId]),
				"sync",
				{ failedInvoiceId: firstError.invoiceId }
			);
		} else if (result.failed > 0) {
			showWarning(__("{0} invoice(s) failed to sync", [result.failed]));
		}
	} catch (error) {
		log.error("Sync error:", error);
		const errorContext = parseError(error);
		uiStore.showError(
			errorContext.title,
			errorContext.message,
			errorContext.technicalDetails,
			"sync"
		);
	}
}

// Resizable layout helpers
function updateLayoutBounds() {
	if (!containerRef.value) return;
	const containerWidth = containerRef.value.offsetWidth;
	uiStore.updateLayoutBounds(containerWidth);
}

function startResize(event) {
	if (!containerRef.value || !dividerRef.value) {
		return;
	}
	if (event.isPrimary === false) {
		return;
	}
	if (event.button !== undefined && event.button !== 0 && event.pointerType !== "touch") {
		return;
	}

	updateLayoutBounds();

	resizeState = {
		pointerId: event.pointerId,
		startX: event.clientX,
		startWidth: uiStore.leftPanelWidth,
		containerWidth: containerRef.value?.offsetWidth ?? 1120,
	};

	uiStore.setResizing(true);

	bodyStyleSnapshot = {
		cursor: document.body.style.cursor,
		userSelect: document.body.style.userSelect,
	};

	// Add document-level event listeners for dragging
	document.addEventListener("pointermove", handleResize);
	document.addEventListener("pointerup", stopResize);
	document.addEventListener("pointercancel", stopResize);

	dividerRef.value.setPointerCapture?.(event.pointerId);
	document.body.style.cursor = "col-resize";
	document.body.style.userSelect = "none";
	event.preventDefault();
}

function handleResize(event) {
	if (
		!uiStore.isResizing ||
		!resizeState ||
		(event.pointerId ?? resizeState.pointerId) !== resizeState.pointerId
	) {
		return;
	}

	event.preventDefault();

	const containerWidth = containerRef.value?.offsetWidth ?? resizeState.containerWidth;
	resizeState.containerWidth = containerWidth;

	const deltaX = event.clientX - resizeState.startX;
	// In RTL, dragging right should decrease width, so invert deltaX
	const adjustedDelta = isRTL.value ? -deltaX : deltaX;
	const rawWidth = resizeState.startWidth + adjustedDelta;

	uiStore.setLeftPanelWidth(rawWidth, containerWidth);
}

function stopResize(event) {
	if (!uiStore.isResizing || !resizeState) {
		return;
	}

	if (event?.pointerId !== undefined && event.pointerId !== resizeState.pointerId) {
		return;
	}

	if (event?.preventDefault) {
		event.preventDefault();
	}

	// Remove document-level event listeners
	document.removeEventListener("pointermove", handleResize);
	document.removeEventListener("pointerup", stopResize);
	document.removeEventListener("pointercancel", stopResize);

	if (dividerRef.value?.hasPointerCapture?.(resizeState.pointerId)) {
		dividerRef.value.releasePointerCapture(resizeState.pointerId);
	}

	uiStore.setResizing(false);
	resizeState = null;
	restoreBodyStyles();
	updateLayoutBounds();
}

function restoreBodyStyles() {
	if (!bodyStyleSnapshot) {
		return;
	}

	document.body.style.cursor = bodyStyleSnapshot.cursor || "";
	document.body.style.userSelect = bodyStyleSnapshot.userSelect || "";
	bodyStyleSnapshot = null;
}

// Management and Promotion handlers
function handleManagementMenuClick(menuItem) {
	if (!canOpenManagementItem(menuItem, canEditSettings.value, canLookupStock.value)) return;
	if (menuItem === "promotions") {
		showPromotionManagement.value = true;
	} else if (menuItem === "settings") {
		showPOSSettings.value = true;
	} else if (menuItem === "invoices") {
		// Load invoice history data before showing
		loadInvoiceHistoryData();
		// Load drafts data
		draftsStore.loadDrafts();
		showInvoiceManagement.value = true;
	} else if (menuItem === "products") {
		// Open Stock Lookup dialog in search mode
		showStockLookup.value = true;
	}
}

// Load invoice history data
async function loadInvoiceHistoryData() {
	log.info("Loading invoice history data for profile:", shiftStore.profileName);

	// Also reload drafts
	await draftsStore.loadDrafts();

	try {
		// Use custom API from pos_next.api.invoices
		const result = await call("pos_next.api.invoices.get_invoices", {
			pos_profile: shiftStore.profileName,
			limit: 100,
		});

		invoiceHistoryData.value = result || [];
		log.info("Loaded invoice history:", invoiceHistoryData.value.length, "invoices");
	} catch (error) {
		log.error("Error loading invoice history:", error);
		invoiceHistoryData.value = [];
	}
}

// Handle invoice actions from InvoiceManagement
function handleViewInvoice(invoice) {
	selectedInvoiceForView.value = invoice.name || invoice;
	showInvoiceDetail.value = true;
}

// Centralized print handler - uses printInvoice.js utilities
async function handlePrintInvoice(invoiceData) {
	try {
		// Always print by name: the server resolves the invoice's own POS Profile print format.
		if (posSettingsStore.silentPrint) {
			await printInvoiceByName(invoiceData.name, null, null, { silent: true });
		} else {
			await printInvoiceByName(invoiceData.name);
		}
		return true;
	} catch (error) {
		log.error("Error printing invoice:", error);
		window.frappe?.msgprint({
			title: "Error",
			message: "Failed to print invoice",
			indicator: "red",
		});
		if (posSettingsStore.silentPrint) {
			showError(__("Receipt not printed. Press Print to try again."));
		}
		return false;
	}
}

// Note: handleLoadDraft already exists above, will delegate to it
function handleLoadDraftFromManagement(draft) {
	handleLoadDraft(draft);
	showInvoiceManagement.value = false;
}

function handleDeleteDraft(draftId) {
	draftsStore.deleteDraft(draftId);
}

async function handleWarehouseChanged(newWarehouse) {
	log.info("Warehouse changed to:", newWarehouse);

	try {
		// Update the shift store with new warehouse
		if (shiftStore.currentProfile) {
			shiftStore.currentProfile.warehouse = newWarehouse;
		}

		// Clear item search cache to force reload from new warehouse
		itemStore.invalidateCache();

		// Reload items with new warehouse stock quantities
		if (itemsSelectorRef.value) {
			await itemsSelectorRef.value.loadItems();
		}

		showSuccess(__("Switched to {0}. Stock quantities refreshed.", [newWarehouse]));
	} catch (error) {
		log.error("Error handling warehouse change:", error);
		showWarning(__("Warehouse updated but failed to reload stock. Please refresh manually."));
	}
}

function handlePromotionSaved(data) {
	showSuccess(data.message || __("Promotion saved successfully"));
}

// Optimized tab switching for mobile with RAF for smooth transitions
function handleTabSwitch(tab) {
	// Use requestAnimationFrame to ensure smooth transitions
	requestAnimationFrame(() => {
		uiStore.setMobileTab(tab);
	});
}
</script>
