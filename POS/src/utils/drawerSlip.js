import { logger } from "@/utils/logger"
import { printViaIframe } from "@/utils/printFrame"

const log = logger.create("DrawerSlip")

// The type comes from the Mode of Payment: its name changes per store and language (spec 098)
export function paidInCash(payments) {
	return (
		Array.isArray(payments) &&
		payments.some((payment) => payment?.type === "Cash" && payment.amount > 0)
	)
}

// No page size, like the receipt. The fixed space makes sure the printer gets a job.
export function drawerSlipHtml(mark) {
	// a border, because backgrounds are not printed
	const line = mark === true ? '<div style="width: 10mm; border-top: 1mm solid #000;"></div>' : ""
	return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<title></title>
<style>
@page { margin: 0; }
html, body { margin: 0; }
.print-format { height: 5mm; }
</style>
</head>
<body><div class="print-format">&nbsp;${line}</div></body>
</html>`
}

export async function printDrawerSlip(invoiceName, mark) {
	const url = URL.createObjectURL(new Blob([drawerSlipHtml(mark)], { type: "text/html" }))
	try {
		return await printViaIframe(url, `drawer:${invoiceName}`)
	} finally {
		URL.revokeObjectURL(url)
	}
}

// A sale finished without receipt. The sale is already saved: a failed slip is only a warning.
export async function finishWithoutReceipt({ invoiceName, payments, slip, print, success, warn }) {
	if (slip.enabled && paidInCash(payments)) {
		try {
			await print(invoiceName, slip.mark)
		} catch (error) {
			log.error("Drawer slip failed:", error)
			warn(
				__(
					"Sale {0} is saved. Do not charge it again. The drawer did not open: print its receipt to open it.",
					[invoiceName],
				),
			)
			return
		}
	}
	success(__("Invoice {0} created successfully", [invoiceName]))
}
