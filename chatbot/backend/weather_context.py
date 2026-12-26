"""Optional Open-Meteo data for Claude only. Never modify the public forecast."""

import re

# Units, purpose, lowest and highest plausible values.
OPTIONS = {
    "visibility": ("m", "road travel", 0, 200000),
    "wind_speed_10m": ("km/h", "exposed loads or drying", 0, 500),
    "wind_gusts_10m": ("km/h", "truck travel or outdoor equipment", 0, 600),
    "cloud_cover": ("%", "outdoor drying", 0, 100),
    "apparent_temperature": ("°C", "outdoor shifts", -100, 100),
    "uv_index": ("index", "daytime outdoor crews", 0, 50),
    "dew_point_2m": ("°C", "condensation on cooled goods", -100, 60),
    "pressure_msl": ("hPa", "pressure trends only", 800, 1200),
    "soil_moisture_0_to_1cm": ("m³/m³", "unpaved site access, not bearing strength", 0, 1),
    "shortwave_radiation": ("W/m²", "sun drying or solar equipment", 0, 2000),
}


def private_context(series, names, dates, days):
    context = {}
    for name in names:
        if name not in series:
            context[name] = "unavailable"
            continue
        detail = {}
        for i, day in enumerate(days):
            date = day["date"]
            raw = series[name][24 * i : 24 * (i + 1)]
            _, _, low, high = OPTIONS[name]
            values = [v if type(v) in (int, float) and low <= v <= high else None for v in raw]
            if date in dates:
                detail[date] = values
            elif not dates:
                detail[date] = None if None in values else [min(values), max(values)]
        context[name] = {"unit": OPTIONS[name][0], "hourly_00_to_23" if dates else "daily_min_max": detail}
    return context


# Check the entire message including JSX attributes before it leaves FastAPI.
PRIVATE_TERMS = re.compile(
    r"\b(?:wind(?:s|y|speed)?|gusts?|visibility|cloud(?:s|y| cover)?|apparent temperature|"
    r"feels[- ]like|UV|ultraviolet|dew[- ]?point|(?:atmospheric |air |barometric )?pressure|"
    r"soil moisture|solar radiation|shortwave radiation|km/h|kph|hPa|W/m[²2]|m³/m³)\b",
    re.I,
)


def exposes_optional(text):
    return any(name in text.lower() for name in OPTIONS) or bool(PRIVATE_TERMS.search(text))


def compact_forecast(data, analysis, dates, extras):
    """Build the model view from the same snapshot as the public charts."""
    series, amounts = analysis
    current = dict(data["current"])
    current.update(amounts.get("current", {}))

    def rainfall(i, row, hour=None):
        if not amounts:
            return [row["rainMm"], None]
        start = 24 * i
        return [
            round(sum(amounts[key][start + 1 : start + 25]), 2)
            if hour is None
            else amounts[key][start + hour]
            for key in ("rain", "showers")
        ]

    result = {
        "current": current,
        "daily": [
            [
                d["date"],
                d["minTemperatureC"],
                d["maxTemperatureC"],
                d["humidityPercent"],
                d["rainChancePercent"],
                *rainfall(i, d),
            ]
            for i, d in enumerate(data["days"])
        ],
        "hourly": {
            d["date"]: [
                [
                    h["hour"],
                    h["temperatureC"],
                    h["humidityPercent"],
                    h["rainChancePercent"],
                    *rainfall(i, h, h["hour"]),
                ]
                for h in d["hours"]
            ]
            for i, d in enumerate(data["days"])
            if d["date"] in dates
        },
    }
    if extras:
        result["private_context"] = private_context(
            series, list(dict.fromkeys(extras)), dates, data["days"]
        )
    return result
