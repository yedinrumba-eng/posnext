// ISD code for a new customer: the POS Profile's country, else the Company's, else "".
function lookup(country, isdByCountry) {
	if (!country || !isdByCountry) return ""
	return isdByCountry[country] || ""
}

// Country name for a new customer: the profile's if it has an ISD code, else the Company's, else "".
export function resolveDefaultCountry(profileCountry, companyCountry, isdByCountry) {
	if (lookup(profileCountry, isdByCountry)) return profileCountry
	if (lookup(companyCountry, isdByCountry)) return companyCountry
	return ""
}

export function resolveDefaultIsd(profileCountry, companyCountry, isdByCountry) {
	return lookup(resolveDefaultCountry(profileCountry, companyCountry, isdByCountry), isdByCountry)
}

// The country shown for an ISD code. Several countries share one code (+1: Canada, United States),
// so prefer the named ones in order, else the first with the code, else null.
export function pickCountry(isd, countries, preferredNames) {
	if (!isd || !Array.isArray(countries)) return null
	for (const name of preferredNames || []) {
		if (!name) continue
		const match = countries.find((c) => c.name === name && c.isd === isd)
		if (match) return match
	}
	return countries.find((c) => c.isd === isd) || null
}

// Loads everything the new-customer dialog needs and resolves the default country and its ISD
// code. Never rejects: a loader that fails (a cashier gets 403 on Territory) is reported to
// onError and skipped.
export async function loadDefaultCountry({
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
	const isdByCountry = getIsdMap()
	const country = resolveDefaultCountry(profileCountry, getCompanyCountry(), isdByCountry)
	return { country, isd: lookup(country, isdByCountry) }
}

export async function loadDefaultIsd(opts) {
	return (await loadDefaultCountry(opts)).isd
}
