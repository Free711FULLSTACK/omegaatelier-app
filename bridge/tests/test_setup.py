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


if __name__ == "__main__":
    unittest.main()
