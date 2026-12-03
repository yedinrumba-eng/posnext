import { effectScope, nextTick, ref } from "vue"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { useWidthObserver } from "./useWidthObserver"

const instances = []

class FakeResizeObserver {
	constructor(cb) {
		this.cb = cb
		this.observe = vi.fn()
		this.unobserve = vi.fn()
		this.disconnect = vi.fn()
		instances.push(this)
	}
}

function setup(options) {
	const target = ref(null)
	const onWidth = vi.fn()
	const scope = effectScope()
	scope.run(() => useWidthObserver(target, onWidth, options))
	return { target, onWidth, scope }
}

describe("useWidthObserver (spec 072)", () => {
	beforeEach(() => {
		instances.length = 0
		vi.stubGlobal("ResizeObserver", FakeResizeObserver)
	})

	afterEach(() => {
		vi.unstubAllGlobals()
	})

	it("072: reports the width when the element appears", async () => {
		const { target, onWidth } = setup()
		const el = { offsetWidth: 960 }
		target.value = el
		await nextTick()
		expect(onWidth).toHaveBeenCalledTimes(1)
		expect(onWidth).toHaveBeenCalledWith(960)
		expect(instances).toHaveLength(1)
		expect(instances[0].observe).toHaveBeenCalledWith(el)
	})

	it("072: reports the new width on a resize", async () => {
		const { target, onWidth } = setup()
		const el = { offsetWidth: 960 }
		target.value = el
		await nextTick()
		el.offsetWidth = 1200
		instances[0].cb([])
		expect(onWidth).toHaveBeenLastCalledWith(1200)
		expect(onWidth).toHaveBeenCalledTimes(2)
	})

	it("072: stays quiet while a drag is in progress", async () => {
		const { target, onWidth } = setup({ isPaused: () => true })
		target.value = { offsetWidth: 960 }
		await nextTick()
		expect(onWidth).toHaveBeenCalledTimes(0)
		instances[0].cb([])
		expect(onWidth).toHaveBeenCalledTimes(0)
	})

	it("072: follows the element when it is replaced", async () => {
		const { target, onWidth } = setup()
		const el1 = { offsetWidth: 960 }
		const el2 = { offsetWidth: 700 }
		target.value = el1
		await nextTick()
		target.value = el2
		await nextTick()
		expect(instances[0].unobserve).toHaveBeenCalledWith(el1)
		expect(instances[0].observe).toHaveBeenCalledWith(el2)
		instances[0].cb([])
		expect(onWidth).toHaveBeenLastCalledWith(700)
		const calls = onWidth.mock.calls.length
		target.value = null
		await nextTick()
		expect(instances[0].unobserve).toHaveBeenCalledWith(el2)
		expect(onWidth).toHaveBeenCalledTimes(calls)
	})

	it("072: disconnects when the scope stops", async () => {
		const { target, onWidth, scope } = setup()
		target.value = { offsetWidth: 960 }
		await nextTick()
		const calls = onWidth.mock.calls.length
		scope.stop()
		expect(instances[0].disconnect).toHaveBeenCalledTimes(1)
		target.value = { offsetWidth: 800 }
		await nextTick()
		expect(onWidth).toHaveBeenCalledTimes(calls)
	})

	it("072: works without ResizeObserver", async () => {
		vi.stubGlobal("ResizeObserver", undefined)
		const { target, onWidth } = setup()
		target.value = { offsetWidth: 960 }
		await nextTick()
		expect(onWidth).toHaveBeenCalledTimes(1)
		expect(onWidth).toHaveBeenCalledWith(960)
	})

	it("072: ignores a zero width", async () => {
		const { target, onWidth } = setup()
		target.value = { offsetWidth: 0 }
		await nextTick()
		expect(onWidth).toHaveBeenCalledTimes(0)
	})
})
