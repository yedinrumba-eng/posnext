"""Spec 089 - a register return keeps the refund that was asked for, tested without a bench.

frappe is stubbed (tests.frappe_stub); the real update_invoice runs over a fake invoice that copies
two ERPNext rules: set_missing_values() rebuilds the POS Profile rows with amount 0, and on a return
calculate_taxes_and_totals() replaces the rows with the pending amount when it is above 0.
"""

import importlib
import unittest
from unittest import mock

from pos_next.tests import frappe_stub

invoices = None
pos_payments = None

TOTAL = 10.60


def setUpModule():
	global invoices, pos_payments
	frappe_stub.install()
	invoices = importlib.import_module("pos_next.api.invoices")
	pos_payments = importlib.import_module("pos_next.api.pos_payments")


def tearDownModule():
	frappe_stub.uninstall()


def _flt(value, precision=None):
	number = float(value or 0)
	return round(number, precision) if precision is not None else number


class Row(dict):
	"""Child-row stand-in: attribute access like a Frappe row, .get like a dict."""

	def __getattr__(self, name):
		return self.get(name)

	def __setattr__(self, name, value):
		self[name] = value

	def as_dict(self):
		return dict(self)


def _profile_rows():
	return [
		Row(mode_of_payment="Cash", account="Cash - C1", type="Cash", default=1, amount=0),
		Row(mode_of_payment="Credit Card", account="Card - C1", type="Bank", default=0, amount=0),
	]


def _amounts(rows):
	return [(row.mode_of_payment, row.amount) for row in rows]


class FakeInvoice:
	def __init__(self, data):
		self.__dict__.update(data)
		self.items = [Row(item) for item in data.get("items", [])]
		self.payments = [Row(payment) for payment in data.get("payments", [])]
		self.flags = Row()
		self.saved = None
		self.calculated_with = None

	def __getattr__(self, name):
		return None

	def get(self, name, default=None):
		value = getattr(self, name)
		return default if value is None else value

	def set(self, name, value):
		setattr(self, name, list(value))

	def append(self, table, values):
		row = Row(values)
		getattr(self, table).append(row)
		return row

	def set_missing_values(self):
		self.payments = _profile_rows()

	def calculate_taxes_and_totals(self):
		self.grand_total = self.base_grand_total = -TOTAL if self.is_return else TOTAL
		self.calculated_with = _amounts(self.payments)
		if not self.is_return:
			return
		pending = round(self.grand_total - sum(row.amount for row in self.payments), 2)
		if pending > 0:
			default = next(row for row in _profile_rows() if row.default)
			default.amount = pending
			self.payments = [default]

	def save(self):
		self.saved = _amounts(self.payments)

	def as_dict(self):
		return {}


class TestReturnPayments(unittest.TestCase):
	def setUp(self):
		fake = mock.MagicMock()
		fake.get_doc.side_effect = self._build
		fake.get_cached_doc.return_value = Row(company="C1", currency="USD")
		fake.db.get_value.return_value = None
		patches = [
			mock.patch.object(invoices, "frappe", fake),
			mock.patch.object(invoices, "_", new=lambda text: text),
			mock.patch.object(invoices, "cint", new=lambda value: int(value or 0)),
			mock.patch.object(invoices, "flt", new=_flt),
			mock.patch.object(invoices, "check_pos_doctype"),
			mock.patch.object(invoices, "validate_return_items", return_value={"valid": True}),
			mock.patch.object(invoices, "get_payment_account", return_value={"account": "Cash - C1"}),
			mock.patch.object(pos_payments, "_", new=lambda text: text),
			mock.patch.object(pos_payments, "flt", new=_flt),
			mock.patch.object(pos_payments, "cstr", new=lambda value: "" if value is None else str(value)),
		]
		for patch in patches:
			patch.start()
			self.addCleanup(patch.stop)

	def _build(self, data):
		self.doc = FakeInvoice(data)
		return self.doc

	def _send(self, payments, is_return=1):
		# shape of what the register sends (ReturnInvoiceDialog.vue)
		data = {
			"pos_profile": "P1",
			"is_return": is_return,
			"items": [{"item_code": "A", "qty": -1 if is_return else 1, "rate": TOTAL, "uom": "Nos"}],
			"payments": [{"mode_of_payment": mode, "amount": amount} for mode, amount in payments],
		}
		if is_return:
			data["return_against"] = "SINV-1"
		invoices.update_invoice(data)
		return self.doc

	def test_p1_the_requested_refund_is_saved(self):
		doc = self._send([("Cash", -10.60)])
		self.assertEqual([("Cash", -10.60)], doc.saved)

	def test_p2_two_rows_of_one_mode_are_kept_in_order(self):
		doc = self._send([("Cash", -5.00), ("Cash", -5.60)])
		self.assertEqual([("Cash", -5.00), ("Cash", -5.60)], doc.saved)

	def test_p3_a_refund_above_the_total_reaches_save_as_asked(self):
		doc = self._send([("Cash", -20.00)])
		self.assertEqual([("Cash", -20.00)], doc.saved)

	def test_p4_without_payment_rows_no_refund_is_made_up(self):
		doc = self._send([])
		self.assertEqual([("Cash", 0), ("Credit Card", 0)], doc.saved)

	def test_p5_a_sale_keeps_its_tender_before_the_calculation(self):
		doc = self._send([("Cash", 20.00)], is_return=0)
		self.assertEqual([("Cash", 20.00)], doc.calculated_with)
		self.assertEqual([("Cash", 20.00)], doc.saved)


if __name__ == "__main__":
	unittest.main()
