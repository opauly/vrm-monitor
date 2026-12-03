"""Tonight / tomorrow forecast for one site, from weather plus the site's own history.

Pure functions — weather rows, history and the current state in, a plain dict
out; no network, database or clock of their own (`now` is passed in, as LOCAL
naive time in the site's timezone, the same convention Open-Meteo's hourly rows
use). `victron/open_meteo.py` fetches the weather; `vrm_api/forecast_service.py`
gathers the inputs and caches the result.

How the numbers are made
  * SOLAR. A site's output follows the sunlight reaching it. From the last two
    weeks we measure how many kWh THIS site made per kWh/m² of sunlight (its
    "response", `k`) — which folds in panel size, tilt, shading, dirt and
    inverter limits without having to know any of them — and apply it to the
    forecast sunlight. The spread of that ratio across days gives the range.
    With too little history, a rough `kWp x 0.75` stands in.
  * LOAD. The site's usual hour-of-day usage (a week's average, from VRM).
  * BATTERY. Stepped hour by hour: stored energy plus solar, minus usual load,
    capped at full. That gives how long the battery would carry the usual load
    from now with no grid ("backup"), where it will stand at sunrise, and whether
    it fills tomorrow.
  * GRID-TIED. While the grid is up, a grid-tied battery only gives down to its
    reserve (the GX's minimum SOC, or the site's own reserve) and the grid carries
    the rest, so a night or a dull day never "runs it out". For those sites the
    backup figure is a what-if ("if the grid fails now"), never a warning, and the
    battery is stepped with that reserve as its floor. Only an off-grid home, or a
    grid-tied one whose grid is out right now, is told its battery may not last.

Everything is an ESTIMATE and is labelled as such where it is shown.
"""
from __future__ import annotations

from datetime import datetime, timedelta
from statistics import median

MIN_CALIBRATION_DAYS = 5
MIN_GHI_KWH_M2 = 1.0          # ignore days too dark to calibrate against
FALLBACK_PERFORMANCE = 0.75   # kWh per kWp per kWh/m² when there is no history yet
FULL_PCT = 98.0
STORM_CODES = {95, 96, 99}
STORM_SOC_LOW_PCT = 60.0             # a battery expected below this when a storm starts is worth a word (grid-tied)
STORM_SOC_LOW_OFF_GRID_PCT = 70.0    # off-grid, the battery is all there is when the sun goes


def _dt(value) -> datetime | None:
    if isinstance(value, datetime):
        return value
    if isinstance(value, str) and value:
        try:
            return datetime.fromisoformat(value)
        except ValueError:
            return None
    return None


def _r(value, digits: int = 1):
    return None if value is None else round(float(value), digits)


def _quantile(values: list[float], q: float) -> float:
    ordered = sorted(values)
    pos = (len(ordered) - 1) * q
    lo, hi = int(pos), min(int(pos) + 1, len(ordered) - 1)
    return ordered[lo] + (ordered[hi] - ordered[lo]) * (pos - lo)


# ── weather by day ───────────────────────────────────────────────────────────

def daily_weather(weather: dict) -> dict[str, dict]:
    """Per local date: sunlight total (kWh/m²), daytime cloud, max temp, rain, storm flag."""
    sun = {d["date"]: (_dt(d.get("sunrise")), _dt(d.get("sunset"))) for d in weather.get("daily", [])}
    days: dict[str, dict] = {}
    for row in weather.get("hourly", []):
        t = _dt(row["time"])
        if t is None:
            continue
        day = days.setdefault(t.date().isoformat(), {"ghi_wh": 0.0, "ghi_hours": 0, "cloud": [], "temp": [], "rain_prob": [], "rain_mm": 0.0, "storm": False})
        if row.get("ghi") is not None:
            day["ghi_wh"] += row["ghi"]
            day["ghi_hours"] += 1
        rise, sset = sun.get(t.date().isoformat(), (None, None))
        if row.get("cloud") is not None and (rise is None or sset is None or rise <= t <= sset):
            day["cloud"].append(row["cloud"])
        if row.get("temp") is not None:
            day["temp"].append(row["temp"])
        if row.get("rain_prob") is not None:
            day["rain_prob"].append(row["rain_prob"])
        day["rain_mm"] += row.get("rain_mm") or 0.0
        if row.get("code") in STORM_CODES:
            day["storm"] = True
    out = {}
    for date, d in days.items():
        out[date] = {
            "ghi_kwh_m2": _r(d["ghi_wh"] / 1000, 2) if d["ghi_hours"] >= 20 else None,   # a partial day's total is not a day's total
            "cloud_pct": _r(sum(d["cloud"]) / len(d["cloud"]), 0) if d["cloud"] else None,
            "temp_max_c": _r(max(d["temp"]), 0) if d["temp"] else None,
            "rain_prob_pct": _r(max(d["rain_prob"]), 0) if d["rain_prob"] else None,
            "rain_mm": _r(d["rain_mm"]), "storm": d["storm"],
        }
    return out


def storm_ahead(weather: dict, now: datetime) -> bool:
    """A thunderstorm hour between now and the end of tomorrow (a storm that has
    already passed is not advice)."""
    end = datetime.combine(now.date() + timedelta(days=2), datetime.min.time())
    return any(r.get("code") in STORM_CODES and (t := _dt(r["time"])) is not None and now <= t < end for r in weather.get("hourly", []))


def storm_windows(weather: dict, now: datetime) -> list[dict]:
    """When the thunderstorm hours fall, from now to the end of tomorrow: `[{day: "today"|"tomorrow", from: "15:00",
    to: "18:00"}]`, one entry per run of consecutive hours. `to` is the end of the last stormy hour."""
    first = now.replace(minute=0, second=0, microsecond=0)
    tomorrow = (now.date() + timedelta(days=1))
    end = datetime.combine(now.date() + timedelta(days=2), datetime.min.time())
    hours = sorted(t for r in weather.get("hourly", []) if r.get("code") in STORM_CODES and (t := _dt(r["time"])) is not None and first <= t < end)
    runs: list[list[datetime]] = []
    for t in hours:
        if runs and t - runs[-1][-1] == timedelta(hours=1) and t.date() == runs[-1][-1].date():
            runs[-1].append(t)
        else:
            runs.append([t])
    return [{"day": "tomorrow" if run[0].date() == tomorrow else "today", "from": run[0].strftime("%H:00"),
             "to": (run[-1] + timedelta(hours=1)).strftime("%H:00") if run[-1].hour < 23 else "24:00"} for run in runs]


def sky(day: dict) -> str:
    """One word for the day: storm | rain | cloudy | partly | sunny."""
    if day.get("storm"):
        return "storm"
    if (day.get("rain_prob_pct") or 0) >= 60 or (day.get("rain_mm") or 0) >= 5:
        return "rain"
    cloud = day.get("cloud_pct")
    if cloud is None:
        return "partly"
    return "cloudy" if cloud >= 70 else "partly" if cloud >= 30 else "sunny"


# ── solar response ───────────────────────────────────────────────────────────

def calibrate(history: list[dict], day_weather: dict[str, dict], *, today: str, pv_kwp: float | None, capped: bool = False) -> dict:
    """`{k, low, high, days, source}`: kWh made per kWh/m² of sunlight, and its spread.
    `capped`: the site may not export everything, so a day whose battery filled was held back and says nothing about
    what the panels can do; only the days whose battery did not fill calibrate it."""
    ratios, all_ratios, produced = [], [], []
    for row in history:
        date, pv = str(row.get("date")), row.get("pv_kwh")
        if date >= today or pv is None or pv <= 0.2:
            continue
        produced.append(float(pv))
        ghi = (day_weather.get(date) or {}).get("ghi_kwh_m2")
        if not ghi or ghi < MIN_GHI_KWH_M2:
            continue
        all_ratios.append(float(pv) / ghi)
        held_back = row.get("battery_reached_float") is True or (row.get("max_soc") is not None and float(row["max_soc"]) >= FULL_PCT)
        if not (capped and held_back):
            ratios.append(float(pv) / ghi)
    if capped and len(ratios) < MIN_CALIBRATION_DAYS and not pv_kwp:
        ratios = all_ratios        # no size to fall back on: the held-back days still beat nothing (they read low, never high)
    typical = _r(median(produced[-14:]), 1) if produced else None
    if len(ratios) >= MIN_CALIBRATION_DAYS:
        k = median(ratios)
        return {"k": k, "low": _quantile(ratios, 0.25), "high": _quantile(ratios, 0.75), "days": len(ratios), "source": "history", "typical_pv_kwh": typical}
    if pv_kwp:
        k = pv_kwp * FALLBACK_PERFORMANCE
        return {"k": k, "low": k * 0.75, "high": k * 1.15, "days": len(ratios), "source": "size", "typical_pv_kwh": typical}
    return {"k": None, "low": None, "high": None, "days": len(ratios), "source": None, "typical_pv_kwh": typical}


# ── battery ──────────────────────────────────────────────────────────────────

def _hour_steps(start: datetime, end: datetime):
    """(hour_start, fraction_of_hour_inside_[start,end]) for each hour touched."""
    t = start.replace(minute=0, second=0, microsecond=0)
    while t < end:
        nxt = t + timedelta(hours=1)
        lo, hi = max(t, start), min(nxt, end)
        frac = (hi - lo).total_seconds() / 3600
        if frac > 0:
            yield t, frac
        t = nxt


def _ghi_by_hour(weather: dict) -> dict[str, float]:
    return {r["time"][:13]: r["ghi"] for r in weather.get("hourly", []) if r.get("ghi") is not None}


BEST_WINDOW_SHARE = 0.75       # the sunniest hours: at least this share of the day's peak sunlight


def storm_soc_floor(system_type: str | None) -> float:
    return STORM_SOC_LOW_OFF_GRID_PCT if system_type == "off_grid" else STORM_SOC_LOW_PCT


def expected_soc_at_storm(storm_battery: list | None, window: dict | None) -> float | None:
    """Where the forecast expects the battery to stand when `window` (a storm window) starts, or None without that projection.
    The one reading both the push notices and the daily AI summary use, so they never disagree about a storm."""
    for p in storm_battery or []:
        if window and p.get("day") == window.get("day") and p.get("from") == window.get("from") and isinstance(p.get("soc_pct"), (int, float)):
            return round(p["soc_pct"])
    return None


def best_window(ghi: dict[str, float], date: str) -> dict | None:
    """The stretch of `date` with the most sun, from the weather's own hourly sunlight: `{"from": "10:00", "to": "14:00"}`.
    The hours within BEST_WINDOW_SHARE of the day's peak, first to last. None without a usable day."""
    hours = {int(k[11:13]): v for k, v in ghi.items() if k.startswith(date) and v is not None}
    peak = max(hours.values(), default=0)
    if peak <= 0:
        return None
    sunny = [h for h, v in hours.items() if v >= BEST_WINDOW_SHARE * peak]
    return {"from": f"{min(sunny):02d}:00", "to": f"{max(sunny) + 1:02d}:00"}


def simulate(*, start: datetime, end: datetime, energy_kwh: float, capacity_kwh: float, k: float | None,
             ghi: dict[str, float], load_w: list[float], floor_kwh: float = 0.0) -> dict:
    """Step the battery from `start` to `end`. Returns the energy at the end and when it
    emptied / filled, if it did. `floor_kwh` = the reserve the grid holds it at (grid-tied,
    grid up): below it the grid carries the load and the battery is never "empty"."""
    energy, empty_at, full_at, peak = energy_kwh, None, None, energy_kwh
    for hour, frac in _hour_steps(start, end):
        sun_wh = ghi.get(hour.strftime("%Y-%m-%dT%H"), 0.0)
        pv = (k * sun_wh / 1000 * frac) if k else 0.0
        use = load_w[hour.hour] / 1000 * frac
        before = energy
        energy = min(energy + pv - use, capacity_kwh)
        if floor_kwh > 0 and energy < floor_kwh:
            energy = max(energy, min(before, floor_kwh))   # the grid takes over at the reserve
        peak = max(peak, energy)
        if energy <= 0:
            if empty_at is None:
                drain = use - pv
                spent = hour + timedelta(hours=frac * (before / drain if drain > 0 else 1))
                empty_at = min(spent, hour + timedelta(hours=frac))
            energy = 0.0
        if full_at is None and energy >= capacity_kwh * FULL_PCT / 100:
            full_at = hour + timedelta(hours=frac)
    return {"energy_kwh": energy, "empty_at": empty_at, "full_at": full_at, "peak_kwh": peak}


def usable_solar(*, start: datetime, end: datetime, energy_kwh: float, capacity_kwh: float, k: float, ghi: dict[str, float],
                 load_w: list[float], export_limit_w: float) -> float:
    """The solar a site that may export at most `export_limit_w` can actually use between `start` and `end`: what the
    loads take, what fits in the battery, and what may go to the grid. The rest is held back by the inverter."""
    energy, used = energy_kwh, 0.0
    for hour, frac in _hour_steps(start, end):
        pv = k * ghi.get(hour.strftime("%Y-%m-%dT%H"), 0.0) / 1000 * frac
        use = load_w[hour.hour] / 1000 * frac
        to_load = min(pv, use)
        surplus = pv - to_load
        to_battery = min(surplus, max(capacity_kwh - energy, 0.0))
        to_grid = min(surplus - to_battery, export_limit_w / 1000 * frac)
        used += to_load + to_battery + to_grid
        energy = min(max(energy + pv - use, 0.0), capacity_kwh)
    return used


def _sun_before(ghi: dict[str, float], k: float, day_start: datetime, now: datetime) -> float:
    return sum(k * ghi.get(h.strftime("%Y-%m-%dT%H"), 0.0) / 1000 * f for h, f in _hour_steps(day_start, now))


def usually_fills(history: list[dict], *, today: str) -> bool:
    """Has this site's battery regularly reached a full charge lately? (>= half of the
    last 14 recorded days, with at least 5 of them recorded.)"""
    flags = [r.get("battery_reached_float") for r in sorted(history, key=lambda r: str(r.get("date")))
             if str(r.get("date")) < today and r.get("battery_reached_float") is not None][-14:]
    return len(flags) >= 5 and sum(1 for f in flags if f) / len(flags) >= 0.5


# ── the forecast ─────────────────────────────────────────────────────────────

def build_forecast(*, weather: dict, now: datetime, pv_history: list[dict], load_profile_w: list[float] | None,
                   soc_pct: float | None, battery_kwh: float | None, pv_kwp: float | None, system_type: str | None,
                   export_limit_w: float | None = None, reserve_pct: float | None = None, grid_out: bool = False) -> dict:
    """`now` = local naive time at the site. `load_profile_w` = 24 usual-hour load figures (W).
    `reserve_pct` = the level a grid-tied battery is held at while the grid is up (None = not known: no floor);
    `grid_out` = a grid-tied site's grid is out right now (it then runs on its battery, like an off-grid home).
    `export_limit_w` = the most this site may send to the grid (0 = none; None = no limit or not known, see
    `export_policy`). With a limit, the solar figures are what the site can use, not what the sun could give."""
    today = now.date().isoformat()
    tomorrow = (now.date() + timedelta(days=1)).isoformat()
    day_weather = daily_weather(weather)
    if system_type == "off_grid":
        export_limit_w = 0.0
    capped = export_limit_w is not None
    calib = calibrate(pv_history, day_weather, today=today, pv_kwp=pv_kwp, capped=capped)
    k = calib["k"]
    ghi = _ghi_by_hour(weather)
    typical = calib.get("typical_pv_kwh")

    def solar_for(date: str) -> dict | None:
        total = (day_weather.get(date) or {}).get("ghi_kwh_m2")
        if k is None or total is None:
            return None
        pv = k * total
        pct = round((pv / typical - 1) * 100) if typical else None
        return {"kwh": _r(pv), "low_kwh": _r(calib["low"] * total), "high_kwh": _r(calib["high"] * total), "vs_typical_pct": pct}

    def day_card(date: str) -> dict:
        w = day_weather.get(date) or {}
        return {"date": date, "sky": sky(w) if w else None, "cloud_pct": w.get("cloud_pct"), "temp_max_c": w.get("temp_max_c"),
                "rain_prob_pct": w.get("rain_prob_pct"), "storm": bool(w.get("storm")), "solar": solar_for(date),
                "best_window": best_window(ghi, date)}

    storm = storm_ahead(weather, now)
    result: dict = {
        "generated_for": now.isoformat(timespec="minutes"),
        "calibration": {"source": calib["source"], "days": calib["days"], "typical_pv_kwh": typical},
        "tomorrow": day_card(tomorrow), "today": day_card(today),
        "storm_ahead": storm, "storm_windows": storm_windows(weather, now) if storm else [], "backup": None, "tomorrow_battery": None, "storm_battery": [], "advice": [],
    }

    # Battery: only with a battery, a state of charge and a usual-load profile.
    has_battery = bool(battery_kwh) and system_type != "grid_zero"
    # Only an off-grid home, or a grid-tied one with its grid out now, depends on the battery tonight.
    on_battery = system_type == "off_grid" or grid_out
    result["backup_scenario"] = "now" if on_battery else "if_grid_fails"
    if has_battery and soc_pct is not None and load_profile_w and len(load_profile_w) == 24:
        capacity = float(battery_kwh)
        energy0 = max(min(soc_pct, 100.0), 0.0) / 100 * capacity
        reserve = max(min(float(reserve_pct), 100.0), 0.0) if reserve_pct is not None and not on_battery else 0.0
        floor = reserve / 100 * capacity
        sunrise = next((_dt(d["sunrise"]) for d in weather.get("daily", []) if _dt(d.get("sunrise")) and _dt(d["sunrise"]) > now), None)
        if k is not None:
            # Where the battery is expected to stand when each storm starts: today's sun will have topped up a battery that is low at
            # 7 a.m., so what is worth saying about a storm is the level it will meet, not the level of this minute.
            for w in result["storm_windows"]:
                start = datetime.combine(now.date() + timedelta(days=1 if w["day"] == "tomorrow" else 0), datetime.min.time()) + timedelta(hours=int(w["from"][:2]))
                if start > now:
                    sim = simulate(start=now, end=start, energy_kwh=energy0, capacity_kwh=capacity, k=k, ghi=ghi, load_w=load_profile_w, floor_kwh=floor)
                    result["storm_battery"].append({"day": w["day"], "from": w["from"], "soc_pct": _r(sim["energy_kwh"] / capacity * 100, 0)})
        if sunrise is not None:
            night = simulate(start=now, end=sunrise, energy_kwh=energy0, capacity_kwh=capacity, k=k, ghi=ghi, load_w=load_profile_w)
            result["backup"] = {
                "until_sunrise": sunrise.isoformat(timespec="minutes"),
                "reaches_sunrise": night["empty_at"] is None,
                "empty_at": night["empty_at"].isoformat(timespec="minutes") if night["empty_at"] else None,
                "hours": _r(((night["empty_at"] or sunrise) - now).total_seconds() / 3600),
                "soc_at_sunrise_pct": _r(night["energy_kwh"] / capacity * 100, 0),
            }
            # The night as it will really go: on a grid-tied site the grid holds the battery at its reserve.
            usual = night if floor <= 0 else simulate(start=now, end=sunrise, energy_kwh=energy0, capacity_kwh=capacity, k=k, ghi=ghi,
                                                      load_w=load_profile_w, floor_kwh=floor)
            result["soc_at_sunrise_pct"] = _r(usual["energy_kwh"] / capacity * 100, 0)
            sunset = next((_dt(d["sunset"]) for d in weather.get("daily", []) if _dt(d.get("sunset")) and _dt(d["sunset"]) > sunrise), None)
            if sunset is not None and k is not None and reserve < FULL_PCT:   # a battery held full by its reserve has nothing to say tomorrow
                day_sim = simulate(start=sunrise, end=sunset, energy_kwh=usual["energy_kwh"], capacity_kwh=capacity, k=k, ghi=ghi,
                                   load_w=load_profile_w, floor_kwh=floor)
                result["tomorrow_battery"] = {
                    "full_by": day_sim["full_at"].isoformat(timespec="minutes") if day_sim["full_at"] else None,
                    "peak_pct": _r(day_sim["peak_kwh"] / capacity * 100, 0),
                    "soc_at_sunset_pct": _r(day_sim["energy_kwh"] / capacity * 100, 0),
                    # "May only reach X%" assumes no grid help, so it only means something for a
                    # home with no grid, or one whose battery normally does fill. On a grid-tied site
                    # that never fills (its usual load outweighs its solar) it would be a false alarm.
                    "show_peak": system_type == "off_grid" or usually_fills(pv_history, today=today),
                }

    # Export capped: the sun's figure becomes what the site can use (loads + battery room + allowed export), hour by hour.
    if capped and k is not None and load_profile_w and len(load_profile_w) == 24:
        capacity = float(battery_kwh) if battery_kwh and system_type != "grid_zero" else 0.0
        energy_now = max(min(soc_pct if soc_pct is not None else 50.0, 100.0), 0.0) / 100 * capacity
        def daylight(date: str):
            d = next((x for x in weather.get("daily", []) if str(x.get("sunrise", ""))[:10] == date), None)
            return (_dt(d["sunrise"]), _dt(d["sunset"])) if d and _dt(d.get("sunrise")) and _dt(d.get("sunset")) else (None, None)

        def cap_card(card: dict, start: datetime, end: datetime, energy: float, before: float) -> None:
            solar = card.get("solar")
            if not solar:
                return
            def used(kk):
                return before * (kk / k) + usable_solar(start=start, end=end, energy_kwh=energy, capacity_kwh=capacity, k=kk, ghi=ghi,
                                                        load_w=load_profile_w, export_limit_w=float(export_limit_w))
            kwh, low, high = used(k), used(calib["low"]), used(calib["high"])
            card["solar"] = {**solar, "potential_kwh": solar["kwh"], "kwh": _r(min(kwh, solar["kwh"])),
                             "low_kwh": _r(min(low, solar["low_kwh"])), "high_kwh": _r(min(high, solar["high_kwh"])), "capped": True,
                             "export_limit_w": export_limit_w,
                             "vs_typical_pct": round((min(kwh, solar["kwh"]) / typical - 1) * 100) if typical else None}

        rise, sset = daylight(today)
        if rise and sset:
            start = min(max(now, rise), sset)
            cap_card(result["today"], start, sset, energy_now, _sun_before(ghi, k, rise, start))
        rise2, sset2 = daylight(tomorrow)
        if rise2 and sset2:
            # The battery at tomorrow's sunrise: the night simulation's figure when there was one.
            night_end = result.get("soc_at_sunrise_pct")
            energy_rise = (night_end / 100 * capacity) if night_end is not None else energy_now
            cap_card(result["tomorrow"], rise2, sset2, energy_rise, 0.0)
    result["export"] = {"capped": capped, "limit_w": export_limit_w}

    result["advice"] = advice(result, typical=typical, system_type=system_type)
    return result


def advice(result: dict, *, typical: float | None, system_type: str | None = None) -> list[dict]:
    out: list[dict] = []
    if result.get("storm_ahead"):
        out.append({"code": "storm", "params": {}})          # a heads-up on its own
        first = (result.get("storm_windows") or [None])[0]
        expected = expected_soc_at_storm(result.get("storm_battery"), first)
        if expected is not None and expected < storm_soc_floor(system_type):
            # ...and a word about the battery only when it is still expected to be low as the storm starts.
            out.append({"code": "storm_low_off_grid" if system_type == "off_grid" else "storm_low", "params": {"soc": round(expected)}})
    backup = result.get("backup")
    if backup and not backup["reaches_sunrise"] and result.get("backup_scenario") == "now":   # a what-if is not advice
        out.append({"code": "backup_short", "params": {"hours": backup["hours"]}})
    solar = result["tomorrow"].get("solar")
    if solar and typical and typical >= 2:
        if solar["kwh"] <= 0.6 * typical:
            out.append({"code": "low_solar_tomorrow", "params": {"kwh": solar["kwh"], "typical": typical}})
        elif solar["kwh"] >= 1.15 * typical and solar["kwh"] >= typical + 2:
            out.append({"code": "high_solar_tomorrow", "params": {"kwh": solar["kwh"], "typical": typical}})
    # Only a DULL day is news: a site whose usual load outweighs its solar never fills
    # the battery on any day, and saying so every morning would just be noise.
    tb = result.get("tomorrow_battery")
    if tb and tb.get("show_peak") and tb["peak_pct"] < 95 and solar and (solar.get("vs_typical_pct") or 0) <= -20:
        out.append({"code": "battery_wont_fill", "params": {"peak_pct": tb["peak_pct"]}})
    return out
