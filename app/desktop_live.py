"""Apply a single local Desktop edit in the running bot, never on a network port."""

import json
import os
import re
import stat
import threading
import time
from pathlib import Path, PureWindowsPath
from tempfile import NamedTemporaryFile

from app.constants.runtime import DELIVERY_CONFIG, MAIN_CONFIG, RESPONSE_CONFIG
from app.updates.store import write_state
from cardinal_core import settings_history
from Utils import config_loader
from Utils.cardinal_tools import get_products_file_lock
from Utils.products_storage import write_products
from Utils.single_instance_guard import SingleInstanceGuard as Guard

RUN = Path("run")
REQUEST = RUN / "desktop-request.json"
WORK = RUN / "desktop-work.json"
RESULT = RUN / "desktop-result.json"
FLAGS = {
    "autoRaise": "FunPay", "autoDelivery": "FunPay", "autoResponse": "FunPay",
    "autoRestore": "FunPay", "autoDisable": "FunPay", "multiDelivery": "FunPay",
    "sendGreetings": "Greetings", "requestReview": "OrderConfirm",
}


class Rejected(Exception):
    """Only these fixed error identifiers may be returned to the UI."""


def _local(path):
    for part in (path, *path.parents):
        try:
            attrs = getattr(part.lstat(), "st_file_attributes", 0)
        except FileNotFoundError:
            continue
        if attrs & stat.FILE_ATTRIBUTE_REPARSE_POINT:
            raise Rejected("path")


def _check(path, data):
    _local(path)
    try:
        version = path.stat().st_mtime_ns // 100
    except FileNotFoundError:
        version = 0
    if data["expected"] != version:
        raise Rejected("conflict")


def _stock(data):
    name = data["name"]
    win = PureWindowsPath(name)
    if (win.name != name or win.is_reserved() or not name.lower().endswith(".txt")
            or re.search(r'[<>:"/\\|?*\x00-\x1f]', name)):
        raise Rejected("filename")
    path = Path("storage/products") / name
    with get_products_file_lock(str(path)):
        _check(path, data)
        if path.exists() is not data["edit"]:
            raise Rejected("exists")
        if path.exists() and path.stat().st_size > 32 * 1024 * 1024:
            raise Rejected("large")
        previous = path.read_text("utf-8-sig") if data["edit"] else ""
        extra = data["text"].split("\n")
        if not all(item.strip() and len(item) <= 3000 for item in extra):
            raise Rejected("invalid")
        unique = {item.strip() for item in extra}
        if len(unique) != len(extra) or any(row.strip() in unique for row in previous.split("\n")):
            raise Rejected("duplicate")
        if previous and not previous.endswith("\n"):
            previous += "\n"
        path.parent.mkdir(parents=True, exist_ok=True)
        write_products(path, previous + data["text"])


def _rule(bot, data, delivery):
    path = Path(DELIVERY_CONFIG if delivery else RESPONSE_CONFIG)
    _check(path, data)
    text = data["content"]
    if not text.strip() or len(text.encode("utf-8")) > 8 * 1024 * 1024:
        raise Rejected("format")
    candidate = None
    try:
        with NamedTemporaryFile("w", encoding="utf-8", newline="\n", dir=RUN, delete=False) as tmp:
            candidate = Path(tmp.name)
            tmp.write(text)
            tmp.flush()
            os.fsync(tmp.fileno())
        if delivery:
            parsed = config_loader.load_auto_delivery_config(str(candidate))
        else:
            raw = config_loader.load_raw_auto_response_config(str(candidate))
            parsed = config_loader.load_auto_response_config(str(candidate))
        _check(path, data)
        os.replace(candidate, path)
        if delivery:
            bot.AD_CFG = parsed
        else:
            bot.RAW_AR_CFG, bot.AR_CFG = raw, parsed
    finally:
        if candidate is not None:
            candidate.unlink(missing_ok=True)


HEALTH = RUN / "desktop-health.json"
_recheck = threading.Event()


def _issue(exc, telegram=False):
    if getattr(exc, "error_code", None) in (401, 404) and telegram:
        return "telegram"
    if type(exc).__name__ in ("UnauthorizedError", "AccountNotInitiatedError"):
        return "funpay"
    if type(exc).__name__ == "ProxyError":
        return "tgProxy" if telegram else "shopProxy"
    return "tgNetwork" if telegram else "shopNetwork"


def _report(issues):
    try:
        _local(HEALTH)
        write_state(HEALTH, {"time": int(time.time()), "issues": sorted(issues)})
    except (OSError, ValueError, Rejected):
        pass


def startup_failure(error):
    if isinstance(error, SystemExit):
        _report(["shopProxy"])
    elif isinstance(error, ValueError) and "token" in str(error).lower():
        _report(["telegram"])
    elif getattr(error, "error_code", None) in (401, 404):
        _report(["telegram"])
    elif type(error).__name__ in ("UnauthorizedError", "ProxyError"):
        _report([_issue(error)])
    else:
        _report(["launch"])


def _observe(bot, stopping):
    previous = None
    last_write = next_telegram = 0
    tg_issue = None
    while not stopping.is_set():
        now = time.time()
        issues = set()
        account = bot.account
        err = getattr(account, "link_error", None)
        ok = getattr(account, "link_ok_time", now)
        if err is not None and getattr(account, "link_error_time", 0) > ok:
            kind = _issue(err)
            if kind != "shopNetwork" or now - ok >= 45:
                issues.add(kind)
        client = getattr(getattr(bot, "telegram", None), "bot", None)
        if _recheck.is_set():
            _recheck.clear()
            next_telegram = 0
        if client is not None and now >= next_telegram:
            try:
                client.get_me()
                tg_issue = None
            except Exception as exc:
                tg_issue = _issue(exc, True)
            next_telegram = now + (90 if tg_issue else 300)
        if tg_issue:
            issues.add(tg_issue)
        if issues != previous or now - last_write >= 60:
            _report(issues)
            last_write, previous = now, issues
        if stopping.wait(5):
            break


def observe(bot, stopping):
    _report([])
    threading.Thread(target=_observe, args=(bot, stopping), name="desktop-health", daemon=True).start()


def _template(bot, data):
    from app.config_store import write_config

    section = data["section"]
    fields = {
        "Greetings": {"onlyNewChats", "ignoreSystemMessages", "greetingsCooldown", "greetingsText"},
        "OrderConfirm": {"sendReply", "replyText"},
        "ReviewReply": {f"star{i}Reply{suffix}" for i in range(1, 6) for suffix in ("", "Text")},
    }
    values = data["values"]
    if not values or not isinstance(values, dict) or not values.keys() <= fields.get(section, set()):
        raise Rejected("invalid")
    for key, value in values.items():
        if not isinstance(value, str) or not value.strip() or len(value.encode()) > 12000:
            raise Rejected("invalid")
        if key == "greetingsCooldown":
            if not re.fullmatch(r"[0-9]{1,5}(\.[0-9]{1,6})?", value):
                raise Rejected("invalid")
        elif not key.endswith("Text") and value not in ("0", "1"):
            raise Rejected("invalid")
    with settings_history.LOCK:
        _check(Path(MAIN_CONFIG), data)
        config = bot.MAIN_CFG[section]
        previous = {key: config.get(key, "") for key in values}
        try:
            config.update(values)
            write_config(bot.MAIN_CFG, MAIN_CONFIG)
        except Exception:
            config.update(previous)
            raise


def _proxy(bot, data):
    from app.config_store import write_config
    from Utils.cardinal_tools import validate_proxy, build_proxy

    section = data["section"]
    address = data["address"]
    if section not in ("Proxy", "Telegram") or type(data["check"]) is not bool:
        raise Rejected("invalid")
    if address:
        if not isinstance(address, str) or any(c.isspace() for c in address):
            raise Rejected("invalid")
        address = build_proxy(*validate_proxy(address))
    route = {"http": address, "https": address} if address else {}
    if section == "Telegram":
        from telebot import apihelper
    with settings_history.LOCK:
        _check(Path(MAIN_CONFIG), data)
        values = {"proxy": address}
        if section == "Proxy":
            values.update(enable="1" if address else "0",
                          check="1" if address and data["check"] else "0")
        config = bot.MAIN_CFG[section]
        previous = {key: config.get(key, "") for key in values}
        try:
            config.update(values)
            write_config(bot.MAIN_CFG, MAIN_CONFIG)
        except Exception:
            config.update(previous)
            raise
        if section == "Proxy":
            bot.proxy = route
            bot.account.proxy = route
        else:
            apihelper.proxy = route or None
    _recheck.set()


def _apply(bot, action, data):
    if action == "template":
        return _template(bot, data)
    if action == "proxy":
        return _proxy(bot, data)
    if action == "ping":
        return
    if action in ("flag", "plugin") and type(data["on"]) is not bool:
        raise Rejected("invalid")
    if action == "flag":
        name = data["name"]
        section = FLAGS[name]
        with settings_history.LOCK:
            _check(Path(MAIN_CONFIG), data)
            value = "1" if data["on"] else "0"
            if settings_history.current(bot, section, name) != value:
                settings_history.change(bot, 0, section, name, value)
    elif action == "plugin":
        uid = data["uid"]
        with bot.plugin_activation_lock:
            _check(Path("storage/cache/disabled_plugins.json"), data)
            if uid not in bot.plugins:
                raise Rejected("plugin")
            if bot.plugins[uid].enabled != data["on"]:
                bot.toggle_plugin(uid)
            if bot.plugins[uid].enabled != data["on"]:
                raise Rejected("plugin")
    elif action == "stock":
        _stock(data)
    elif action in ("reply", "delivery"):
        _rule(bot, data, action == "delivery")
    else:
        raise Rejected("invalid")


def _consume(bot, stopping, ready):
    RESULT.unlink(missing_ok=True)
    os.replace(REQUEST, WORK)
    try:
        _local(WORK)
        if WORK.stat().st_size > 24 * 1024 * 1024:
            return
        command = json.loads(WORK.read_bytes())
    finally:
        WORK.unlink(missing_ok=True)
    identifier = command["id"]
    if not re.fullmatch(r"[0-9]+-[0-9]+", identifier):
        return
    error = ""
    try:
        if stopping.is_set() or not 0 < command["deadline"] - time.time() <= 6:
            raise Rejected("live")
        if not ready.is_set() and command["action"] != "proxy":
            raise Rejected("live")
        _apply(bot, command["action"], command["data"])
    except Rejected as exc:
        error = str(exc)
    except OSError:
        error = "disk"
    except Exception:
        error = "config"
    write_state(RESULT, {"id": identifier, "error": error})


def _serve(bot, stopping, ready):
    _local(RUN)
    RUN.mkdir(exist_ok=True)
    path = RUN / "desktop-live.lock"
    _local(path)
    with path.open("a+b") as handle:
        Guard._prepare_lock_byte(handle)
        for stale in (WORK, REQUEST, RESULT):
            stale.unlink(missing_ok=True)
        Guard._lock(handle)
        try:
            while not stopping.wait(0.05):
                try:
                    if REQUEST.is_file():
                        _consume(bot, stopping, ready)
                except (OSError, ValueError, TypeError, KeyError, RecursionError, Rejected):
                    continue
        finally:
            Guard._unlock(handle)


def start(bot, stopping):
    ready = threading.Event()
    threading.Thread(target=_serve, args=(bot, stopping, ready), name="desktop-live", daemon=True).start()
    return ready
