// ISD code for a new customer: the POS Profile's country, else the Company's, else "".
function lookup(country, isdByCountry) {
	if (!country || !isdByCountry) return ""
	return isdByCountry[country] || ""
}

export function resolveDefaultIsd(profileCountry, companyCountry, isdByCountry) {
	return lookup(profileCountry, isdByCountry) || lookup(companyCountry, isdByCountry)
}
