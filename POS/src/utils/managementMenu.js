// Only a POS Settings writer (a dev) may open the register settings (spec 073a), and only who may read
// Warehouse opens Stock Lookup (spec 073h).
export function canOpenManagementItem(menuItem, canEditSettings, canLookupStock) {
	if (menuItem === "settings") return canEditSettings === true
	if (menuItem === "products") return canLookupStock === true
	return true
}
