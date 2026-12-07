"""Spec 073d - a scanned item carries snap_eligible like the grid does, only where the field exists.

frappe is stubbed (tests.frappe_stub); each test replaces the module's frappe with a MagicMock.
"""

import importlib
import unittest
from types import SimpleNamespace
from unittest import mock

from pos_next.tests import frappe_stub

module = None
CODE = "ITEM-1"


def setUpModule():
	global module
	frappe_stub.install()
	module = importlib.import_module("pos_next.api.items")


def tearDownModule():
	frappe_stub.uninstall()


class ScanItemDetailCase(unittest.TestCase):
	def setUp(self):
		self.frappe = mock.MagicMock()
		self.frappe.get_meta.return_value.has_field.return_value = True
		self.frappe.get_cached_doc.side_effect = lambda doctype, name: (
			SimpleNamespace(
				warehouse="Stores - C1",
				selling_price_list="Standard Selling",
				company="C1",
			)
			if doctype == "POS Profile"
			else SimpleNamespace(is_sales_item=1, has_batch_no=0, has_serial_no=0, is_stock_item=0)
		)
		self.frappe.get_all.return_value = []
		self.frappe.get_cached_value.return_value = 0
		self.snap_value = 1
		self.frappe.db.get_value.side_effect = self._get_value
		self.erpnext = mock.MagicMock(
			return_value={"rate": 0.0, "price_list_rate": 1.99, "uom": "Nos", "stock_uom": "Nos"}
		)
		for target, replacement in (
			("frappe", self.frappe),
			("cint", lambda value: int(value or 0)),
			("nowdate", lambda: "2026-12-07"),
			("erpnext_get_item_details", self.erpnext),
		):
			patch = mock.patch.object(module, target, replacement)
			patch.start()
			self.addCleanup(patch.stop)

	def _get_value(self, doctype, name=None, fieldname=None, *args, **kwargs):
		if doctype == "Item Barcode":
			return None
		if doctype == "Item" and isinstance(name, dict):
			return CODE
		if doctype == "Item" and fieldname == "snap_eligible":
			return self.snap_value
		if doctype == "Item" and fieldname == "stock_uom":
			return "Nos"
		if doctype == "Item":
			return (None, None)
		if doctype == "Company":
			return "USD"
		return None

	def _snap_reads(self):
		return [
			call
			for call in self.frappe.db.get_value.call_args_list
			if call.args[:3] == ("Item", CODE, "snap_eligible")
		]

	def test_scan_with_field_set_gives_one(self):
		self.snap_value = 1
		res = module.search_by_barcode(CODE, "P1")
		self.assertEqual(res.get("snap_eligible"), 1)

	def test_scan_with_field_zero_or_none_gives_zero(self):
		self.snap_value = 0
		self.assertEqual(module.search_by_barcode(CODE, "P1").get("snap_eligible"), 0)
		self.snap_value = None
		self.assertEqual(module.search_by_barcode(CODE, "P1").get("snap_eligible"), 0)

	def test_scan_without_field_has_no_key_and_no_query(self):
		self.frappe.get_meta.return_value.has_field.return_value = False
		res = module.search_by_barcode(CODE, "P1")
		self.assertNotIn("snap_eligible", res)
		self.assertEqual(self._snap_reads(), [])
		self.assertEqual(res["item_uoms"], [{"uom": "Nos", "conversion_factor": 1.0}])

	def test_get_item_details_with_field_set_gives_one(self):
		self.snap_value = 1
		res = module.get_item_details(CODE, "P1")
		self.assertEqual(res.get("snap_eligible"), 1)
