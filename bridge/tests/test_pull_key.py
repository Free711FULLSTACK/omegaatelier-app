"""device_spec keeps shadow datapoints the specification omits, only when unambiguous (Claude, Runde 16)."""
import os
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, os.path.join(ROOT, "backend"))
sys.path.insert(0, os.path.join(ROOT, "tools"))

import pull_key  # noqa: E402


class DeviceSpec(unittest.TestCase):
    def test_shadow_only_datapoints_are_kept_apart(self):
        spec = {"category": "sd",
                "status": [{"code": "status", "type": "Enum", "values": "{}"}],
                "functions": [{"code": "pause", "type": "Boolean", "values": "{}"}]}
        shadow = [
            {"code": "status", "dp_id": 5, "type": "enum"},
            {"code": "pause", "dp_id": 2, "type": "bool"},
            {"code": "switch_go", "dp_id": 1, "type": "bool"},
            {"code": "battery_percentage", "dp_id": 8, "type": "value"},
            {"code": "twin_a", "dp_id": 50, "type": "bool"},
            {"code": "twin_b", "dp_id": 50, "type": "bool"},  # two codes on one DP: dropped
        ]
        result = pull_key.device_spec(spec, shadow)
        self.assertEqual([i["code"] for i in result["status"]], ["status"])
        self.assertEqual([i["code"] for i in result["functions"]], ["pause"])
        self.assertEqual({(i["code"], i["dp_id"]) for i in result["properties"]},
                         {("switch_go", 1), ("battery_percentage", 8)})


if __name__ == "__main__":
    unittest.main()
