"""Spec 073a - only a POS Settings writer changes register settings or the profile warehouse.

frappe is stubbed (tests.frappe_stub); each test replaces the modules' frappe with a MagicMock.
"""

import importlib
import unittest
from unittest import mock

from pos_next.tests import frappe_stub

settings_mod = None
profile_mod = None


class Denied(Exception):
	pass


def _throw(message, exc=Exception):
	raise exc(message)


def setUpModule():
	global settings_mod, profile_mod
	frappe_stub.install()
	settings_mod = importlib.import_module("pos_next.pos_next.doctype.pos_settings.pos_settings")
	profile_mod = importlib.import_module("pos_next.api.pos_profile")


def tearDownModule():
	frappe_stub.uninstall()


class SettingsWriteGateCase(unittest.TestCase):
	def setUp(self):
		self.frappe = mock.MagicMock()
		self.frappe.PermissionError = Denied
		self.frappe.throw.side_effect = _throw
		self.frappe.session.user = "u@example.com"
		self.frappe.db.exists.return_value = "PS1"
		self.perms = {}
		self.frappe.has_permission.side_effect = lambda doctype, ptype="read", *a, **k: self.perms.get(
			(doctype, ptype), False
		)
		for module in (settings_mod, profile_mod):
			patch = mock.patch.object(module, "frappe", self.frappe)
			patch.start()
			self.addCleanup(patch.stop)

	def _assert_settings_untouched(self):
		self.frappe.get_doc.assert_not_called()
		self.frappe.new_doc.assert_not_called()

	def test_cashier_cannot_update_pos_settings(self):
		self.perms = {}
		with self.assertRaises(Denied):
			settings_mod.update_pos_settings("P1", {"allow_return": 1})
		self._assert_settings_untouched()

	def test_profile_writer_cannot_update_pos_settings(self):
		self.perms = {("POS Profile", "write"): True}
		with self.assertRaises(Denied):
			settings_mod.update_pos_settings("P1", {"allow_return": 1})
		self._assert_settings_untouched()

	def test_settings_writer_updates_pos_settings(self):
		self.perms = {("POS Settings", "write"): True}
		doc = self.frappe.get_doc.return_value
		result = settings_mod.update_pos_settings("P1", {"allow_return": 1})
		self.assertIs(result, doc.as_dict.return_value)
		self.frappe.get_doc.assert_called_once_with("POS Settings", "PS1")
		doc.update.assert_called_once_with({"allow_return": 1})
		doc.save.assert_called_once_with()

	def test_cashier_cannot_update_warehouse(self):
		self.perms = {}
		with self.assertRaises(Denied):
			profile_mod.update_warehouse("P1", "WH")
		self.frappe.get_doc.assert_not_called()
		self.frappe.log_error.assert_not_called()

	def test_profile_writer_cannot_update_warehouse(self):
		self.perms = {("POS Profile", "write"): True}
		with self.assertRaises(Denied):
			profile_mod.update_warehouse("P1", "WH")
		self.frappe.get_doc.assert_not_called()
		self.frappe.log_error.assert_not_called()

	def test_settings_writer_updates_warehouse(self):
		self.perms = {("POS Settings", "write"): True}
		profile = mock.MagicMock(company="C1")
		warehouse = mock.MagicMock(disabled=0, company="C1")
		self.frappe.get_doc.side_effect = lambda doctype, *a, **k: {
			"POS Profile": profile,
			"Warehouse": warehouse,
		}[doctype]
		result = profile_mod.update_warehouse("P1", "WH")
		self.assertIs(result["success"], True)
		self.assertEqual(profile.warehouse, "WH")
		profile.save.assert_called_once_with()
