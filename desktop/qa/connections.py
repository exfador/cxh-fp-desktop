import json
import os
import tempfile
import threading
import sys
import time
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from app import desktop_live as live
from app import desktop_services as services


def check_health():
    unknown = OSError()
    denied = type("UnauthorizedError", (Exception,), {})()
    proxy = type("ProxyError", (Exception,), {})()
    for code in (401, 404):
        bad_bot = type("TelegramError", (Exception,), {"error_code": code})()
        assert live._issue(bad_bot, True) == "telegram"
    assert live._issue(denied) == "funpay"
    assert live._issue(unknown) == "shopNetwork"
    assert live._issue(unknown, True) == "tgNetwork"
    assert live._issue(proxy) == "shopProxy"
    assert live._issue(proxy, True) == "tgProxy"
    now = time.time()
    account = SimpleNamespace(link_error=denied, link_error_time=now, link_ok_time=now-20)
    client = Mock()
    client.get_me.side_effect = [bad_bot, None]
    bot = SimpleNamespace(account=account, telegram=SimpleNamespace(bot=client))
    states = []
    stopping = Mock()
    stopping.is_set.return_value = False

    def recover(_):
        if len(states) == 1:
            account.link_ok_time = now + 1
            live._recheck.set()
            return False
        return True

    stopping.wait.side_effect = recover
    with patch.object(live, "_report", lambda issues: states.append(sorted(issues))):
        live._observe(bot, stopping)
        assert states == [["funpay", "telegram"], []]
        for exc, label in ((proxy, "shopProxy"), (denied, "funpay"), (bad_bot, "telegram"),
                           (ValueError("Invalid token"), "telegram"), (unknown, "launch")):
            live.startup_failure(exc)
            assert states[-1] == [label]
    assert client.get_me.call_count == 2


def check_orders():
    order = SimpleNamespace(player="Player 1", server=SimpleNamespace(name="EU"),
                            lot_params=[("Robux", 400), ("Логин", "hidden"), ("Password", "hidden"),
                                        ("Почта", "hidden"), ("Robux", "400")])
    data = json.loads(services.order_parameters(order))
    assert data == {"player": "Player 1", "server": "EU", "fields": [["Robux", "400"]]}
    item = SimpleNamespace(id=32, description="A", amount=None, server="B", auto=True,
                           price=1.5, currency=SimpleNamespace(name="RUB"), subcategory=None)
    profile = SimpleNamespace(get_lots=lambda: [item])
    lots = json.loads(services.listings(profile))
    assert lots[0]["price"] == "1.50" and lots[0]["stock"] is None
    for html in ("<h1>Login</h1>", '<h1>Продажи</h1><span class="user-link-name">Shop</span>'):
        try:
            services.parse_purchases(html.encode())
        except ValueError:
            continue
        raise AssertionError("Wrong page accepted as purchases")


def check_connecting():
    original = Path.cwd()
    with tempfile.TemporaryDirectory() as folder:
        try:
            os.chdir(folder)
            live.RUN.mkdir()
            stopping, ready = threading.Event(), threading.Event()
            with patch.object(live, "_apply") as apply:
                for idx, (action, expected) in enumerate((("flag", "live"), ("proxy", ""), ("flag", ""))):
                    if idx == 2:
                        ready.set()
                    live.REQUEST.write_text(json.dumps({"id": f"10-{idx}", "deadline": time.time() + 4,
                                                        "action": action, "data": {}}))
                    live._consume(None, stopping, ready)
                    assert json.loads(live.RESULT.read_bytes())["error"] == expected
                    assert not live.REQUEST.exists() and not live.WORK.exists()
                assert [call.args[1] for call in apply.call_args_list] == ["proxy", "flag"]
        finally:
            os.chdir(original)


check_connecting()
check_health()
check_orders()
print("Connection alerts, recovery, order parameters, filtering and listings passed offline")
