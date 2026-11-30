// @vitest-environment jsdom
import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { nextTick } from "vue"

const mocks = vi.hoisted(() => ({
	clearCart: vi.fn(),
	ensureCSRFToken: vi.fn(),
	postPin: vi.fn(),
	push: vi.fn(),
	resetAllDialogs: vi.fn(),
	resetLogin: vi.fn(),
	setCSRFToken: vi.fn(),
	submitLogin: vi.fn(),
}))

vi.mock("@/stores/posCart", () => ({
	usePOSCartStore: () => ({ clearCart: mocks.clearCart }),
}))

vi.mock("@/stores/posUI", () => ({
	usePOSUIStore: () => ({ resetAllDialogs: mocks.resetAllDialogs }),
}))

vi.mock("../composables/useShift", async () => {
	const { ref } = await import("vue")
	return {
		useShift: () => ({
			shiftState: ref({
				company: null,
				isOpen: false,
				pos_opening_shift: null,
				pos_profile: null,
			}),
		}),
	}
})

vi.mock("../components/ShiftOpeningDialog.vue", () => ({
	default: {
		name: "ShiftOpeningDialogStub",
		props: ["modelValue"],
		emits: ["update:modelValue", "shift-opened", "dialog-closed"],
		template: "<div />",
	},
}))

vi.mock("../utils/pinLogin", async (importOriginal) => ({
	...(await importOriginal()),
	postPin: mocks.postPin,
}))

vi.mock("../components/PinPad.vue", () => ({
	default: {
		name: "PinPadStub",
		props: ["device", "cashiers", "initialOutcome"],
		emits: ["fallback", "reprobe"],
		template: '<div data-testid="pin-pad" />',
	},
}))

vi.mock("../data/session", async () => {
	const { reactive } = await import("vue")
	return {
		session: reactive({
			isLoggedIn: false,
			login: {
				error: null,
				loading: false,
				reset: mocks.resetLogin,
				submit: mocks.submitLogin,
			},
		}),
	}
})

vi.mock("../utils/csrf", () => ({
	ensureCSRFToken: mocks.ensureCSRFToken,
}))

vi.mock("../utils/offline/workerClient", () => ({
	offlineWorker: { setCSRFToken: mocks.setCSRFToken },
}))

vi.mock("vue-router", () => ({
	useRouter: () => ({ push: mocks.push }),
}))

vi.mock("frappe-ui", () => ({
	FeatherIcon: {
		props: ["name"],
		template: '<span aria-hidden="true" />',
	},
}))

import ShiftOpeningDialog from "../components/ShiftOpeningDialog.vue"
import PinPad from "../components/PinPad.vue"
import { session } from "../data/session"
import { PIN_CASHIERS_URL } from "../utils/pinLogin"
import Login from "./Login.vue"

enableAutoUnmount(afterEach)

function mountLogin() {
	return mount(Login, {
		global: {
			config: {
				globalProperties: {
					__: (message) => message,
				},
			},
		},
	})
}

function deferred() {
	let resolve
	const promise = new Promise((resolvePromise) => {
		resolve = resolvePromise
	})
	return { promise, resolve }
}

describe("KORVEXCIO point-of-sale login", () => {
	beforeEach(() => {
		vi.resetAllMocks()
		mocks.postPin.mockResolvedValue({ kind: "disabled" })
		session.isLoggedIn = false
		session.login.error = null
		session.login.loading = false
		mocks.resetLogin.mockImplementation(() => {
			session.login.error = null
		})
		window.csrf_token = undefined
	})

	afterEach(() => {
		window.csrf_token = undefined
	})

	it("identifies Korvexcio and submits the entered credentials", async () => {
		const wrapper = mountLogin()

		expect(wrapper.get("h1").text()).toBe("KORVEXCIO")
		expect(wrapper.text()).toContain("Point of sale")

		const email = wrapper.get('input[name="email"]')
		const password = wrapper.get('input[name="password"]')
		expect(email.element.labels[0].textContent).toContain("Username or email")
		expect(password.element.labels[0].textContent).toContain("Password")

		await email.setValue("  cashier@example.com  ")
		await password.setValue("secret passphrase")
		await wrapper.get("form").trigger("submit")

		expect(mocks.submitLogin).toHaveBeenCalledOnce()
		expect(mocks.submitLogin).toHaveBeenCalledWith({
			email: "cashier@example.com",
			password: "secret passphrase",
		})
	})

	it("disables editing and submission while login is pending", async () => {
		const wrapper = mountLogin()
		session.login.loading = true
		await nextTick()

		for (const control of wrapper.findAll("input, button")) {
			expect(control.element.disabled).toBe(true)
		}
		expect(wrapper.get('button[type="submit"]').text()).toContain(
			"Signing in",
		)

		session.login.loading = false
		await nextTick()
		for (const control of wrapper.findAll("input, button")) {
			expect(control.element.disabled).toBe(false)
		}
	})

	it("announces login errors and clears them when credentials change", async () => {
		const wrapper = mountLogin()
		session.login.error = { messages: ["Credenciales inválidas"] }
		await nextTick()

		expect(wrapper.get('[role="alert"]').text()).toContain(
			"Credenciales inválidas",
		)
		await wrapper.get('input[name="email"]').setValue("cashier@example.com")
		expect(wrapper.find('[role="alert"]').exists()).toBe(false)
		expect(mocks.submitLogin).not.toHaveBeenCalled()
	})

	it("toggles password visibility without submitting or changing its value", async () => {
		const wrapper = mountLogin()
		const password = wrapper.get('input[name="password"]')
		await password.setValue("secret passphrase")

		await wrapper
			.get('button[aria-label="Show password"]')
			.trigger("click")
		expect(password.attributes("type")).toBe("text")
		expect(password.element.value).toBe("secret passphrase")

		await wrapper
			.get('button[aria-label="Hide password"]')
			.trigger("click")
		expect(password.attributes("type")).toBe("password")
		expect(password.element.value).toBe("secret passphrase")
		expect(mocks.submitLogin).not.toHaveBeenCalled()
	})

	it("waits for CSRF and worker synchronization before opening the shift dialog", async () => {
		const csrf = deferred()
		const worker = deferred()
		mocks.ensureCSRFToken.mockImplementation(async () => {
			await csrf.promise
			window.csrf_token = "test-only-csrf"
		})
		mocks.setCSRFToken.mockReturnValue(worker.promise)
		const wrapper = mountLogin()
		const dialog = wrapper.getComponent(ShiftOpeningDialog)

		session.isLoggedIn = true
		await nextTick()
		expect(mocks.ensureCSRFToken).toHaveBeenCalledOnce()
		expect(mocks.setCSRFToken).not.toHaveBeenCalled()
		expect(dialog.props("modelValue")).toBe(false)

		csrf.resolve()
		await flushPromises()
		expect(mocks.setCSRFToken).toHaveBeenCalledOnce()
		expect(mocks.setCSRFToken).toHaveBeenCalledWith("test-only-csrf")
		expect(dialog.props("modelValue")).toBe(false)
		expect(mocks.push).not.toHaveBeenCalled()

		worker.resolve()
		await flushPromises()
		expect(dialog.props("modelValue")).toBe(true)
		expect(mocks.push).not.toHaveBeenCalled()

		dialog.vm.$emit("shift-opened")
		await nextTick()
		expect(mocks.push).toHaveBeenCalledWith({ name: "POSSale" })
	})

	it.each(["cancelled", "resumed"])(
		"navigates to the sale when the shift dialog reports %s",
		async (reason) => {
			const wrapper = mountLogin()
			session.isLoggedIn = true
			await flushPromises()
			const dialog = wrapper.getComponent(ShiftOpeningDialog)

			dialog.vm.$emit("dialog-closed", { reason })
			await nextTick()
			expect(mocks.push).toHaveBeenCalledWith({ name: "POSSale" })
		},
	)

	it("navigates to the sale when an authenticated user dismisses the open dialog", async () => {
		const wrapper = mountLogin()
		session.isLoggedIn = true
		await flushPromises()
		const dialog = wrapper.getComponent(ShiftOpeningDialog)
		expect(dialog.props("modelValue")).toBe(true)

		dialog.vm.$emit("update:modelValue", false)
		await nextTick()
		expect(dialog.props("modelValue")).toBe(false)
		expect(mocks.push).toHaveBeenCalledWith({ name: "POSSale" })
	})

	it("060a: probe ok shows the PIN pad instead of the form", async () => {
		const cashiers = [{ id: "C1", name: "Ana" }]
		mocks.postPin.mockResolvedValue({ kind: "ok", device: "Front", cashiers })
		const wrapper = mountLogin()
		await flushPromises()

		expect(mocks.postPin).toHaveBeenCalledTimes(1)
		expect(mocks.postPin).toHaveBeenCalledWith(PIN_CASHIERS_URL, {})
		const pad = wrapper.getComponent(PinPad)
		expect(pad.props("device")).toBe("Front")
		expect(pad.props("cashiers")).toEqual(cashiers)
		expect(pad.props("initialOutcome")).toBeNull()
		expect(wrapper.find('input[name="email"]').exists()).toBe(false)
		expect(wrapper.find("form").exists()).toBe(false)
	})

	it("060a: disabled and device_invalid keep the password form without notice", async () => {
		for (const kind of ["disabled", "device_invalid"]) {
			mocks.postPin.mockResolvedValue({ kind })
			const wrapper = mountLogin()
			await flushPromises()

			expect(wrapper.findComponent(PinPad).exists()).toBe(false)
			expect(wrapper.find('input[name="email"]').exists()).toBe(true)
			expect(wrapper.find('[role="status"]').exists()).toBe(false)
			wrapper.unmount()
		}
	})

	it("060a: probe failure keeps the form with a notice and retries", async () => {
		mocks.postPin.mockResolvedValue({ kind: "offline" })
		const wrapper = mountLogin()
		await flushPromises()

		expect(wrapper.find('input[name="email"]').exists()).toBe(true)
		expect(wrapper.get('[role="status"]').text()).toBe(
			"No connection. Signing in needs a connection.",
		)
		expect(mocks.postPin).toHaveBeenCalledTimes(1)

		const retry = wrapper
			.findAll("button")
			.find((button) => button.text() === "Try PIN again")
		await retry.trigger("click")
		await flushPromises()
		expect(mocks.postPin).toHaveBeenCalledTimes(2)

		window.dispatchEvent(new Event("online"))
		await flushPromises()
		expect(mocks.postPin).toHaveBeenCalledTimes(3)
		for (const call of mocks.postPin.mock.calls) {
			expect(call[0]).toBe(PIN_CASHIERS_URL)
		}
	})

	it("060a: device_locked shows the PIN pad with that outcome", async () => {
		const outcome = { kind: "device_locked", device: "Front" }
		mocks.postPin.mockResolvedValue(outcome)
		const wrapper = mountLogin()
		await flushPromises()

		const pad = wrapper.getComponent(PinPad)
		expect(pad.props("initialOutcome")).toEqual(outcome)
		expect(pad.props("cashiers")).toEqual([])
		expect(wrapper.find('input[name="email"]').exists()).toBe(false)
	})

	it("060a: fallback from the pad shows the form", async () => {
		mocks.postPin.mockResolvedValue({ kind: "ok", device: "Front", cashiers: [] })
		const wrapper = mountLogin()
		await flushPromises()

		wrapper.getComponent(PinPad).vm.$emit("fallback", { kind: "device_invalid" })
		await flushPromises()
		expect(wrapper.find('input[name="email"]').exists()).toBe(true)
		expect(wrapper.find("form").exists()).toBe(true)
		expect(wrapper.get('[role="status"]').text()).toBe(
			"This register is not enrolled for PIN sign-in. Ask the owner.",
		)
		expect(wrapper.findComponent(PinPad).exists()).toBe(false)
	})

	it("060e: the probe marks and clears the PIN register", async () => {
		const KEY = "korvex_pin_register"
		localStorage.clear()
		try {
			const steps = [
				[{ kind: "ok", device: "Front", cashiers: [] }, "1"],
				[{ kind: "offline" }, "1"],
				[{ kind: "disabled" }, null],
				[{ kind: "offline" }, null],
			]
			for (const [outcome, expected] of steps) {
				mocks.postPin.mockResolvedValue(outcome)
				const wrapper = mountLogin()
				await flushPromises()
				expect(localStorage.getItem(KEY)).toBe(expected)
				wrapper.unmount()
			}
		} finally {
			localStorage.clear()
		}
	})

	it("060f: a new session starts the idle clock", async () => {
		const KEY = "korvex_pin_last_activity"
		localStorage.clear()
		try {
			vi.useFakeTimers({ toFake: ["Date"] })
			vi.setSystemTime(1800000000000)
			localStorage.setItem(KEY, "1700000000000")
			mountLogin()
			await flushPromises()
			expect(localStorage.getItem(KEY)).toBe("1700000000000")

			session.isLoggedIn = true
			await flushPromises()
			expect(localStorage.getItem(KEY)).toBe("1800000000000")
		} finally {
			localStorage.clear()
			vi.useRealTimers()
		}
	})

	it("060e: no network at mount keeps the idle mark", async () => {
		const KEY = "korvex_pin_last_activity"
		localStorage.clear()
		try {
			localStorage.setItem(KEY, "1700000000000")
			mocks.postPin.mockResolvedValue({ kind: "offline" })
			mountLogin()
			await flushPromises()
			expect(session.isLoggedIn).toBe(false)
			expect(mocks.postPin).toHaveBeenCalledTimes(1)
			expect(localStorage.getItem(KEY)).toBe("1700000000000")
		} finally {
			localStorage.clear()
		}
	})

	it("060f: the login time survives the shift dialog", async () => {
		const KEY = "korvex_pin_last_activity"
		localStorage.clear()
		try {
			vi.useFakeTimers({ toFake: ["Date"] })
			vi.setSystemTime(1800000000000)
			const wrapper = mountLogin()
			await flushPromises()
			session.isLoggedIn = true
			await flushPromises()
			const dialog = wrapper.getComponent(ShiftOpeningDialog)

			vi.setSystemTime(1800000000000 + 11 * 60000)
			dialog.vm.$emit("shift-opened")
			await nextTick()
			expect(mocks.push).toHaveBeenCalledWith({ name: "POSSale" })
			expect(localStorage.getItem(KEY)).toBe("1800000000000")
		} finally {
			localStorage.clear()
			vi.useRealTimers()
		}
	})

	it("060f: the probe notice uses the card styles", async () => {
		mocks.postPin.mockResolvedValue({ kind: "offline" })
		const wrapper = mountLogin()
		await flushPromises()

		const status = wrapper.get('[role="status"]')
		expect(status.element.parentElement.classList.contains("korvex-login__notice")).toBe(true)
		const retry = wrapper.findAll("button").find((button) => button.text() === "Try PIN again")
		expect(retry.classes()).toContain("korvex-login__retry")
	})
})
