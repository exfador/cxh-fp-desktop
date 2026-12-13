import json
import sys
import tempfile
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).parent))
import device

with tempfile.TemporaryDirectory() as folder:
    version = 0

    def send(action, ok=True, **data):
        global version
        data.setdefault("revision", version)
        body = json.dumps(dict(id=1, action=action, data=data)).encode()
        response = json.loads(device.dispatch(body, folder))
        assert response["ok"] == ok, (action, response.get("error"))
        if "view" in response:
            version = response["view"]["revision"]
        return response.get("view", response)

    assert not send("read")["records"]
    assert send("scheduled")["enabled"] is False
    send("background", enabled=True)
    send("stock", name="../x", text="bad", edit=False, ok=False)
    state = send("stock", name="demo", text="one\ntwo", edit=False)
    assert state["stock"][0] == {"name": "demo.txt", "count": 2}
    assert "products" not in state
    send("delivery", edit=False, name="Test", file="demo.txt", enabled=True, text="$product")
    send("reply", edit=False, name="!help", enabled=True, text="Hello")
    send("template", values={"greetingsText": "Привет"})
    send("threshold", revision=-1, value=2, ok=False)
    sale = dict(side="sale", title="Тест", price="12,50", partner="Проверка", details="Пример", unit="RUB")
    with patch("time.time", return_value=2000):
        send("record", status="paid", **sale)
        send("record", status="closed", **sale)
        state = send("record", status="closed", **dict(sale, side="buy"))
        assert state["report"]["totals"] == {"RUB": "12.50"}
        assert send("scheduled")["low"] == 1
        assert not send("scheduled")["notify"]
    with patch("time.time", return_value=3800):
        job = send("scheduled")
        assert job["notify"] and job["waiting"] == 1
        assert not send("scheduled")["notify"]
        assert send("record", id=1, status="closed", **sale)["report"]["totals"] == {"RUB": "25.00"}
    assert len(send("removeRecord", id=1)["records"]) == 2
    send("check")
    send("background", enabled=False)
    assert not send("scheduled")["enabled"]
    assert send("read")["templates"]["greetingsText"] == "Привет"
    assert not send("exec", ok=False)["ok"]
    assert set(p.name for p in Path(folder).iterdir()) == {"workspace.json"}
print("Tasks, stock, templates, sales, purchases, restart persistence and opt-out passed")
