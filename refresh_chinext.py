"""Refresh the weekly ChiNext PE (TTM) snapshot used by GitHub Pages."""

import json
import math
from datetime import date, datetime
from pathlib import Path
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo


SOURCE_URL = "https://guzhi.suilang.net/i/399006/data.json"
TARGET = Path(__file__).resolve().parent / "data" / "chinext-pe.json"


def week_key(day: str) -> tuple[int, int]:
    year, week, _ = date.fromisoformat(day).isocalendar()
    return year, week


def weekly_pe(source: dict) -> list:
    if source.get("code") != "399006" or source.get("pe_name") != "蛋卷/雪球 PE(TTM)":
        raise ValueError("Unexpected index or PE data source")

    latest_day = source["date"]
    as_of = date.fromisoformat(latest_day)
    today = datetime.now(ZoneInfo("Asia/Shanghai")).date()
    if as_of > today:
        raise ValueError(f"Upstream valuation date {as_of} is in the future")

    rates = dict(source["bond"])
    trading_days = {day for day, _ in source["amount"]}
    weeks = {}
    for day, erp in sorted(source["erp"]):
        if day not in trading_days or day not in rates or day > latest_day:
            continue
        earnings_yield = erp + rates[day]
        if math.isfinite(earnings_yield) and earnings_yield > 0:
            weeks[week_key(day)] = [day, round(100 / earnings_yield, 2)]

    points = list(weeks.values())
    if len(points) < 240 or points[-1][0] != latest_day:
        raise ValueError("Upstream PE data is missing history or the latest observation")
    return points


def main() -> None:
    request = Request(SOURCE_URL, headers={"User-Agent": "InvestLab365 (weekly index valuation)"})
    with urlopen(request, timeout=30) as response:
        points = weekly_pe(json.load(response))

    previous = json.loads(TARGET.read_text(encoding="utf-8")) if TARGET.exists() else []
    if previous:
        if points[-1][0] < previous[-1][0]:
            raise ValueError("Upstream PE data is older than the saved snapshot")
        # Retain weeks that have moved outside the provider's history window.
        older = [point for point in previous if week_key(point[0]) < week_key(points[0][0])]
        points = older + points
    latest_day, latest_pe = points[-1]
    if points == previous:
        print(f"ChiNext PE unchanged: {latest_day}, {latest_pe:.2f}x, {len(points)} weeks")
        return

    contents = "[\n" + ",\n".join("  " + json.dumps(point) for point in points) + "\n]\n"
    pending = TARGET.with_suffix(".tmp")
    pending.write_text(contents, encoding="utf-8")
    pending.replace(TARGET)
    print(f"ChiNext PE updated: {latest_day}, {latest_pe:.2f}x, {len(points)} weeks")


if __name__ == "__main__":
    main()
