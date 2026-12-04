// @vitest-environment jsdom
import { enableAutoUnmount, mount } from "@vue/test-utils"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("frappe-ui", () => ({
	FeatherIcon: {
		props: ["name"],
		template: '<span aria-hidden="true" />',
	},
}))

import ManagementSlider from "./ManagementSlider.vue"

enableAutoUnmount(afterEach)

function mountSlider(props = {}) {
	return mount(ManagementSlider, {
		props,
		global: { config: { globalProperties: { __: (text) => text } } },
	})
}

const titles = (wrapper) => wrapper.findAll("button").map((button) => button.attributes("title"))

describe("ManagementSlider", () => {
	it("no Dashboard or Reports button", () => {
		const wrapper = mountSlider({ canEditSettings: true })
		expect(titles(wrapper)).toEqual(["Promotions", "Products", "Invoice Management", "Settings"])
		expect(wrapper.html()).not.toContain("Dashboard")
		expect(wrapper.html()).not.toContain("Reports")
	})

	it("gear hidden by default", () => {
		const wrapper = mountSlider()
		expect(wrapper.findAll("button")).toHaveLength(3)
		expect(titles(wrapper)).not.toContain("Settings")
	})

	it("gear emits settings", async () => {
		const wrapper = mountSlider({ canEditSettings: true })
		await wrapper.find('button[title="Settings"]').trigger("click")
		expect(wrapper.emitted("menu-clicked")).toEqual([["settings"]])
	})
})
