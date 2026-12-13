import json
import re
from decimal import Decimal
from urllib.parse import urlsplit

from bs4 import BeautifulSoup
from FunPayAPI.common.utils import parse_currency, parse_funpay_datetime
from FunPayAPI.security.constants import XHR_FORM_HEADERS
from Utils.funpay_time import funpay_now, order_moment


def purchase_page(account, cursor):
    response = account.method(
        "post" if cursor else "get", "orders/",
        dict(XHR_FORM_HEADERS) if cursor else {},
        {"continue": cursor} if cursor else {}, raise_not_200=True,
    )
    return parse_purchases(response.content, bool(cursor))


def parse_purchases(content, more=False):
    page = BeautifulSoup(content.decode("utf-8"), "lxml")
    if not more:
        heading = page.select_one("h1.page-header, h1")
        if not page.select_one(".user-link-name") or not heading:
            raise ValueError("orders unavailable")
        title = heading.get_text(" ", strip=True).casefold()
        if not any(label in title for label in ("покупк", "покупок", "purchase", "my orders", "покупки", "покупці", "придбан")):
            raise ValueError("unexpected page")
    continuation = page.select_one('input[name="continue"]')
    next_key = continuation.get("value", "") if continuation else ""
    rows = []
    now = funpay_now()
    for item in page.select("a.tc-item"):
        order = item.select_one(".tc-order")
        if not order:
            continue
        key = order.get_text(strip=True).lstrip("#").upper()
        if not re.fullmatch(r"[A-Z0-9]{6,12}", key):
            raise ValueError("unexpected order")
        contact = item.select_one(".media-user-name [data-href], .media-user-name [href], .media-user-name")
        name, uid = "", 0
        if contact:
            name = contact.get_text(" ", strip=True)
            href = contact.get("data-href") or contact.get("href") or ""
            match = re.search(r"/users/(\d+)/?", urlsplit(href).path)
            if match:
                uid = int(match[1])
        desc = item.select_one(".order-desc")
        summary = desc.select_one("div:not(.text-muted)") if desc else None
        category = item.select_one(".order-desc .text-muted, .tc-desc .text-muted")
        price, unit = item.select_one(".tc-price").get_text(" ", strip=True).rsplit(maxsplit=1)
        value = Decimal("".join(price.split()).replace(",", "."))
        if not value.is_finite() or not 0 <= value < 10**14:
            raise ValueError("unexpected price")
        date = parse_funpay_datetime(item.select_one(".tc-date-time").get_text(" ", strip=True))
        state = item.get("class", [])
        rows.append({
            "id": key, "status": "REFUNDED" if "warning" in state else "PAID" if "info" in state else "CLOSED",
            "price": format(value, ".2f"), "currency": parse_currency(unit).name,
            "created": order_moment(date, now).isoformat(),
            "vendor": name[:128], "vendorId": uid,
            "description": (summary or desc).get_text(" ", strip=True)[:3500] if desc else "",
            "category": category.get_text(" ", strip=True)[:256] if category else "",
            "portrait": str(item.select_one(".avatar-photo") or "")[:2048],
        })
    if len(rows) > 500 or len(next_key) > 128:
        raise ValueError("unexpected page size")
    return json.dumps({"rows": rows, "next": next_key if rows else ""})


def order_parameters(order):
    result = {}
    for key in ("player", "server", "side"):
        value = getattr(order, key, None)
        value = getattr(value, "name", value)
        if isinstance(value, (str, int)) and str(value).strip():
            result[key] = str(value).strip()[:256]
    fields = []
    for label, value in getattr(order, "lot_params", ()):
        if not isinstance(label, str) or not isinstance(value, (str, int, float)):
            continue
        name, value = label.strip(), str(value).strip()
        if not name or not value or len(name) > 80 or len(value) > 512:
            continue
        if re.search(r"парол|секрет|почт|токен|куки|ключ|код доступа|логин|passw|secret|email|e-mail|token|cookie|login|recovery|api.?key", name, re.I):
            continue
        if value not in result.values() and [name, value] not in fields:
            fields.append([name, value])
        if len(fields) == 40:
            break
    return json.dumps({**result, "fields": fields})


def listings(profile):
    rows = []
    for item in profile.get_lots():
        category = getattr(item, "subcategory", None)
        group = getattr(category, "fullname", "") or getattr(category, "name", "")
        code = str(item.id)
        if not re.fullmatch(r"[a-zA-Z0-9_-]{1,100}", code):
            continue
        rows.append({
            "id": code, "category": str(group)[:200],
            "name": str(item.description or item.server or group or code)[:500],
            "price": format(item.price, ".2f"), "currency": item.currency.name,
            "stock": item.amount, "auto": bool(item.auto),
            "server": str(item.server or "")[:128],
            "currencyLot": getattr(getattr(category, "type", None), "name", "") == "CURRENCY",
        })
    return json.dumps(rows, ensure_ascii=False)
