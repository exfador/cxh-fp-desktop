import time
from decimal import Decimal


def report(state, now):
    sales = [r for r in state["records"] if r["side"] == "sale"]
    totals = {}
    pending = []
    for row in sales:
        if row["status"] == "closed":
            unit = row["unit"]
            totals[unit] = totals.get(unit, Decimal(0)) + Decimal(row["price"])
        elif row["status"] == "paid" and now - row["created"] >= 1800:
            pending.append(row["id"])
    stock = {name: len(items) for name, items in state["products"].items()}
    low = [name for name, count in stock.items() if count <= state["threshold"]]
    return {"totals": {key: str(value) for key, value in totals.items()},
            "waiting": pending, "low": low,
            "paid": sum(r["status"] == "paid" for r in sales),
            "closed": sum(r["status"] == "closed" for r in sales)}


def run(state):
    now = int(time.time())
    summary = report(state, now)
    fingerprint = [sorted(summary["waiting"]), sorted(summary["low"])]
    changed = fingerprint != state.get("reported")
    state["lastCheck"] = now
    state["reported"] = fingerprint
    return {"notify": bool(changed and any(fingerprint)),
            "waiting": len(summary["waiting"]), "low": len(summary["low"])}
