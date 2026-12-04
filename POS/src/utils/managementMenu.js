// Only a POS Settings writer (a dev) may open the register settings (spec 073a).
export function canOpenManagementItem(menuItem, canEditSettings) {
	return !(menuItem === "settings" && canEditSettings !== true)
}
