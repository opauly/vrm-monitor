"""Tells customers about the alerts that `alerts_service` has opened and resolved.

Runs at the end of a refresh sweep (after the alert pass) over two independent
channels, each with its own switch:

  EMAIL — at most ONE email per customer per run: new alerts first, then
  anything that is back to normal. `ALERTS_EMAIL`:
    off   (default) send nothing
    test  send everything to `ALERTS_EMAIL_TEST_TO` instead of the customer,
          subject prefixed "[TEST → real address]" — to see real emails before
          any customer does. Still marks alerts as notified.
    on    send to the customer (`contact_email`, else the login email)

  PUSH — a phone/browser notification to every device the customer opted in
  (`ALERTS_PUSH=on`, see `alerts_push.py`). Up to three separate notifications
  per run, collapsing into one summary beyond that. The internal-fleet accounts
  (ALERTS_FORCE_CUSTOMER_IDS, which have no login) notify the ADMIN's devices.

A customer's per-alert-type settings (`vrm.alert_preferences`: email / push)
choose which channel each alert uses. An alert is "handled" once ANY channel
that applies has delivered it.

Rows are chosen by two columns on `vrm.alerts`: `notified_at IS NULL` on an
open alert means "owes an opened notice", and `resolved_notified_at IS NULL`
on a resolved alert that WAS notified means "owes a back-to-normal notice".

Guards, because this is the first code that can message customers:

  * Backlog: an alert whose underlying event began more than MAX_NOTIFY_AGE
    ago (for a site that went silent, when its data stopped — not when we
    first noticed) when emailing is first switched on, or after downtime, is stamped as handled
    WITHOUT sending, so nobody gets a surprise email about a months-old
    offline site. Both stamps are set, so no "back to normal" notice follows
    for something that was never announced.
  * Cooldown: an alert that reopens within COOLDOWN of the last notice for
    the same site and kind is suppressed the same way — a reading that flaps
    around a threshold cannot produce an email every 15 minutes.
  * Claim before send: rows are claimed with a conditional UPDATE
    (`... WHERE notified_at IS NULL`) and released if the send fails, so two
    overlapping sweeps cannot send the same notice twice.

Best-effort from the sweep's point of view; the caller catches everything.
"""
from __future__ import annotations

import logging
import os
import re
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from database.supabase_client import get_client
from victron import alerts as rules
from victron import devices
from victron import email_i18n
from victron.mailer import MailerError
from victron.mailer import send as mailer_send
from victron.vrm_series import DEFAULT_TZ_NAME
from vrm_api import alert_routing, alerts_push
from vrm_api.alerts_service import forced_customer_ids, load_preferences

logger = logging.getLogger("vrm_api.alerts_delivery")

MAX_NOTIFY_AGE = timedelta(hours=6)
COOLDOWN = timedelta(hours=2)
_MODES = ("off", "test", "on")
_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def email_mode() -> str:
    mode = os.environ.get("ALERTS_EMAIL", "off").strip().lower()
    return mode if mode in _MODES else "off"


def _t(name: str):
    return get_client().schema("vrm").table(name)


def _parse(value) -> datetime | None:
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    if isinstance(value, str) and value:
        try:
            parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
        except ValueError:
            return None
        return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)
    return None


def _local(value, tz_name: str | None) -> str:
    moment = _parse(value)
    if moment is None:
        return "—"
    try:
        zone = ZoneInfo(tz_name or DEFAULT_TZ_NAME)
    except ZoneInfoNotFoundError:
        zone = ZoneInfo(DEFAULT_TZ_NAME)
    return moment.astimezone(zone).strftime("%Y-%m-%d %H:%M")


def _fill(template: str, **values) -> str:
    for key, value in values.items():
        template = template.replace("{" + key + "}", str(value))
    return template


def _event_time(alert: dict, now: datetime) -> datetime:
    """When the underlying event actually began, for the backlog check.

    An alert row's `opened_at` is when OUR engine first saw the condition, which
    for something already long-standing (a site that has been silent for 77
    days, the first time alerts are switched on) is "just now" — so measuring
    the backlog from it would let a months-old offline site through as news.
    A site-offline alert knows better: `detail.last_seen` is when data stopped.
    """
    if alert.get("kind") == rules.SITE_OFFLINE:
        seen = _parse((alert.get("detail") or {}).get("last_seen"))
        if seen is not None:
            return seen
    return _parse(alert.get("opened_at")) or now


def link_path(alert: dict, *, admin: bool) -> str:
    """Where tapping an alert should land. The internal-fleet accounts have no
    login of their own: their alerts are read by the ADMIN, whose session has no
    /app pages (they bounce to the Customers tab), so those link into /admin."""
    if alert["kind"] == rules.VRM_LINK_BROKEN:
        return "/admin/vrm-fleet" if admin else "/app/sites"
    # "#alerts" opens the site page on its alert history, where this alert is listed.
    if admin:
        return f"/admin/fleet/{alert.get('site_id')}#alerts"
    return f"/app/dashboard/{alert.get('site_id')}#alerts"


def describe(alert: dict, *, resolved: bool, site_name: str, tz_name: str | None,
             strings: dict, site_url: str | None, admin: bool = False) -> dict:
    """One alert as a card for the email template."""
    t = strings
    kind, detail = alert["kind"], alert.get("detail") or {}
    base = (site_url or "").rstrip("/")
    link_target = link_path(alert, admin=admin)
    url = f"{base}{link_target}" if base else None
    button = t["alert_reconnect"] if kind == rules.VRM_LINK_BROKEN else t["alert_view_site"]

    # An outage that only this system saw (its neighbours on the same property kept their grid) is worded as that, not as the utility's.
    local = kind == rules.GRID_OUTAGE and detail.get("scope") == "site_only"
    if resolved:
        stem = "alert_grid_outage_local" if local else f"alert_{kind}"
        return {"title": _fill(t[f"{stem}_resolved"], site=site_name), "body": "", "severity": "ok",
                "severity_label": "", "url": url, "path": link_target, "button_label": button, "site": site_name,
                "push_title": t.get(f"{stem}_push_resolved") or _fill(t[f"{stem}_resolved"], site=site_name)}

    severity = alert.get("severity") or rules.WARNING
    title_key, body_key = f"alert_{kind}_title", f"alert_{kind}_body"
    values: dict = {"site": site_name}
    if kind == rules.SITE_OFFLINE:
        values.update(since=_local(detail.get("last_seen"), tz_name), minutes=detail.get("minutes_silent", "—"))
    elif kind == rules.GRID_OUTAGE:
        soc = detail.get("soc_pct")
        values["soc_phrase"] = _fill(t["alert_grid_outage_soc_phrase"], soc=round(soc)) if isinstance(soc, (int, float)) else ""
        values.update(n=detail.get("neighbors", ""), group=detail.get("group") or t["alert_group_fallback"])
        if local:
            title_key, body_key = "alert_grid_outage_local_title", "alert_grid_outage_local_body"
        elif detail.get("scope") == "shared":
            body_key = "alert_grid_outage_shared_body"
    elif kind == rules.LOW_BATTERY:
        soc = detail.get("soc_pct")
        values["soc"] = round(soc) if isinstance(soc, (int, float)) else "—"
        if severity == rules.CRITICAL:
            title_key, body_key = "alert_low_battery_critical_title", "alert_low_battery_critical_body"
    elif kind == rules.SYSTEM_ALARM:
        names = [t.get(f"alert_alarm_{k}", k) for k in detail.get("alarms", [])]
        values["alarms"] = ", ".join(names) or "—"
        log = detail.get("overload_log")
        if isinstance(log, dict) and detail.get("alarms") == ["overload"]:
            # Raised from Victron's own log: say when it happened and for how long, not "active".
            seconds, count = log.get("seconds"), log.get("count") or 1
            values.update(
                time=_local(log.get("at"), tz_name)[-5:],
                lasted=_fill(t["alert_system_alarm_overload_lasted"], seconds=seconds) if isinstance(seconds, int) else "",
                repeats=_fill(t["alert_system_alarm_overload_repeats"], count=count) if count > 1 else "")
            body_key = "alert_system_alarm_overload_body"
    elif kind == rules.DEVICE_FAULT:
        values["devices"] = devices.describe_devices(t, detail)
    elif kind == rules.GENERATOR_USE:
        soc = detail.get("soc_pct")
        values["soc_phrase"] = _fill(t["alert_generator_use_soc_phrase"], soc=round(soc)) if isinstance(soc, (int, float)) else ""

    push_key = ("alert_low_battery_critical_push" if (kind == rules.LOW_BATTERY and severity == rules.CRITICAL)
                else "alert_grid_outage_local_push" if local else f"alert_{kind}_push")
    return {"title": _fill(t[title_key], **values), "body": _fill(t[body_key], **values), "severity": severity,
            "severity_label": t["alert_severity_critical" if severity == rules.CRITICAL else "alert_severity_warning"],
            "url": url, "path": link_target, "button_label": button, "site": site_name,
            "push_title": t.get(push_key) or _fill(t[title_key], **values)}


def _stamp(table, ids: list, **columns) -> list:
    """Conditional claim: sets `columns` only on rows where each is still NULL."""
    query = table.update(columns).in_("id", ids)
    for column in columns:
        query = query.is_(column, "null")
    return query.execute().data or []


def _push_payload(alert: dict, card: dict) -> dict:
    """One native notification. A phone cuts the title to a single line, so the title is the short
    kind of alert and the site name leads the body — "Equipment problem resolved at Vista Atenas LP M2
    (Studios)" used to arrive as "Equipment problem resolved at…" with no way to see which site."""
    site, body = card.get("site") or "", card.get("body") or ""
    return {"title": card.get("push_title") or card["title"], "body": f"{site} — {body}" if site and body else (site or body),
            "url": card["path"], "tag": f"alert-{alert['id']}", "severity": card["severity"]}


_SITE_PARTS = re.compile(r"^(.*?) \((.+)\)$")
SUMMARY_BODY_MAX = 120   # about three lines on a phone; past this the body falls back to counts


def _site_list(sites: list[str]) -> str:
    """Sites of one kind, each named once. Units of one property ("El Encino (Casita)", "El Encino (Casona)") share their
    name: "El Encino (Casita, Casona)", not the property repeated for every unit."""
    order: list[str] = []
    units: dict[str, list[str]] = {}
    for site in dict.fromkeys(s for s in sites if s):
        m = _SITE_PARTS.match(site)
        base, unit = (m.group(1), m.group(2)) if m else (site, "")
        if base not in units:
            order.append(base)
            units[base] = []
        if unit:
            units[base].append(unit)
    return ", ".join(f"{b} ({', '.join(units[b])})" if units[b] else b for b in order)


def summary_body(items: list[tuple[dict, dict]], tap: str) -> str:
    """One line per KIND of update, however many there are: "Grid outage: El Encino (Apartamento, Casita, Casona) · Low battery:
    Vista Atenas". The kind is said once (it used to lead every site, and only the first three were listed, so "4 updates" named
    three). When that no longer fits a phone, counts only: "Grid outage (4) · Low battery (2). Tap to see them."."""
    groups: dict[str, list[str]] = {}
    for _, c in items:
        groups.setdefault(c.get("push_title") or c["title"], []).append(c.get("site") or "")
    full = " · ".join(f"{head}: {_site_list(sites)}" if any(sites) else f"{head} ({len(sites)})" for head, sites in groups.items())
    if len(full) <= SUMMARY_BODY_MAX:
        return full
    return " · ".join(f"{head} ({len(sites)})" for head, sites in groups.items()) + (f". {tap}" if tap else "")


def _push_payloads(items: list[tuple[dict, dict]], strings: dict, *, admin: bool = False) -> list[dict]:
    """Notification payloads for `items` = [(alert row, card)]: one each, or a
    single summary when there are too many to show separately. The service
    worker (`public/sw.js`) turns each into a native notification; `tag` makes a
    later notice about the same alert REPLACE the earlier one (so "back to
    normal" replaces the alarm instead of stacking beneath it)."""
    if len(items) > alerts_push.MAX_INDIVIDUAL_PUSHES:
        worst = rules.CRITICAL if any(c["severity"] == "critical" for _, c in items) else rules.WARNING
        return [{"title": _fill(strings["alert_multi_subject"], n=len(items)),
                 "body": summary_body(items, strings.get("insight_summary_tap", "")),
                 "url": "/admin/fleet/alerts" if admin else "/app/alerts", "tag": "alerts-summary", "severity": worst}]
    return [_push_payload(a, c) for a, c in items]


def deliver_pending(*, now: datetime | None = None, mode: str | None = None, push: bool | None = None,
                    site_url: str | None = None) -> dict:
    mode = mode or email_mode()
    push_on = alerts_push.push_enabled() if push is None else push
    summary = {"mode": mode, "push": push_on, "sent": 0, "pushed": 0, "suppressed": 0, "failed": 0, "customers": 0}
    if mode == "off" and not push_on:
        return summary
    test_to = (os.environ.get("ALERTS_EMAIL_TEST_TO") or "").strip()
    if mode == "test" and not _EMAIL_RE.match(test_to):
        logger.warning("alerts_delivery: ALERTS_EMAIL=test needs a valid ALERTS_EMAIL_TEST_TO — email is skipped")
    email_active = mode == "on" or (mode == "test" and bool(_EMAIL_RE.match(test_to)))
    if not email_active and not push_on:
        return summary
    forced = forced_customer_ids()

    def email_on(customer_id: str) -> bool:
        """Is email going out for this customer? In TEST mode everything is redirected to the admin's inbox, which is meant for previewing
        the admin's OWN fleet: another customer's alerts (a beta tester's, a subscriber's) must not pile into it. They are skipped by email
        (phones are unaffected) unless ALERTS_EMAIL_TEST_ALL=on, which previews every customer."""
        if not email_active:
            return False
        if mode == "test" and os.environ.get("ALERTS_EMAIL_TEST_ALL", "").strip().lower() != "on":
            return customer_id in forced
        return True

    now = now or datetime.now(timezone.utc)
    site_url = site_url if site_url is not None else os.environ.get("SITE_URL")
    stamp = now.isoformat()
    alerts = _t("alerts")

    opens = alerts.select("*").eq("status", "open").is_("notified_at", "null").execute().data or []
    resolves = (alerts.select("*").eq("status", "resolved").is_("resolved_notified_at", "null")
                .not_.is_("notified_at", "null").execute().data or [])
    if not opens and not resolves:
        return summary

    # Cooldown reference: what was announced recently for the same site + kind.
    recent = (alerts.select("id, customer_id, site_id, kind, notified_at")
              .gte("notified_at", (now - COOLDOWN).isoformat()).execute().data or [])

    def key(a):
        return (a["customer_id"], a.get("site_id") or "", a["kind"])

    def suppress(rows: list[dict]) -> None:
        if rows:
            _stamp(alerts, [r["id"] for r in rows], notified_at=stamp)
            alerts.update({"resolved_notified_at": stamp}).in_("id", [r["id"] for r in rows]).execute()
            summary["suppressed"] += len(rows)

    # Per-alert-type channel choices (vrm.alert_preferences). No saved row = on.
    prefs = load_preferences(sorted({a["customer_id"] for a in opens + resolves}))

    def pref(a: dict, channel: str) -> bool:
        return prefs.get((a["customer_id"], a["kind"]), {}).get(channel, True)

    # By property: extra email recipients, and phones that only take some properties (vrm_property_routing.sql).
    prop_of = alert_routing.site_properties(sorted({a["site_id"] for a in opens + resolves if a.get("site_id")}))
    prop_emails = alert_routing.property_emails(sorted(set(prop_of.values()))) if email_active else {}

    def prop(a: dict) -> str | None:
        return prop_of.get(a.get("site_id") or "")

    def extra(a: dict) -> list[str]:
        return prop_emails.get(prop(a) or "", []) if email_on(a["customer_id"]) else []

    def wanted(a: dict) -> bool:
        """Does ANY active channel's setting want this alert?"""
        return (email_on(a["customer_id"]) and pref(a, "email")) or (push_on and pref(a, "push")) or bool(extra(a))

    keep_opens: list[dict] = []
    drop: list[dict] = []
    for a in opens:
        opened = _event_time(a, now)
        flapping = any(key(r) == key(a) and r["id"] != a["id"] for r in recent)
        (drop if (now - opened > MAX_NOTIFY_AGE or flapping or not wanted(a)) else keep_opens).append(a)
    suppress(drop)

    keep_resolves = [a for a in resolves if now - (_parse(a.get("resolved_at")) or now) <= MAX_NOTIFY_AGE and wanted(a)]
    stale = [a for a in resolves if a not in keep_resolves]
    if stale:
        alerts.update({"resolved_notified_at": stamp}).in_("id", [a["id"] for a in stale]).execute()
        summary["suppressed"] += len(stale)

    by_customer: dict[str, dict[str, list[dict]]] = {}
    for a in keep_opens:
        by_customer.setdefault(a["customer_id"], {"new": [], "resolved": []})["new"].append(a)
    for a in keep_resolves:
        by_customer.setdefault(a["customer_id"], {"new": [], "resolved": []})["resolved"].append(a)
    if not by_customer:
        return summary

    from jinja2 import Environment, FileSystemLoader, select_autoescape
    env = Environment(
        loader=FileSystemLoader(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "victron", "templates")),
        autoescape=select_autoescape(["html"]),
    )

    site_ids = sorted({a["site_id"] for g in by_customer.values() for a in g["new"] + g["resolved"] if a.get("site_id")})
    sites = {s["site_id"]: s for s in (_t("sites").select("site_id, display_name, timezone").in_("site_id", site_ids).execute().data or [])} if site_ids else {}
    prop_names = alert_routing.property_names(sorted(set(prop_of.values())))
    customers = {c["id"]: c for c in (_t("customers").select("id, name, contact_email, auth_email, ui_language")
                                      .in_("id", list(by_customer)).execute().data or [])}

    for customer_id, groups in by_customer.items():
        customer = customers.get(customer_id) or {}
        recipient = customer.get("contact_email") or customer.get("auth_email")
        recipient_ok = bool(recipient and _EMAIL_RE.match(recipient))

        # Where can this customer be reached right now?
        email_to = None
        if email_on(customer_id):
            if mode == "test":
                email_to = test_to                       # test mode never needs a real address on file
            elif recipient_ok:
                email_to = recipient
        devices: list[dict] = []
        if push_on:
            try:
                devices = alerts_push.destinations(customer_id=customer_id, include_admin_devices=customer_id in forced)
            except Exception:  # noqa: BLE001 — e.g. vrm.push_subscriptions not created yet
                logger.warning("alerts_delivery: could not read push subscriptions for customer %s", customer_id)

        def devices_for(a: dict) -> list[dict]:
            return [d for d in devices if alert_routing.device_receives(d, prop(a))]

        def feasible(a: dict) -> bool:
            return (email_to is not None and pref(a, "email")) or bool(extra(a)) or (bool(devices_for(a)) and pref(a, "push"))

        new_rows = [a for a in groups["new"] if feasible(a)]
        res_rows = [a for a in groups["resolved"] if feasible(a)]
        if not new_rows and not res_rows:
            logger.warning("alerts_delivery: no way to reach customer %s (no email / push device) — leaving %d alert(s) unsent",
                           customer_id, len(groups["new"]) + len(groups["resolved"]))
            continue

        new_ids = [a["id"] for a in new_rows]
        res_ids = [a["id"] for a in res_rows]
        claimed_new = {r["id"] for r in _stamp(alerts, new_ids, notified_at=stamp)} if new_ids else set()
        claimed_res = {r["id"] for r in _stamp(alerts, res_ids, resolved_notified_at=stamp)} if res_ids else set()
        new = [a for a in new_rows if a["id"] in claimed_new]
        resolved = [a for a in res_rows if a["id"] in claimed_res]
        if not new and not resolved:
            continue  # another sweep claimed them first

        lang = (customer.get("ui_language") or "en").lower()
        strings = email_i18n.get(lang)

        def card(a, is_resolved, admin=False):
            site = sites.get(a.get("site_id") or "", {})
            return describe(a, resolved=is_resolved, site_name=site.get("display_name") or a.get("site_id") or "",
                            tz_name=site.get("timezone"), strings=strings, site_url=site_url, admin=admin)

        # The internal-fleet accounts are read by the admin: their emails and
        # their phones' taps must land in /admin, not on /app pages the admin
        # session cannot open (those bounce to the Customers tab).
        admin_view = customer_id in forced
        new_cards = [(a, card(a, False, admin_view)) for a in new]
        res_cards = [(a, card(a, True, admin_view)) for a in resolved]

        # ── email ───────────────────────────────────────────────────────
        # One email per address: the account's own (per its email choices for each kind) and each property's extra recipients
        # (every alert about that property's sites). An address in both gets the union, once.
        mailbox: dict[str, dict] = {}       # label (the real address) -> {"to", "new", "resolved"}

        def deliver_to(label: str, to: str, bucket: str, a: dict, c: dict, via: str | None = None) -> None:
            box = mailbox.setdefault(label, {"to": to, "new": {}, "resolved": {}, "via": set()})
            box[bucket].setdefault(a["id"], c)
            if via:
                box["via"].add(via)

        account_label = recipient if recipient_ok else "no email on file"
        for bucket, cards in (("new", new_cards), ("resolved", res_cards)):
            for a, c in cards:
                if email_to is not None and pref(a, "email"):
                    deliver_to(account_label, email_to, bucket, a, c)
                for address in extra(a):
                    deliver_to(address, test_to if mode == "test" else address, bucket, a, {**c, "url": None}, via=prop(a))  # no login: no "View site" link

        email_ok = False
        for label, box in mailbox.items():
            email_new, email_res = list(box["new"].values()), list(box["resolved"].values())
            if not (email_new or email_res):
                continue
            sections = [s for s in (
                {"heading": strings["alert_section_new"], "cards": email_new} if email_new else None,
                {"heading": strings["alert_section_resolved"], "cards": email_res} if email_res else None,
            ) if s]
            total = len(email_new) + len(email_res)
            subject = (email_new + email_res)[0]["title"] if total == 1 else _fill(strings["alert_multi_subject"], n=total)
            if mode == "test":
                subject = f"[TEST → {label}] {subject}"
            # A property's recipient is not the account: they are told why they are getting this and have no settings page to point at.
            is_recipient = label != account_label
            footer = None
            if is_recipient:
                via = {prop_names.get(p) for p in box["via"]} - {None}
                account = customer.get("name") or "VRM Monitor"
                footer = (_fill(strings["alert_footer_recipient"], account=account, property=next(iter(via))) if len(via) == 1
                          else _fill(strings["alert_footer_recipient_many"], account=account))
            try:
                html = env.get_template("alert_email.html").render(
                    lang=lang, t={**strings, "alert_footer": footer} if footer else strings, subject=subject, sections=sections,
                    settings_url=None if is_recipient else (f"{site_url.rstrip('/')}/app/alerts?tab=notifications" if site_url else None))
                mailer_send(box["to"], subject, html)
                email_ok = True
                summary["sent"] += 1
            except Exception as exc:  # noqa: BLE001
                logger.warning("alerts_delivery: could not email customer %s: %s", customer_id, exc if isinstance(exc, MailerError) else type(exc).__name__)

        # ── push ────────────────────────────────────────────────────────
        # Each phone gets the alerts its account wants on push that its own property scope takes. Devices registered by an admin
        # open /admin pages; a customer's own devices open /app pages — so each group gets its own links. Phones that end up with
        # the same set of alerts are sent to together.
        push_ok = False
        by_set: dict[tuple, list[dict]] = {}
        for d in devices:
            ids = tuple(sorted(a["id"] for a, _ in new_cards + res_cards if pref(a, "push") and alert_routing.device_receives(d, prop(a))))
            if ids:
                by_set.setdefault((bool(d.get("admin_email")), ids), []).append(d)
        for (to_admin, ids), group in by_set.items():
            wanted_ids = set(ids)
            group_new = [(a, card(a, False, to_admin)) for a, _ in new_cards if a["id"] in wanted_ids]
            group_res = [(a, card(a, True, to_admin)) for a, _ in res_cards if a["id"] in wanted_ids]
            push_items = group_new + group_res
            try:
                urgent = any(c["severity"] == "critical" for _, c in group_new)
                result = alerts_push.deliver(group, _push_payloads(push_items, strings, admin=to_admin),
                                             urgency="high" if urgent else "normal", now=now)
                push_ok = push_ok or result["delivered"] > 0
                summary["pushed"] += result["delivered"]
            except Exception:  # noqa: BLE001
                logger.exception("alerts_delivery: push delivery failed for customer %s", customer_id)

        if not (email_ok or push_ok):
            # Nothing got through: release the claim so the next sweep retries.
            if claimed_new:
                alerts.update({"notified_at": None}).in_("id", list(claimed_new)).execute()
            if claimed_res:
                alerts.update({"resolved_notified_at": None}).in_("id", list(claimed_res)).execute()
            summary["failed"] += 1
            continue
        summary["customers"] += 1

    return summary
