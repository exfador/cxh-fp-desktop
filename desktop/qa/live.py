"""Network-free bot used only in the disposable WebView test directory."""
import json
import threading
import time
import traceback
from pathlib import Path
from types import SimpleNamespace

import cardinal
from app import bootstrap, desktop_live
from app.shutdown import coordinator
from cardinal_core.feature_flags import FeatureFlags
from cardinal_core.plugin_lifecycle import PluginLifecycle
from cardinal_core.settings_history import records
from Utils.cardinal_tools import get_products_file_lock
from Utils.single_instance_guard import SingleInstanceGuard

UID = "cbd8ce01-6365-4e50-8b05-4d34c7dac3ac"


class OfflineBot(FeatureFlags, PluginLifecycle):
    def __init__(self, main, delivery, reply, raw, version):
        self.MAIN_CFG = main
        self.AD_CFG, self.AR_CFG, self.RAW_AR_CFG = delivery, reply, raw
        self.account = SimpleNamespace(id=123)
        self.profile = SimpleNamespace(get_lots=lambda: [])
        self.plugins = {UID: SimpleNamespace(enabled=True, plugin=None)}
        self.disabled_plugins = []
        self.changes = []

    def toggle_plugin(self, uid):
        super().toggle_plugin(uid)
        self.changes.append(self.plugins[uid].enabled)

    def init(self):
        desktop_live.REQUEST.write_text('{"id":"100-100","action":"ping"}')

    def run(self):
        for _ in range(1500):
            if Path("run/stop.request").exists():
                break
            if Path("storage/products/fail.txt").exists():
                return
            time.sleep(0.05)
        else:
            raise TimeoutError("No stop request")
        coordinator().requested.set()
        assert self.autoraise_enabled and self.autodelivery_enabled
        assert self.autoresponse_enabled and self.autorestore_enabled
        assert self.autodisable_enabled and self.multidelivery_enabled
        assert self.MAIN_CFG.getboolean("Greetings", "sendGreetings")
        assert self.MAIN_CFG.getboolean("OrderConfirm", "requestReview")
        assert len(records(self)) == 10 and all(r["status"] == "applied" for r in records(self))
        assert self.changes == [False, True]
        assert self.AR_CFG["!help"]["response"] == self.RAW_AR_CFG["!help"]["response"] == "Спасибо"
        assert self.AD_CFG["Тест"]["disable"] == "1"
        assert self.AD_CFG["Тест"]["productsFileName"] == "Резерв.txt"
        assert not desktop_live.REQUEST.exists() and not desktop_live.WORK.exists()
        assert json.loads(desktop_live.RESULT.read_text())["error"] == ""
        assert Path("storage/products/Резерв.txt").read_text("utf-8").splitlines() == ["one", "two", "three"]
        self.check_conflicts()
        Path("run/qa-live.pass").write_text("OK")

    def check_conflicts(self):
        def reject(action, data, expected):
            try:
                desktop_live._apply(self, action, data)
            except desktop_live.Rejected as exc:
                assert str(exc) == expected
            else:
                raise AssertionError(action)

        reject("flag", {"name": "autoRaise", "on": False, "expected": 0}, "conflict")
        assert self.autoraise_enabled
        reject("stock", {"name": "../x.txt"}, "filename")
        reject("unknown", {}, "invalid")
        reject("plugin", {"uid": "missing", "on": False, "expected": Path(
            "storage/cache/disabled_plugins.json").stat().st_mtime_ns // 100}, "plugin")
        saved = Path("configs/auto_response.cfg")
        original = saved.read_bytes()
        try:
            desktop_live._rule(self, {"content": "[oops]\nenabled: 1", "expected":
                saved.stat().st_mtime_ns // 100}, False)
        except Exception:
            pass
        else:
            raise AssertionError("Invalid rule accepted")
        assert saved.read_bytes() == original and self.AR_CFG["!help"]["response"] == "Спасибо"
        path = Path("storage/products/race.txt")
        path.write_text("first\nsecond")
        data = {"name": path.name, "edit": True, "text": "third",
                "expected": path.stat().st_mtime_ns // 100}
        errors = []
        def append():
            try:
                desktop_live._stock(data)
            except desktop_live.Rejected as exc:
                errors.append(str(exc))
        with get_products_file_lock(str(path)):
            task = threading.Thread(target=append)
            task.start()
            time.sleep(0.03)
            assert task.is_alive()
            path.write_text("second")
        task.join(2)
        assert errors == ["conflict"] and path.read_text() == "second"
        path.unlink()


def run():
    assert Path("run/qa-only.marker").is_file() and "desktop-qa-run-" in str(Path.cwd())
    SingleInstanceGuard.acquire(Path("run/cardinal.lock"))
    try:
        bootstrap.Cardinal = OfflineBot
        bootstrap.run_cardinal()
    except Exception:
        Path("run/qa-live.fail").write_text(traceback.format_exc(), "utf-8")
        raise
    finally:
        coordinator().requested.set()
        SingleInstanceGuard.release()
