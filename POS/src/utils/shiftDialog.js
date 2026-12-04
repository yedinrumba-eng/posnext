// "Close & Open New" is only offered when opening a shift, not when just viewing the open one.
export function showCloseAndOpenNew({ step, viewOnly }) {
	return step === 3 && viewOnly !== true
}
