import json
import os
import re
import sys
import time
from pathlib import Path
from decimal import Decimal
import tasks


class InputError(Exception):
    pass


def check(condition, key="invalid"):
    if not condition:
        raise InputError(key)


def text(value, limit, required=True):
    check(isinstance(value, str))
    value = value.strip()
    check(len(value) <= limit and chr(0) not in value and (value or not required))
    return value


def empty():
    return {"revision": 0, "lang": "ru", "motion": True, "sorts": {}, "theme": "dark",
            "products": {}, "replies": [], "delivery": [], "templates": {"greetingsCooldown": "1"},
            "threshold": 3, "records": [], "next": 1, "lastCheck": 0, "background": False}


def save(file, state):
    raw = json.dumps(state, ensure_ascii=False, allow_nan=False).encode()
    check(len(raw) < 16 * 1024 * 1024, "large")
    tmp = file.with_suffix(".tmp")
    with tmp.open("wb") as stream:
        stream.write(raw)
        stream.flush()
        os.fsync(stream.fileno())
    os.replace(tmp, file)


def apply(state, action, data):
    if action == "style":
        for key, choices in (("lang", ("ru", "en")), ("theme", ("dark", "light"))):
            if key in data:
                check(data[key] in choices)
                state[key] = data[key]
        if "motion" in data:
            state["motion"] = data["motion"] is True
        if "sort" in data:
            sort = data["sort"]
            check(sort["section"] in ("stock", "reply", "delivery", "sales"))
            state["sorts"][sort["section"]] = text(sort["mode"], 32)
    elif action == "stock":
        name = text(data["name"], 90)
        check(not re.search(r'[\\/:*?"<>|\r\n]', name), "filename")
        if not name.lower().endswith(".txt"):
            name += ".txt"
        if not data["edit"]:
            check(name.casefold() not in {n.casefold() for n in state["products"]}, "exists")
        else:
            check(name in state["products"], "conflict")
        items = [row.strip() for row in text(data["text"], 250000).splitlines() if row.strip()]
        check(items)
        state["products"].setdefault(name, []).extend(items)
    elif action in ("reply", "delivery"):
        rows = state["replies" if action == "reply" else "delivery"]
        name = text(data["name"], 120)
        product = text(data.get("file", ""), 96, False)
        check(not product or product in state["products"])
        value = {"name": name, "text": text(data["text"], 3000), "enabled": data["enabled"] is True, "file": product}
        old = next((r for r in rows if r["name"].casefold() == name.casefold()), None)
        if data["edit"]:
            check(old is not None, "conflict")
            old.update(value)
        else:
            check(old is None, "duplicate")
            rows.append(value)
    elif action == "template":
        for key, value in data["values"].items():
            check(re.fullmatch(r"greetings(Text|Cooldown)|onlyNewChats|ignoreSystemMessages|sendReply|replyText|star[1-5]Reply(Text)?", key))
            state["templates"][key] = text(value, 3000)
    elif action == "record":
        key = data.get("id")
        check(data["side"] in ("sale", "buy") and data["status"] in ("paid", "closed", "refund"))
        check(data["unit"] in ("RUB", "EUR", "USD"))
        price = text(data["price"], 15).replace(",", ".")
        check(re.fullmatch(r"[0-9]{1,12}(\.[0-9]{1,2})?", price), "price")
        record = {"title": text(data["title"], 180), "partner": text(data["partner"], 100, False),
                  "details": text(data["details"], 800, False), "price": format(Decimal(price), ".2f"),
                  "unit": data["unit"], "side": data["side"], "status": data["status"]}
        if key:
            row = next((r for r in state["records"] if r["id"] == key), None)
            check(row is not None, "conflict")
            row.update(record)
        else:
            check(len(state["records"]) < 3000, "large")
            state["records"].insert(0, dict(record, created=int(time.time()), id=state["next"]))
            state["next"] += 1
    elif action == "removeRecord":
        state["records"] = [r for r in state["records"] if r["id"] != data["id"]]
    elif action == "threshold":
        check(type(data["value"]) is int and 0 <= data["value"] <= 9999)
        state["threshold"] = data["value"]
    elif action == "background":
        check(type(data["enabled"]) is bool)
        state["background"] = data["enabled"]
        state.pop("reported", None)
    else:
        raise InputError()


def view(state):
    data = {k: v for k, v in state.items() if k not in ("products", "reported", "next")}
    data.update(configured=True, status="local", live=False, running=False, version=sys.version.split()[0],
                stock=[{"name": name, "count": len(items)} for name, items in state["products"].items()],
                flags={}, orders=[], logs=[], plugins=[], notify={"projectLinks": False},
                report=tasks.report(state, int(time.time())))
    return data


def dispatch(raw, folder):
    identifier = 0
    try:
        job = json.loads(raw)
        identifier = job["id"]
        check(type(identifier) is int)
        action, data = job["action"], job.get("data", {})
        file = Path(os.fsdecode(folder)) / "workspace.json"
        state = json.loads(file.read_bytes()) if file.exists() else empty()
        if action == "scheduled" and not state["background"]:
            return b'{"ok":true,"enabled":false}'
        if action in ("scheduled", "check"):
            report = tasks.run(state)
            save(file, state)
            if action == "scheduled":
                return json.dumps(dict(report, ok=True, enabled=True, lang=state["lang"])).encode()
        elif action != "read":
            check(data.get("revision") == state["revision"], "conflict")
            apply(state, action, data)
            state["revision"] += 1
            save(file, state)
        return json.dumps({"id": identifier, "ok": True, "view": view(state)}, ensure_ascii=False).encode()
    except InputError as error:
        code = str(error) or "invalid"
    except (OSError, ValueError, TypeError, KeyError, AttributeError, ArithmeticError):
        code = "device"
    return json.dumps({"id": identifier, "ok": False, "error": code}).encode()
