"""Save Eastmoney's daily PE (TTM) history for Zhongji Innolight."""

import json
import math
from datetime import date, datetime
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo


SYMBOL = "300308.SZ"
SOURCE_URL = "https://datacenter-web.eastmoney.com/api/data/v1/get"
TARGET = Path(__file__).resolve().parent / "data" / "300308-pe.json"
PAGE_SIZE = 500


def daily_pe() -> list[list]:
    points = {}
    page = 1
    today = datetime.now(ZoneInfo("Asia/Shanghai")).date()
    params = {
        "reportName": "RPT_VALUEANALYSIS_DET",
        "columns": "SECUCODE,TRADE_DATE,PE_TTM",
        "filter": f'(SECUCODE="{SYMBOL}")',
        "pageSize": PAGE_SIZE,
        "sortColumns": "TRADE_DATE",
        "sortTypes": "-1",
        "source": "WEB",
        "client": "WEB",
    }
    while True:
        url = f"{SOURCE_URL}?{urlencode(dict(params, pageNumber=page))}"
        request = Request(url, headers={
            "User-Agent": "Mozilla/5.0",
            "Referer": "https://data.eastmoney.com/",
        })
        with urlopen(request, timeout=25) as response:
            payload = json.load(response)

        if not payload.get("success") or not payload.get("result"):
            raise ValueError("Eastmoney valuation data unavailable")
        result = payload["result"]
        if page == 1:
            total = result["count"]
            pages = result["pages"]
            if not 1 <= pages <= 20 or total < 240:
                raise ValueError("Unexpected Eastmoney valuation history size")
        if result["count"] != total or result["pages"] != pages:
            raise ValueError("Eastmoney history changed during pagination; retry later")

        for row in result["data"]:
            day = date.fromisoformat(row["TRADE_DATE"][:10])
            if row["SECUCODE"] != SYMBOL or day > today or day.isoformat() in points:
                raise ValueError("Unexpected security, future date or repeated date")
            value = row["PE_TTM"]
            points[day.isoformat()] = value if value is not None and math.isfinite(value) and value > 0 else None
        if page == pages:
            break
        page += 1

    if len(points) != total or not any(value is not None for value in points.values()):
        raise ValueError("Eastmoney valuation history is incomplete")
    return [[day, points[day]] for day in sorted(points)]


def main() -> None:
    points = daily_pe()
    previous = json.loads(TARGET.read_text(encoding="utf-8")) if TARGET.exists() else []
    if previous:
        if points[-1][0] < previous[-1][0]:
            raise ValueError("Eastmoney history is older than the saved snapshot")
        older = [point for point in previous if point[0] < points[0][0]]
        points = older + points
    if points == previous:
        print(f"{SYMBOL} PE unchanged: {points[-1][0]}, {len(points)} trading days")
        return

    contents = "[\n" + ",\n".join("  " + json.dumps(point) for point in points) + "\n]\n"
    pending = TARGET.with_suffix(".tmp")
    pending.write_text(contents, encoding="utf-8")
    pending.replace(TARGET)
    print(f"{SYMBOL} PE updated: {points[-1][0]}, {len(points)} trading days")


if __name__ == "__main__":
    main()
