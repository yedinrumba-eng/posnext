// ISD code for a new customer: the POS Profile's country, else the Company's, else "".
function lookup(country, isdByCountry) {
	if (!country || !isdByCountry) return ""
	return isdByCountry[country] || ""
}

export function resolveDefaultIsd(profileCountry, companyCountry, isdByCountry) {
	return lookup(profileCountry, isdByCountry) || lookup(companyCountry, isdByCountry)
}

// Loads everything the new-customer dialog needs and resolves the ISD code. Never rejects:
// a loader that fails (a cashier gets 403 on Territory) is reported to onError and skipped.
export async function loadDefaultIsd({
	loadCountries,
	loadOptions = [],
	loadProfileCountry,
	getCompanyCountry,
	getIsdMap,
	onError,
}) {
	const run = (label, fn) =>
		Promise.resolve()
			.then(fn)
			.catch((err) => {
				onError(label, err)
				return undefined
			})

	const countriesReady = run("countries", loadCountries)
	await Promise.all(loadOptions.map(([label, fn]) => run(label, fn)))
	const profileCountry = loadProfileCountry ? await run("POS Profile", loadProfileCountry) : undefined
	await countriesReady
	return resolveDefaultIsd(profileCountry, getCompanyCountry(), getIsdMap())
}
