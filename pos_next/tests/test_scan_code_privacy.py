"""Spec 073i - a scanned code that is not a product never stays in clear in a log or an error.

frappe is stubbed (tests.frappe_stub); each test replaces the module's frappe with a MagicMock whose
form_dict is a real dict and whose log_error keeps its arguments plus a text copy of form_dict.
"""

import importlib
import traceback
import unittest
from types import SimpleNamespace
from unittest import mock

from pos_next.tests import frappe_stub

module = None
CODE = "ITEM-1"
PHONE = "5550100123"
PREFIX = "Error searching by barcode: "


class Thrown(Exception):
	"""Stands for frappe.throw: the message is also kept in the response message list."""


def setUpModule():
	global module
	frappe_stub.install()
	module = importlib.import_module("pos_next.api.items")


def tearDownModule():
	frappe_stub.uninstall()


class ScanCodePrivacyCase(unittest.TestCase):
	def setUp(self):
		self.messages = []
		self.logs = []
		self.get_value_effect = self._get_value
		self.sales_item = 1
		self.warehouse = "Stores - C1"
		self.frappe = mock.MagicMock()
		self.frappe.form_dict = {}
		self.frappe.get_meta.return_value.has_field.return_value = True
		self.frappe.get_cached_doc.side_effect = self._get_cached_doc
		self.frappe.get_all.return_value = []
		self.frappe.get_cached_value.return_value = 0
		self.frappe.db.get_value.side_effect = lambda *a, **k: self.get_value_effect(*a, **k)
		self.frappe.throw.side_effect = self._throw
		self.frappe.clear_messages.side_effect = self.messages.clear
		self.frappe.log_error.side_effect = self._log_error
		self.frappe.get_traceback = traceback.format_exc
		self.frappe._dict = dict
		self.erpnext = mock.MagicMock(
			return_value={"rate": 0.0, "price_list_rate": 1.99, "uom": "Nos", "stock_uom": "Nos"}
		)
		for target, replacement in (
			("frappe", self.frappe),
			("_", lambda text: text),
			("cint", lambda value: int(value or 0)),
			("nowdate", lambda: "2026-12-07"),
			("erpnext_get_item_details", self.erpnext),
		):
			patch = mock.patch.object(module, target, replacement)
			patch.start()
			self.addCleanup(patch.stop)

	def _throw(self, message):
		self.messages.append(message)
		raise Thrown(message)

	def _log_error(self, message=None, title=None):
		self.logs.append((message, title, repr(dict(self.frappe.form_dict))))

	def _get_cached_doc(self, doctype, name):
		if doctype == "POS Profile":
			return SimpleNamespace(
				warehouse=self.warehouse, selling_price_list="Standard Selling", company="C1"
			)
		return SimpleNamespace(
			is_sales_item=self.sales_item, has_batch_no=0, has_serial_no=0, is_stock_item=0
		)

	def _get_value(self, doctype, name=None, fieldname=None, *args, **kwargs):
		if doctype == "Item Barcode":
			return None
		if doctype == "Item" and isinstance(name, dict):
			return None
		if doctype == "Item" and fieldname == "snap_eligible":
			return 1
		if doctype == "Item" and fieldname == "stock_uom":
			return "Nos"
		if doctype == "Item":
			return (None, None)
		if doctype == "Company":
			return "USD"
		return None

	def _request(self, code, pos_profile="P1"):
		self.frappe.form_dict = {
			"cmd": "pos_next.api.items.search_by_barcode",
			"barcode": code,
			"pos_profile": pos_profile,
		}

	def _fail_with(self, effect):
		def get_value(doctype, *args, **kwargs):
			if doctype == "Item Barcode":
				raise effect
			return self._get_value(doctype, *args, **kwargs)

		self.get_value_effect = get_value

	def _raised(self, code, pos_profile="P1"):
		with self.assertRaises(Exception) as caught:
			module.search_by_barcode(code, pos_profile)
		return caught.exception

	def _assert_clean(self, error=None):
		self.assertNotIn(PHONE, repr(self.logs), "log_error kept the code")
		self.assertNotIn(PHONE, repr(self.messages), "message list kept the code")
		self.assertNotIn(PHONE, repr(self.frappe.form_dict), "form_dict kept the code")
		if error is None:
			return
		self.assertNotIn(PHONE, "".join(traceback.format_exception(error)))
		link = error
		while link is not None:
			self.assertNotIn(PHONE, str(link))
			self.assertNotIn(PHONE, str(link.__cause__))
			link = link.__cause__ or link.__context__

	def _found_barcode(self, uom=None):
		def get_value(doctype, *args, **kwargs):
			if doctype == "Item Barcode":
				return SimpleNamespace(parent=CODE, uom=uom)
			return self._get_value(doctype, *args, **kwargs)

		self.get_value_effect = get_value

	def test_n1_unknown_code_is_not_found_without_log_or_number(self):
		self._request(PHONE)
		error = self._raised(PHONE)
		self.assertEqual(str(error), "Not Found")
		self.assertEqual(self.logs, [])
		self.assertEqual(self.messages, ["Not Found"])
		self._assert_clean(error)

	def test_n2_failing_search_logs_once_with_masked_number(self):
		for code in (PHONE, int(PHONE)):
			self.logs.clear()
			self.messages.clear()
			self._request(code)
			cause = ValueError(PHONE)
			failure = RuntimeError("lock wait on " + PHONE)
			failure.__cause__ = cause
			self._fail_with(failure)
			error = self._raised(code)
			self.assertEqual(str(error), PREFIX + "lock wait on ***", repr(code))
			self.assertEqual(len(self.logs), 1, repr(code))
			for text in ("RuntimeError", "ValueError", "Search by Barcode Error"):
				self.assertIn(text, repr(self.logs[0]), repr(code))
			self.assertEqual(len(self.messages), 1, repr(code))
			self._assert_clean(error)

	def test_n3_item_not_for_sale_is_masked(self):
		self.sales_item = 0

		def get_value(doctype, name=None, *args, **kwargs):
			if doctype == "Item" and isinstance(name, dict):
				return PHONE
			return self._get_value(doctype, name, *args, **kwargs)

		self.get_value_effect = get_value
		self._request(PHONE)
		error = self._raised(PHONE)
		self.assertEqual(str(error), PREFIX + "Item *** is not allowed for sales")
		self.assertEqual(len(self.logs), 1)
		self._assert_clean(error)

	def test_n4_good_code_keeps_erpnext_logs_free_of_the_number(self):
		self._found_barcode()
		self._request(PHONE)

		def erpnext_logs(*args, **kwargs):
			self.frappe.log_error("inner", "ERPNext")
			return {"rate": 0.0, "price_list_rate": 1.99, "uom": "Nos", "stock_uom": "Nos"}

		self.erpnext.side_effect = erpnext_logs
		res = module.search_by_barcode(PHONE, "P1")
		self.assertEqual(res["price_list_rate"], 1.99)
		self.assertEqual(len(self.logs), 1)
		self._assert_clean()
		self.assertEqual(self.frappe.form_dict["pos_profile"], "P1")
		self.assertEqual(self.frappe.form_dict["cmd"], "pos_next.api.items.search_by_barcode")

	def test_n5_log_error_failure_surfaces_without_the_number(self):
		self._fail_with(RuntimeError(PHONE))
		self._request(PHONE)
		self.frappe.log_error.side_effect = OSError("db down")
		error = self._raised(PHONE)
		self.assertIsInstance(error, OSError)
		self.assertEqual(str(error), "db down")
		self._assert_clean(error)

	def test_n6_good_code_returns_the_same_with_its_uom(self):
		self._found_barcode(uom="Box")
		self._request(PHONE)
		res = module.search_by_barcode(PHONE, "P1")
		self.frappe.db.get_value.assert_any_call(
			"Item Barcode", {"barcode": PHONE}, ["parent", "uom"], as_dict=True
		)
		args = self.erpnext.call_args.args[0]
		self.assertEqual(args["item_code"], CODE)
		self.assertEqual(args["uom"], "Box")
		self.assertEqual(res["rate"], 0.0)
		self.assertEqual(res["price_list_rate"], 1.99)
		self.assertEqual(res["item_uoms"], [{"uom": "Nos", "conversion_factor": 1.0}])
		self.assertEqual(res["snap_eligible"], 1)
		self.assertEqual(self.logs, [])

	def test_n7_configuration_errors_keep_their_message_and_are_logged(self):
		cases = (
			("warehouse", "P1", "Warehouse not set in POS Profile P1"),
			("profile", "", "POS Profile is required"),
			("sales", "P1", "Item ITEM-1 is not allowed for sales"),
		)
		for kind, pos_profile, expected in cases:
			self.logs.clear()
			self.messages.clear()
			self.warehouse = None if kind == "warehouse" else "Stores - C1"
			self.sales_item = 0 if kind == "sales" else 1
			self._found_barcode()
			self._request(PHONE, pos_profile)
			error = self._raised(PHONE, pos_profile)
			self.assertEqual(str(error), PREFIX + expected, kind)
			self.assertEqual(len(self.logs), 1, kind)

	def test_n8_empty_or_missing_code_leaves_message_and_form_dict_alone(self):
		for code in ("", None):
			self.logs.clear()
			self.messages.clear()
			self._fail_with(RuntimeError("lock wait"))
			self.frappe.form_dict = {"cmd": "x", "pos_profile": "P1"}
			before = dict(self.frappe.form_dict)
			error = self._raised(code)
			self.assertEqual(str(error), PREFIX + "lock wait", repr(code))
			self.assertEqual(self.frappe.form_dict, before, repr(code))


if __name__ == "__main__":
	unittest.main()
