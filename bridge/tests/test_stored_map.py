"""The map path must reuse one Tuya client so its token is not re-fetched per call (Claude, Runde 16)."""
import os
import sys
import unittest
from unittest import mock

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(os.path.dirname(HERE), "backend"))

import stored_map  # noqa: E402
import tuya_cloud  # noqa: E402


class SharedClient(unittest.TestCase):
    def setUp(self):
        stored_map._client.update(key=None, client=None)
        self.addCleanup(stored_map._client.update, key=None, client=None)

    def test_one_client_per_configuration(self):
        made = []

        class Fake:
            def __init__(self, cfg):
                made.append(cfg)

        cfg = {"device_id": "dev1", "cloud": {"endpoint": "e", "client_id": "id", "client_secret": "s1"}}
        with mock.patch.object(tuya_cloud, "TuyaCloud", Fake), \
                mock.patch.object(tuya_cloud, "load_cfg", side_effect=lambda: cfg):
            a, did = stored_map._cloud()
            b, _ = stored_map._cloud()
            self.assertIs(a, b)
            self.assertEqual((did, len(made)), ("dev1", 1))
            cfg = {**cfg, "cloud": {**cfg["cloud"], "client_secret": "s2"}}  # new access, new client
            c, _ = stored_map._cloud()
            self.assertIsNot(c, a)
            self.assertEqual(len(made), 2)


if __name__ == "__main__":
    unittest.main()
