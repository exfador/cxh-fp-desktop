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


def _apply(bot, action, data):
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


def _consume(bot, stopping):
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
        _apply(bot, command["action"], command["data"])
    except Rejected as exc:
        error = str(exc)
    except OSError:
        error = "disk"
    except Exception:
        error = "config"
    write_state(RESULT, {"id": identifier, "error": error})


def _serve(bot, stopping):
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
                        _consume(bot, stopping)
                except (OSError, ValueError, TypeError, KeyError, RecursionError, Rejected):
                    continue
        finally:
            Guard._unlock(handle)


def start(bot, stopping):
    thread = threading.Thread(target=_serve, args=(bot, stopping), name="desktop-live", daemon=True)
    thread.start()
    return thread
