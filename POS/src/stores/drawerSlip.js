import { callGet } from "@/utils/apiWrapper"
import { defineStore } from "pinia"
import { ref } from "vue"

const METHOD = "korvexcio.retail.drawer_slip.get_drawer_slip_setup"

const off = () => ({ enabled: false, mark: false })

// Drawer slip of the site (spec 098). Off unless the server says otherwise; nothing is kept offline.
export const useDrawerSlipStore = defineStore("drawerSlip", () => {
	const setup = ref(off())
	let profile = ""
	let loads = 0
	// The server said yes or no; while false, retry asks again
	let answered = false

	async function load(posProfile) {
		loads += 1
		const mine = loads
		profile = posProfile || ""
		setup.value = off()
		answered = false
		if (!profile) return
		try {
			const result = await callGet(METHOD, { pos_profile: profile })
			if (mine !== loads) return
			answered = true
			if (result?.enabled !== true) return
			setup.value = { enabled: true, mark: result.mark === true }
		} catch (error) {
			// A 4xx is an answer; no network, a timeout, 429 or a server that is down are not
			const status = error?.response?.status
			if (mine === loads) answered = status >= 400 && status < 500 && status !== 408 && status !== 429
		}
	}

	async function retry() {
		if (profile && !answered) await load(profile)
	}

	return { setup, load, retry }
})
