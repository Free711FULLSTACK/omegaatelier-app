"""Offline checks for DP mapping and LAN/cloud route selection (Claude, Runde 16).

Run from bridge/:  .venv/bin/python -m unittest discover -s tests
No robot, no Tuya cloud and no network are touched.
"""
import json
import os
import sys
import tempfile
import time
import unittest
from unittest import mock

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(os.path.dirname(HERE), "backend"))

import controller as c  # noqa: E402

SPEC = {
    "category": "sd",
    "status": [
        {"code": "status", "dp_id": 5, "type": "Enum", "values": json.dumps({"range": ["standby", "smart"]})},
        {"code": "battery_percentage", "dp_id": 8, "type": "Integer", "values": "{}"},
        {"code": "suction", "dp_id": 9, "type": "Enum", "values": json.dumps({"range": ["quiet", "strong"]})},
    ],
    "functions": [
        {"code": "power_go", "dp_id": 1, "type": "Boolean", "values": "{}"},
        {"code": "mode", "dp_id": 4, "type": "Enum", "values": json.dumps({"range": ["smart", "zone"]})},
        {"code": "suction", "dp_id": 9, "type": "Enum", "values": json.dumps({"range": ["quiet", "normal", "strong"]})},
        {"code": "switch_charge", "dp_id": 3, "type": "Boolean", "values": "{}"},
        {"code": "auto_boost", "dp_id": 101, "type": "Boolean", "values": "{}"},
    ],
}
CLOUD = {"endpoint": "https://openapi.tuyaeu.com", "client_id": "id", "client_secret": "secret"}


class SpecSchema(unittest.TestCase):
    def test_maps_only_advertised_codes(self):
        s = c.spec_schema(SPEC)
        self.assertEqual(s["power"]["dp"], "1")
        self.assertEqual(s["mode"]["dp"], "4")
        self.assertEqual(s["status"]["dp"], "5")
        self.assertEqual(s["battery"]["dp"], "8")
        self.assertEqual(s["return_home"]["dp"], "3")
        self.assertEqual(s["auto_boost"]["dp"], "101")
        # functions carry the writable range
        self.assertEqual(s["fan"]["values"], ["quiet", "normal", "strong"])
        for absent in ("pause", "locate", "direction", "water", "command_trans", "create_map"):
            self.assertNotIn(absent, s)

    def test_contradictions_fail_closed(self):
        spec = json.loads(json.dumps(SPEC))
        spec["functions"].append({"code": "power_go", "dp_id": 2, "type": "Boolean"})
        spec["functions"].append({"code": "seek", "dp_id": 4, "type": "Boolean"})  # shares DP 4 with mode
        s = c.spec_schema(spec)
        self.assertNotIn("power", s)
        self.assertNotIn("mode", s)
        self.assertNotIn("locate", s)

    def test_rejects_foreign_categories_and_garbage(self):
        self.assertEqual(c.spec_schema({"category": "dj", "functions": SPEC["functions"]}), {})
        self.assertEqual(c.spec_schema(None), {})
        self.assertEqual(c.spec_schema({"category": "sd", "functions": [{"code": "mode", "dp_id": "x1"}]}), {})

    def test_shadow_properties_fill_gaps_but_never_override(self):
        spec = json.loads(json.dumps(SPEC))
        spec["functions"] = [f for f in spec["functions"] if f["code"] != "power_go"]
        spec["properties"] = [
            {"code": "switch_go", "dp_id": 1, "type": "bool"},
            {"code": "battery_percentage", "dp_id": 8, "type": "value"},
            {"code": "create_map", "dp_id": 104, "type": "bool"},
            {"code": "mode", "dp_id": 40, "type": "enum"},  # contradicts the specification
        ]
        s = c.spec_schema(spec)
        self.assertEqual((s["power"]["dp"], s["battery"]["dp"], s["create_map"]["dp"]), ("1", "8", "104"))
        self.assertNotIn("mode", s)  # spec says DP 4, shadow says DP 40: fail closed

    def test_semantic_name_is_not_taken_from_an_unrelated_code(self):
        spec = {"category": "sd", "functions": [{"code": "power", "dp_id": 40, "type": "Integer"}]}
        self.assertNotIn("power", c.spec_schema(spec))


class Selection(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.saved = dict(c.SCHEMA)
        c.SCHEMA.clear()
        patches = [
            mock.patch.object(c, "ROOT", self.dir.name),
            mock.patch.object(c.CloudMirrorBackend, "refresh", lambda self: None),
            mock.patch.object(c.TuyaBackend, "refresh", lambda self: None),
        ]
        for p in patches:
            p.start()
            self.addCleanup(p.stop)

    def tearDown(self):
        c.SCHEMA.clear()
        c.SCHEMA.update(self.saved)
        self.dir.cleanup()

    def write(self, name, data):
        with open(os.path.join(self.dir.name, name), "w") as f:
            json.dump(data, f)

    def full_config(self):
        self.write("config.json", {"model": "XU7100", "device_id": "dev1", "ip": "192.0.2.10", "cloud": CLOUD})
        self.write("robot_secrets.json", {"device_id": "dev1", "ip": "192.0.2.10", "local_key": "k" * 16,
                                          "device_spec": SPEC})

    def test_simulator_without_config_has_levels_and_state(self):
        ctl = c.make_controller()
        self.assertEqual(ctl.source, "sim")
        caps = ctl.capabilities()
        self.assertEqual(caps["fan_levels"], c.FAN_LEVELS)
        self.assertEqual(caps["water_levels"], c.WATER_LEVELS)
        ctl.refresh()
        self.assertEqual(ctl.state()["battery"], 82)
        self.assertFalse(c.reselect_due(ctl, now=time.time() + 3600))

    def test_home_uses_lan_with_device_schema(self):
        self.full_config()
        with mock.patch.object(c, "lan_reachable", return_value=True):
            ctl = c.make_controller()
        self.assertEqual(ctl.source, "robot")
        self.assertIsNone(ctl.fallback)
        self.assertEqual(c._schema_dp("power"), "1")
        self.assertNotIn("k" * 16, json.dumps(ctl._route))

    def test_away_mirrors_cloud_read_only(self):
        self.full_config()
        with mock.patch.object(c, "lan_reachable", return_value=False):
            ctl = c.make_controller()
        self.assertEqual(ctl.source, "cloud")
        self.assertEqual(ctl.fallback, "lan_unreachable")
        self.assertFalse(ctl._controls)

    def test_pinned_cloud_never_reselects(self):
        self.full_config()
        with open(os.path.join(self.dir.name, "config.json")) as f:
            cfg = json.load(f)
        self.write("config.json", {**cfg, "connection_mode": "cloud"})
        ctl = c.make_controller()
        self.assertEqual(ctl.source, "cloud")
        self.assertIsNone(ctl.fallback)
        with mock.patch.object(c, "lan_reachable", return_value=True):
            self.assertFalse(c.reselect_due(ctl, now=time.time() + 3600))

    def test_reselect_when_route_changes_at_most_once_a_minute(self):
        self.full_config()
        with mock.patch.object(c, "lan_reachable", return_value=False):
            away = c.make_controller()
        now = time.time()
        with mock.patch.object(c, "lan_reachable", return_value=True):
            self.assertFalse(c.reselect_due(away, now=now))  # grace period after start
            self.assertTrue(c.reselect_due(away, now=now + 61))
            self.assertFalse(c.reselect_due(away, now=now + 62))  # rate limited

        c.SCHEMA.clear()
        with mock.patch.object(c, "lan_reachable", return_value=True):
            home = c.make_controller()
        home.connected = False
        with mock.patch.object(c, "lan_reachable", return_value=False):
            self.assertTrue(c.reselect_due(home, now=now + 61))
        home.connected = True
        home._next_probe = 0
        with mock.patch.object(c, "lan_reachable", return_value=False):
            self.assertFalse(c.reselect_due(home, now=now + 200))

    def test_rediscovered_address_is_persisted_privately_and_triggers_lan(self):
        self.full_config()
        with mock.patch.object(c, "lan_reachable", return_value=False):
            away = c.make_controller()
        reachable = lambda cfg: cfg.get("ip") == "192.168.3.241"  # noqa: E731
        with mock.patch.object(c, "rediscover_ip", return_value="192.168.3.241"), \
                mock.patch.object(c, "lan_reachable", side_effect=reachable), \
                mock.patch.object(c, "_start_hunt", side_effect=c._hunt):
            self.assertFalse(c.reselect_due(away, now=time.time() + 61))  # hunts, stores
            self.assertTrue(c.reselect_due(away, now=time.time() + 200))  # new address answers
        for name in ("config.json", "robot_secrets.json"):
            path = os.path.join(self.dir.name, name)
            with open(path) as f:
                self.assertEqual(json.load(f)["ip"], "192.168.3.241")
            self.assertEqual(os.stat(path).st_mode & 0o777, 0o600)
        with open(os.path.join(self.dir.name, "robot_secrets.json")) as f:
            self.assertEqual(json.load(f)["local_key"], "k" * 16)  # nothing else touched

    def test_hunt_ignores_unreachable_or_missing_devices(self):
        self.full_config()
        with mock.patch.object(c, "lan_reachable", return_value=False):
            away = c.make_controller()
        for found in (None, "192.168.3.99"):
            with mock.patch.object(c, "rediscover_ip", return_value=found), \
                    mock.patch.object(c, "lan_reachable", return_value=False):
                c._hunt(away, away._route)
        self.assertEqual(away._route["ip"], "192.0.2.10")
        self.assertFalse(away._hunting)
        with open(os.path.join(self.dir.name, "config.json")) as f:
            self.assertEqual(json.load(f)["ip"], "192.0.2.10")

    def test_cloud_polls_fast_only_while_cleaning_and_watched(self):
        self.full_config()
        with mock.patch.object(c, "lan_reachable", return_value=False):
            cloud = c.make_controller()
        self.assertEqual(c.poll_delay(cloud, unwatched_for=600, watchers=0), c.CLOUD_UNWATCHED_POLL)
        self.assertEqual(c.poll_delay(cloud, unwatched_for=5, watchers=0), c.CLOUD_RESTING_POLL)
        cloud._values = {"status": "cleaning"}
        self.assertEqual(c.poll_delay(cloud, unwatched_for=5, watchers=1), cloud.poll_interval)
        self.assertEqual(c.poll_delay(cloud, unwatched_for=600, watchers=1), cloud.poll_interval)
        self.assertEqual(c.poll_delay(cloud, unwatched_for=600, watchers=0), c.CLOUD_UNWATCHED_POLL)

    def test_lan_and_simulator_keep_their_cadence(self):
        sim = c.make_controller()
        self.assertEqual(c.poll_delay(sim, unwatched_for=9999, watchers=0), 2.0)

    def test_lan_probe_without_ip_is_false(self):
        self.assertFalse(c.lan_reachable({}))
        self.assertFalse(c.lan_reachable({"ip": ""}))


class CloudQuota(unittest.TestCase):
    """Uses the real refresh(); the Tuya client is a local fake."""

    def test_used_up_tuya_quota_pauses_cloud_calls_for_an_hour(self):
        calls = []

        class Cloud:
            def __init__(self, status):
                self.status = status

            def device_detail(self, device_id):
                calls.append("detail")
                return {"success": False, "code": 28841004}

            def device_status(self, device_id):
                calls.append("status")
                return self.status

            def device_specs(self, device_id):
                calls.append("specs")
                return {"success": False}

        ctl = c.CloudMirrorBackend({"device_id": "dev1", "cloud": CLOUD})
        ctl.cloud = Cloud({"success": False, "code": 28841004, "msg": "Your quota of Trial Edition is used up"})
        ctl.refresh()
        self.assertEqual(ctl.blocked, "tuya_quota")
        self.assertFalse(ctl.connected)
        self.assertEqual(ctl.state()["error"], "tuya_quota")
        before = len(calls)
        ctl.refresh()
        ctl.refresh()
        self.assertEqual(len(calls), before)  # no calls while blocked
        ctl._blocked_until = 0
        ctl._detail_at = 0
        ctl.cloud = Cloud({"success": True, "result": [{"code": "status", "value": "standby"}]})
        ctl.refresh()
        self.assertIsNone(ctl.blocked)
        self.assertTrue(ctl.connected)


if __name__ == "__main__":
    unittest.main()
