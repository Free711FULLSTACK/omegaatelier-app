"""Offline checks for the setup assistant's project device list (Claude, Runde 16)."""
import os
import sys
import unittest
from unittest import mock

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, os.path.join(ROOT, "backend"))
sys.path.insert(0, os.path.join(ROOT, "tools"))

import setup  # noqa: E402
import tuya_cloud  # noqa: E402

CFG = {"cloud": {"endpoint": "https://openapi.tuyaeu.com", "client_id": "id", "client_secret": "s"}}


def fake(responses):
    class Fake:
        def __init__(self, cfg):
            pass

        def get(self, path):
            value = responses.get(path.split("?")[0])
            if isinstance(value, Exception):
                raise value
            return value or {"success": False}
    return Fake


class CloudDevices(unittest.TestCase):
    def test_v2_list_keeps_only_vacuums(self):
        Fake = fake({"/v2.0/cloud/thing/device": {"success": True, "result": [
            {"id": "robot123456", "name": "Staubi", "category": "sd"},
            {"id": "lamp1", "name": "Lampe", "category": "dj"},
        ]}})
        with mock.patch.object(tuya_cloud, "TuyaCloud", Fake):
            self.assertEqual(setup.cloud_devices(CFG), [("robot123456", "Staubi")])

    def test_falls_back_to_associated_users(self):
        Fake = fake({
            "/v2.0/cloud/thing/device": RuntimeError("no permission"),
            "/v1.0/iot-01/associated-users/devices": {"success": True, "result": {"devices": [
                {"id": "robot9", "customName": "Staubi EG", "category": "sd"}]}},
        })
        with mock.patch.object(tuya_cloud, "TuyaCloud", Fake):
            self.assertEqual(setup.cloud_devices(CFG), [("robot9", "Staubi EG")])

    def test_nothing_usable_means_manual_entry(self):
        with mock.patch.object(tuya_cloud, "TuyaCloud", fake({})):
            self.assertEqual(setup.cloud_devices(CFG), [])
        with mock.patch.object(tuya_cloud, "TuyaCloud", side_effect=KeyError("cloud")):
            self.assertEqual(setup.cloud_devices({}), [])


class Verify(unittest.TestCase):
    CFG = {**CFG, "device_id": "robot123456"}

    def client(self, token_error=None, detail=None):
        class Fake:
            def __init__(self, cfg):
                pass

            def _access_token(self):
                if token_error:
                    raise token_error
                return "t"

            def device_detail(self, device_id):
                return detail
        return Fake

    def test_rejected_access_is_not_saved(self):
        with mock.patch.object(tuya_cloud, "TuyaCloud", self.client(RuntimeError("Tuya token request failed (code 1004)"))):
            device, problem, ok = setup.verify(self.CFG)
        self.assertIsNone(device)
        self.assertFalse(ok)
        self.assertIn("1004", problem)

    def test_access_ok_but_device_refused_reports_tuya_code(self):
        refused = {"success": False, "code": 1106, "msg": "permission deny"}
        with mock.patch.object(tuya_cloud, "TuyaCloud", self.client(detail=refused)):
            device, problem, ok = setup.verify(self.CFG)
        self.assertTrue(ok)
        self.assertIn("1106", problem)
        self.assertIn("permission deny", problem)

    def test_vacuum_passes(self):
        good = {"success": True, "result": {"id": "robot123456", "name": "Staubi", "category": "sd"}}
        with mock.patch.object(tuya_cloud, "TuyaCloud", self.client(detail=good)):
            device, problem, ok = setup.verify(self.CFG)
        self.assertEqual((device["name"], problem, ok), ("Staubi", None, True))


class Ask(unittest.TestCase):
    def test_quick_mode_still_asks_decisions_with_real_world_effect(self):
        with mock.patch.object(setup, "QUICK", True), \
                mock.patch("builtins.input", return_value="j") as typed, \
                mock.patch("builtins.print"):
            self.assertEqual(setup.ask("Modell", "XU7100"), "XU7100")
            typed.assert_not_called()
            self.assertEqual(setup.ask("Cloud-Steuerung? j/n", "n", confirm=True), "j")
            typed.assert_called_once()

    def test_app_origins_cover_published_and_local_pages(self):
        for origin in ("https://omegaatelier.de", "http://127.0.0.1:42920", "http://localhost:5173"):
            self.assertIn(origin, setup.APP_ORIGINS)


if __name__ == "__main__":
    unittest.main()
