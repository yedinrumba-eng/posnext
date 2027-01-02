// What must be forgotten when the session of a cashier ends: sign out and cashier switch reload
// nothing (spec 099c3). The stores register themselves. No imports on purpose.
const cleaners = new Map()

export function onSessionEnd(name, clean) {
	cleaners.set(name, clean)
}

export function endSession() {
	for (const clean of cleaners.values()) {
		try {
			clean()
		} catch {
			// the others and the way to Login must go on; nothing is logged, it may carry data
		}
	}
}
