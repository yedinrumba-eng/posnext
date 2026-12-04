"""Spec 071 - get_warehouses gives a user without Warehouse read only the assigned profile's one.

frappe is stubbed (tests.frappe_stub); each test replaces the module's frappe with a MagicMock.
"""

import importlib
import unittest
from unittest import mock

from pos_next.tests import frappe_stub

module = None
WH = "Stores - C1"


def setUpModule():
	global module
	frappe_stub.install()
	module = importlib.import_module("pos_next.api.pos_profile")


def tearDownModule():
	frappe_stub.uninstall()


class CashierWarehousesCase(unittest.TestCase):
	def setUp(self):
		self.frappe = mock.MagicMock()
		self.frappe.session.user = "cashier@example.com"
		self.frappe.has_permission.return_value = False
		self.frappe.db.exists.return_value = True
		patch = mock.patch.object(module, "frappe", self.frappe)
		patch.start()
		self.addCleanup(patch.stop)

	def _values(self, mapping):
		self.frappe.db.get_value.side_effect = lambda *args, **kwargs: mapping.get(args)

	def _assigned(self):
		return {("POS Profile", "P1", "warehouse"): WH, ("Warehouse", WH, "warehouse_name"): "Stores"}

	def test_cashier_gets_only_assigned_profile_warehouse(self):
		self._values(self._assigned())
		self.assertEqual(module.get_warehouses("P1"), [{"name": WH, "warehouse_name": "Stores"}])
		self.frappe.has_permission.assert_called_once_with("Warehouse", "read")
		self.frappe.db.exists.assert_called_once_with(
			"POS Profile User",
			{"parent": "P1", "parenttype": "POS Profile", "user": "cashier@example.com"},
		)
		self.assertEqual(
			self.frappe.db.get_value.call_args_list,
			[mock.call("POS Profile", "P1", "warehouse"), mock.call("Warehouse", WH, "warehouse_name")],
		)
		self.frappe.get_list.assert_not_called()
		self.frappe.log_error.assert_not_called()

	def test_cashier_name_falls_back_to_warehouse(self):
		self._values({("POS Profile", "P1", "warehouse"): WH})
		self.assertEqual(module.get_warehouses("P1"), [{"name": WH, "warehouse_name": WH}])
		self.frappe.log_error.assert_not_called()

	def test_cashier_unassigned_profile_leaks_nothing(self):
		self.frappe.db.exists.return_value = None
		self._values(self._assigned())
		self.assertEqual(module.get_warehouses("P1"), [])
		self.frappe.db.get_value.assert_not_called()
		self.frappe.get_list.assert_not_called()
		self.frappe.log_error.assert_not_called()

	def test_cashier_profile_without_warehouse(self):
		self._values({})
		self.assertEqual(module.get_warehouses("P1"), [])
		self.frappe.db.get_value.assert_called_once_with("POS Profile", "P1", "warehouse")
		self.frappe.get_list.assert_not_called()
		self.frappe.log_error.assert_not_called()

	def test_reader_gets_company_list_as_today(self):
		self.frappe.has_permission.return_value = True
		self._values({("POS Profile", "P1", "company"): "C1"})
		rows = [{"name": WH, "warehouse_name": "Stores"}, {"name": "Back - C1", "warehouse_name": "Back"}]
		self.frappe.get_list.return_value = rows
		self.assertIs(module.get_warehouses("P1"), rows)
		self.frappe.get_list.assert_called_once_with(
			"Warehouse",
			filters={"company": "C1", "disabled": 0, "is_group": 0},
			fields=["name", "warehouse_name"],
			order_by="warehouse_name",
			limit_page_length=0,
		)
		self.frappe.db.exists.assert_not_called()
		self.frappe.log_error.assert_not_called()

	def test_empty_profile_does_nothing(self):
		for empty in (None, ""):
			with self.subTest(empty=empty):
				self.assertEqual(module.get_warehouses(empty), [])
				self.frappe.has_permission.assert_not_called()
				self.frappe.db.exists.assert_not_called()
				self.frappe.db.get_value.assert_not_called()

	def test_unexpected_error_still_logged(self):
		self.frappe.db.exists.side_effect = RuntimeError("db down")
		self.assertEqual(module.get_warehouses("P1"), [])
		self.frappe.log_error.assert_called_once_with(
			self.frappe.get_traceback.return_value, "Get Warehouses Error"
		)

	def test_non_string_profile_does_nothing(self):
		for bad in (["!=", "X"], {"name": ["!=", "X"]}):
			with self.subTest(bad=bad):
				self.assertEqual(module.get_warehouses(bad), [])
				self.frappe.has_permission.assert_not_called()
				self.frappe.db.exists.assert_not_called()
				self.frappe.db.get_value.assert_not_called()
				self.frappe.log_error.assert_not_called()
