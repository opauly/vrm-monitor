"""vrm_api/alerts_delivery.py against an in-memory fake of the Supabase builder."""
from datetime import datetime, timedelta, timezone

import pytest

from victron import alerts as A
from vrm_api import alert_routing as routing
from vrm_api import alerts_delivery as ad
from vrm_api import alerts_push as ap
from vrm_api import alerts_service as svc

NOW = datetime(2026, 10, 5, 18, 0, tzinfo=timezone.utc)


def ago(**kw):
    return (NOW - timedelta(**kw)).isoformat()


class Result:
    def __init__(self, data): self.data = data


class Query:
    def __init__(self, store, name):
        self.rows, self.name = store.setdefault(name, []), name
        self.checks, self.op, self.payload = [], "select", None

    @property
    def not_(self):
        outer = self
        class Neg:
            def is_(self, col, val): outer.checks.append(lambda r: r.get(col) is not None); return outer
        return Neg()

    def select(self, *_): self.op = "select"; return self
    def update(self, payload): self.op, self.payload = "update", payload; return self
    def delete(self): self.op = "delete"; return self
    def eq(self, c, v): self.checks.append(lambda r: r.get(c) == v); return self
    def in_(self, c, vs): self.checks.append(lambda r: r.get(c) in vs); return self
    def is_(self, c, v): self.checks.append(lambda r: r.get(c) is None); return self
    def gte(self, c, v): self.checks.append(lambda r: r.get(c) is not None and str(r.get(c)) >= v); return self

    def execute(self):
        matched = [r for r in self.rows if all(f(r) for f in self.checks)]
        if self.op == "update":
            for r in matched:
                r.update(self.payload)
        elif self.op == "delete":
            for r in matched:
                self.rows.remove(r)
        return Result([dict(r) for r in matched])


class Table:
    def __init__(self, store, name): self.store, self.name = store, name
    def select(self, *a): return Query(self.store, self.name).select(*a)
    def update(self, p): return Query(self.store, self.name).update(p)
    def delete(self): return Query(self.store, self.name).delete()


@pytest.fixture
def env(monkeypatch):
    store = {
        "alerts": [], "sites": [{"site_id": "s1", "display_name": "El Encino", "timezone": "America/Costa_Rica"}],
        "customers": [{"id": "c1", "contact_email": "owner@example.com", "auth_email": "login@example.com", "ui_language": "en"}],
    }
    sent = []
    monkeypatch.setattr(ad, "_t", lambda name: Table(store, name))
    monkeypatch.setattr(svc, "_t", lambda name: Table(store, name))          # load_preferences() reads through the service module
    monkeypatch.setattr(ap, "_t", lambda name: Table(store, name))           # push destinations
    monkeypatch.setattr(routing, "_t", lambda name: Table(store, name))      # routing by property
    monkeypatch.delenv("ALERTS_FORCE_CUSTOMER_IDS", raising=False)
    monkeypatch.setattr(ad, "mailer_send", lambda to, subject, html, **kw: sent.append({"to": to, "subject": subject, "html": html}))
    monkeypatch.setenv("ALERTS_EMAIL_TEST_TO", "")
    return store, sent


_ids = iter(range(1, 1000))
def alert(store, kind=A.LOW_BATTERY, status="open", site="s1", severity="warning", detail=None, **kw):
    row = {"id": next(_ids), "customer_id": "c1", "site_id": site, "kind": kind, "severity": severity, "status": status,
           "opened_at": ago(minutes=30), "resolved_at": None, "detail": detail or {"soc_pct": 18.0},
           "notified_at": None, "resolved_notified_at": None, **kw}
    store["alerts"].append(row)
    return row


def run(mode="on", **kw):
    return ad.deliver_pending(now=NOW, mode=mode, site_url="https://vrm.example.com", **kw)


def test_off_sends_nothing(env):
    store, sent = env
    alert(store)
    assert run("off")["sent"] == 0 and not sent


def test_sends_one_email_with_the_site_and_a_deep_link(env):
    store, sent = env
    row = alert(store)
    out = run()
    assert out["sent"] == 1 and len(sent) == 1
    assert sent[0]["to"] == "owner@example.com" and sent[0]["subject"] == "Low battery at El Encino"
    assert "Battery charge is 18%." in sent[0]["html"] and "https://vrm.example.com/app/dashboard/s1" in sent[0]["html"]
    assert row["notified_at"] == NOW.isoformat()


def test_second_run_does_not_resend(env):
    store, sent = env
    alert(store)
    run(); run()
    assert len(sent) == 1


def test_spanish_customer_gets_spanish(env):
    store, sent = env
    store["customers"][0]["ui_language"] = "es"
    alert(store, kind=A.GRID_OUTAGE, detail={"soc_pct": 62.0})
    run()
    assert sent[0]["subject"] == "Corte de red en El Encino"
    assert "(carga: 62%)" in sent[0]["html"]


def test_critical_battery_uses_the_critical_wording(env):
    store, sent = env
    alert(store, severity="critical", detail={"soc_pct": 7.0})
    run()
    assert sent[0]["subject"] == "Battery critically low at El Encino" and "may shut down" in sent[0]["html"]


def test_one_email_per_customer_groups_new_and_resolved(env):
    store, sent = env
    alert(store, kind=A.LOW_BATTERY)
    alert(store, kind=A.SYSTEM_ALARM, detail={"alarms": ["dc_ripple", "overload"]}, severity="critical")
    alert(store, kind=A.SITE_OFFLINE, status="resolved", notified_at=ago(hours=1), resolved_at=ago(minutes=5))
    out = run()
    assert len(sent) == 1 and out["sent"] == 1
    assert sent[0]["subject"] == "3 updates on your systems"
    html = sent[0]["html"]
    assert "New alerts" in html and "Back to normal" in html and "DC ripple, overload" in html and "El Encino is reporting again" in html


def test_resolved_notice_only_if_the_open_was_announced(env):
    store, sent = env
    alert(store, status="resolved", notified_at=None, resolved_at=ago(minutes=5))
    run()
    assert not sent


def test_old_open_alerts_are_marked_handled_without_emailing(env):
    store, sent = env
    row = alert(store, kind=A.SITE_OFFLINE, opened_at=ago(days=77), detail={"last_seen": ago(days=77), "minutes_silent": 111000})
    out = run()
    assert not sent and out["suppressed"] == 1
    assert row["notified_at"] and row["resolved_notified_at"]       # so no "back to normal" follows either
    row.update(status="resolved", resolved_at=ago(minutes=1))
    run()
    assert not sent


def test_flapping_alert_is_suppressed_inside_the_cooldown(env):
    store, sent = env
    alert(store, status="resolved", notified_at=ago(minutes=40), resolved_notified_at=ago(minutes=20), resolved_at=ago(minutes=30))
    alert(store, opened_at=ago(minutes=10))
    out = run()
    assert not sent and out["suppressed"] == 1


def test_cooldown_does_not_apply_to_a_different_site_or_kind(env):
    store, sent = env
    alert(store, kind=A.SITE_OFFLINE, notified_at=ago(minutes=40))
    alert(store, kind=A.LOW_BATTERY)
    run()
    assert len(sent) == 1


def test_failed_send_releases_the_claim_for_retry(env, monkeypatch):
    store, sent = env
    row = alert(store)
    def boom(*a, **k): raise RuntimeError("resend down")
    monkeypatch.setattr(ad, "mailer_send", boom)
    out = run()
    assert out["failed"] == 1 and row["notified_at"] is None
    monkeypatch.setattr(ad, "mailer_send", lambda to, subject, html, **kw: sent.append(to))
    assert run()["sent"] == 1 and row["notified_at"]


def test_overlapping_sweep_that_loses_the_claim_sends_nothing(env, monkeypatch):
    store, sent = env
    alert(store)
    monkeypatch.setattr(ad, "_stamp", lambda *a, **k: [])
    assert run()["sent"] == 0 and not sent


def test_customer_without_a_valid_email_is_left_unsent(env):
    store, sent = env
    store["customers"][0].update(contact_email=None, auth_email="not-an-email")
    row = alert(store)
    run()
    assert not sent and row["notified_at"] is None


def test_contact_email_wins_over_login_email_and_falls_back(env):
    store, sent = env
    store["customers"][0]["contact_email"] = None
    alert(store)
    run()
    assert sent[0]["to"] == "login@example.com"


def test_test_mode_redirects_and_labels(env, monkeypatch):
    store, sent = env
    monkeypatch.setenv("ALERTS_EMAIL_TEST_TO", "me@example.com")
    monkeypatch.setenv("ALERTS_EMAIL_TEST_ALL", "on")
    alert(store)
    run("test")
    assert sent[0]["to"] == "me@example.com" and sent[0]["subject"].startswith("[TEST → owner@example.com] ")


def test_test_mode_without_an_address_sends_nothing(env):
    store, sent = env
    row = alert(store)
    assert run("test")["sent"] == 0 and not sent and row["notified_at"] is None


def test_vrm_link_alert_links_to_my_sites_with_reconnect_button(env):
    store, sent = env
    alert(store, kind=A.VRM_LINK_BROKEN, site=None, severity="critical", detail={})
    run()
    html = sent[0]["html"]
    assert "https://vrm.example.com/app/sites" in html and "Reconnect VRM" in html
    assert sent[0]["subject"] == "Your Victron VRM connection stopped working"


def test_site_offline_time_is_shown_in_site_local_time(env):
    store, sent = env
    alert(store, kind=A.SITE_OFFLINE, detail={"last_seen": "2026-10-05T16:00:00+00:00", "minutes_silent": 120})
    run()
    assert "2026-10-05 10:00" in sent[0]["html"] and "120 minutes" in sent[0]["html"]   # UTC-6


def test_every_kind_has_text_in_both_languages():
    from victron import email_i18n
    for lang in ("en", "es"):
        t = email_i18n.get(lang)
        for kind in A.KINDS:
            assert t[f"alert_{kind}_title"] and t[f"alert_{kind}_resolved"]


# ── email preference + manage link ──────────────────────────────────────
def test_email_off_for_a_kind_suppresses_that_kind_only(env):
    store, sent = env
    store["alert_preferences"] = [{"customer_id": "c1", "kind": A.LOW_BATTERY, "enabled": True, "email": False}]
    muted = alert(store, kind=A.LOW_BATTERY)
    alert(store, kind=A.SITE_OFFLINE, detail={"last_seen": ago(minutes=60), "minutes_silent": 60})
    out = run()
    assert len(sent) == 1 and sent[0]["subject"] == "El Encino stopped reporting"
    assert out["suppressed"] == 1 and muted["notified_at"] and muted["resolved_notified_at"]


def test_email_off_also_silences_the_back_to_normal_notice(env):
    store, sent = env
    store["alert_preferences"] = [{"customer_id": "c1", "kind": A.LOW_BATTERY, "enabled": True, "email": False}]
    alert(store, status="resolved", notified_at=ago(hours=1), resolved_at=ago(minutes=3))
    run()
    assert not sent


def test_email_links_to_the_alert_settings(env):
    store, sent = env
    alert(store)
    run()
    assert 'href="https://vrm.example.com/app/alerts?tab=notifications"' in sent[0]["html"] and "Choose which alerts you get" in sent[0]["html"]


def test_a_long_silent_site_first_seen_just_now_is_not_news(env):
    """The real Proyecto JR case: the alert row is brand new, the site has been dark for months."""
    store, sent = env
    row = alert(store, kind=A.SITE_OFFLINE, opened_at=ago(minutes=1),
                detail={"last_seen": ago(days=77), "minutes_silent": 111442})
    out = run()
    assert not sent and out["suppressed"] == 1 and row["notified_at"] and row["resolved_notified_at"]


def test_a_site_that_just_went_quiet_is_still_announced(env):
    store, sent = env
    alert(store, kind=A.SITE_OFFLINE, opened_at=ago(minutes=1), detail={"last_seen": ago(minutes=50), "minutes_silent": 50})
    assert run()["sent"] == 1


# ── push channel ─────────────────────────────────────────────────────────
@pytest.fixture
def pushes(monkeypatch):
    """Fake sender: records payloads, outcome controllable per test."""
    log = {"payloads": [], "outcome": "ok", "urgency": []}
    def fake_send(device, payload, urgency="normal"):
        log["payloads"].append(payload); log["urgency"].append(urgency); return log["outcome"]
    monkeypatch.setattr(ap, "send_one", fake_send)
    return log


def device(store, id=1, customer="c1", admin=None):
    store.setdefault("push_subscriptions", []).append(
        {"id": id, "customer_id": None if admin else customer, "admin_email": admin, "endpoint": f"e{id}", "p256dh": "p", "auth": "a", "failure_count": 0})


def run_push(email="off", push=True, **kw):
    return ad.deliver_pending(now=NOW, mode=email, push=push, site_url="https://vrm.example.com", **kw)


def test_push_only_sends_a_notification_and_no_email(env, pushes):
    store, sent = env
    device(store)
    row = alert(store)
    out = run_push()
    assert not sent and out["pushed"] == 1 and out["sent"] == 0 and row["notified_at"]
    p = pushes["payloads"][0]
    assert p["title"] == "Low battery" and p["body"].startswith("El Encino — ") and p["url"] == "/app/dashboard/s1#alerts" and p["tag"] == f"alert-{row['id']}"
    assert p["severity"] == "warning" and pushes["urgency"] == ["normal"]


def test_critical_alerts_are_sent_with_high_urgency(env, pushes):
    store, _ = env
    device(store)
    alert(store, severity="critical", detail={"soc_pct": 6.0})
    run_push()
    assert pushes["urgency"] == ["high"]


def test_both_channels_deliver_the_same_alert(env, pushes):
    store, sent = env
    device(store)
    alert(store)
    out = run_push(email="on")
    assert len(sent) == 1 and out["sent"] == 1 and out["pushed"] == 1 and len(pushes["payloads"]) == 1


def test_push_off_means_no_push_even_with_devices(env, pushes):
    store, sent = env
    device(store)
    alert(store)
    out = run_push(email="on", push=False)
    assert len(sent) == 1 and pushes["payloads"] == [] and out["pushed"] == 0


def test_many_alerts_collapse_into_one_summary_notification(env, pushes):
    store, _ = env
    device(store)
    for kind in (A.LOW_BATTERY, A.SITE_OFFLINE, A.GRID_OUTAGE, A.SYSTEM_ALARM):
        alert(store, kind=kind, detail={"soc_pct": 10.0, "last_seen": ago(minutes=50), "minutes_silent": 50, "alarms": ["overload"]})
    run_push()
    assert len(pushes["payloads"]) == 1
    p = pushes["payloads"][0]
    assert p["title"] == "4 updates on your systems" and p["url"] == "/app/alerts" and p["tag"] == "alerts-summary"


def test_a_back_to_normal_push_replaces_the_alarm_via_the_same_tag(env, pushes):
    store, _ = env
    device(store)
    row = alert(store, status="resolved", notified_at=ago(hours=1), resolved_at=ago(minutes=5))
    run_push()
    assert pushes["payloads"][0]["tag"] == f"alert-{row['id']}" and pushes["payloads"][0]["title"] == "Battery recovered" and pushes["payloads"][0]["body"] == "El Encino"


def test_push_preference_off_mutes_push_but_not_email(env, pushes):
    store, sent = env
    store["alert_preferences"] = [{"customer_id": "c1", "kind": A.LOW_BATTERY, "enabled": True, "email": True, "push": False}]
    device(store)
    alert(store)
    out = run_push(email="on")
    assert len(sent) == 1 and pushes["payloads"] == [] and out["pushed"] == 0


def test_email_preference_off_still_pushes(env, pushes):
    store, sent = env
    store["alert_preferences"] = [{"customer_id": "c1", "kind": A.LOW_BATTERY, "enabled": True, "email": False, "push": True}]
    device(store)
    alert(store)
    run_push(email="on")
    assert not sent and len(pushes["payloads"]) == 1


def test_both_muted_for_a_kind_suppresses_it_completely(env, pushes):
    store, sent = env
    store["alert_preferences"] = [{"customer_id": "c1", "kind": A.LOW_BATTERY, "enabled": True, "email": False, "push": False}]
    device(store)
    row = alert(store)
    out = run_push(email="on")
    assert not sent and not pushes["payloads"] and out["suppressed"] == 1 and row["notified_at"] and row["resolved_notified_at"]


def test_push_failing_with_email_ok_still_counts_as_handled(env, pushes):
    store, sent = env
    device(store)
    pushes["outcome"] = "error"
    row = alert(store)
    out = run_push(email="on")
    assert len(sent) == 1 and row["notified_at"] and out["failed"] == 0


def test_nothing_getting_through_releases_the_claim(env, pushes):
    store, _ = env
    device(store)
    pushes["outcome"] = "error"
    row = alert(store)
    out = run_push()
    assert out["failed"] == 1 and row["notified_at"] is None


def test_a_gone_device_is_removed_and_the_alert_is_retried(env, pushes):
    store, _ = env
    device(store)
    pushes["outcome"] = "gone"
    row = alert(store)
    run_push()
    assert store["push_subscriptions"] == [] and row["notified_at"] is None


def test_no_email_and_no_device_leaves_the_alert_unsent(env, pushes):
    store, _ = env
    store["customers"][0].update(contact_email=None, auth_email=None)
    row = alert(store)
    run_push(email="on")
    assert row["notified_at"] is None and not pushes["payloads"]


def test_someone_elses_device_is_never_used(env, pushes):
    store, _ = env
    device(store, customer="other")
    row = alert(store)
    run_push()
    assert not pushes["payloads"] and row["notified_at"] is None


def test_the_internal_fleet_notifies_the_admins_devices(env, pushes, monkeypatch):
    store, _ = env
    device(store, id=5, admin="me@x.com")
    row = alert(store)
    run_push()
    assert not pushes["payloads"] and row["notified_at"] is None                     # not a forced customer: admin devices are not used
    monkeypatch.setenv("ALERTS_FORCE_CUSTOMER_IDS", "c1")
    run_push()
    assert len(pushes["payloads"]) == 1 and row["notified_at"]


def test_an_alert_wanted_only_by_email_waits_when_there_is_no_email_address(env, pushes):
    store, _ = env
    store["customers"][0].update(contact_email=None, auth_email=None)
    store["alert_preferences"] = [{"customer_id": "c1", "kind": A.LOW_BATTERY, "enabled": True, "email": True, "push": False}]
    device(store)
    row = alert(store)
    run_push(email="on")
    assert row["notified_at"] is None and not pushes["payloads"]


# ── test mode no longer needs a real address on file ────────────────────
def test_test_mode_reaches_the_test_address_even_without_a_customer_email(env, monkeypatch):
    store, sent = env
    store["customers"][0].update(contact_email=None, auth_email=None)
    monkeypatch.setenv("ALERTS_EMAIL_TEST_TO", "me@example.com")
    monkeypatch.setenv("ALERTS_EMAIL_TEST_ALL", "on")
    alert(store)
    run("test")
    assert sent[0]["to"] == "me@example.com" and sent[0]["subject"].startswith("[TEST → no email on file] ")


# ── where a tap lands (admin devices must not be sent to /app) ────────────
def test_a_tap_on_an_admin_phone_opens_the_admin_site_page(env, pushes, monkeypatch):
    store, _ = env
    monkeypatch.setenv("ALERTS_FORCE_CUSTOMER_IDS", "c1")
    device(store, id=5, admin="me@x.com")
    alert(store)
    run_push()
    assert pushes["payloads"][0]["url"] == "/admin/fleet/s1#alerts"          # not /app/dashboard/s1, which bounces to Customers


def test_admin_phone_vrm_link_alert_opens_installations(env, pushes, monkeypatch):
    store, _ = env
    monkeypatch.setenv("ALERTS_FORCE_CUSTOMER_IDS", "c1")
    device(store, id=5, admin="me@x.com")
    alert(store, kind=A.VRM_LINK_BROKEN, site=None, detail={})
    run_push()
    assert pushes["payloads"][0]["url"] == "/admin/vrm-fleet"


def test_admin_phone_summary_opens_the_fleet_alerts_page(env, pushes, monkeypatch):
    store, _ = env
    monkeypatch.setenv("ALERTS_FORCE_CUSTOMER_IDS", "c1")
    device(store, id=5, admin="me@x.com")
    for _ in range(5):
        alert(store, kind=A.LOW_BATTERY)
    run_push()
    assert len(pushes["payloads"]) == 1 and pushes["payloads"][0]["url"] == "/admin/fleet/alerts"


def test_a_customers_own_phone_still_opens_the_app(env, pushes):
    store, _ = env
    device(store)
    alert(store)
    run_push()
    assert pushes["payloads"][0]["url"] == "/app/dashboard/s1#alerts"


def test_internal_fleet_emails_link_into_the_admin_area(env, monkeypatch):
    store, sent = env
    monkeypatch.setenv("ALERTS_FORCE_CUSTOMER_IDS", "c1")
    alert(store)
    run("on")
    assert "https://vrm.example.com/admin/fleet/s1" in sent[0]["html"] and "/app/dashboard/" not in sent[0]["html"]


def test_one_account_with_both_kinds_of_device_gets_the_right_link_on_each(env, pushes, monkeypatch):
    store, _ = env
    monkeypatch.setenv("ALERTS_FORCE_CUSTOMER_IDS", "c1")
    device(store, id=1)                          # the customer's own phone
    device(store, id=2, admin="me@x.com")        # the admin's phone
    alert(store)
    run_push()
    assert sorted(p["url"] for p in pushes["payloads"]) == ["/admin/fleet/s1#alerts", "/app/dashboard/s1#alerts"]


def test_a_device_fault_reads_as_plain_sentences_in_the_email():
    from victron import email_i18n
    alert = {"kind": "device_fault", "severity": "warning", "customer_id": "c1", "site_id": "s1", "id": 1, "detail": {
        "count": 1, "devices": [{"kind": "charger", "code": "no_output", "n": 2, "of": 2, "params": {"kwh": 0.01, "others_kwh": 3.9}}]}}
    for lang, expect in (("en", "Solar charger 2 made almost nothing (0.01 kWh) while the others made 3.9 kWh."),
                         ("es", "Cargador solar 2 produjo casi nada (0.01 kWh) mientras los demás produjeron 3.9 kWh.")):
        card = ad.describe(alert, resolved=False, site_name="Rancho", tz_name=None, strings=email_i18n.get(lang), site_url="https://x")
        assert card["body"] == expect, card


def test_a_long_site_name_never_decides_what_the_push_title_says():
    from victron import email_i18n
    alert = {"kind": "device_fault", "severity": "warning", "customer_id": "c1", "site_id": "s1", "id": 9, "detail": {
        "count": 1, "devices": [{"kind": "battery", "code": "modules_offline", "params": {"online": 3, "total": 4}}]}}
    card = ad.describe(alert, resolved=False, site_name="Vista Atenas LP M2 (Studios)", tz_name=None, strings=email_i18n.get("en"), site_url="https://x")
    payload = ad._push_payload(alert, card)
    assert payload["title"] == "Equipment problem" and payload["body"].startswith("Vista Atenas LP M2 (Studios) — Battery")
    resolved = ad._push_payload(alert, ad.describe(alert, resolved=True, site_name="Vista Atenas LP M2 (Studios)", tz_name=None, strings=email_i18n.get("es"), site_url="https://x"))
    assert resolved["title"] == "Problema de equipo resuelto" and resolved["body"] == "Vista Atenas LP M2 (Studios)"


def test_an_overload_raised_from_the_official_log_says_when_and_for_how_long():
    from victron import email_i18n
    alert = {"id": "a1", "kind": "system_alarm", "severity": "warning", "site_id": "s1",
             "detail": {"alarms": ["overload"], "overload_log": {"at": "2026-10-15T19:54:20+00:00", "seconds": 32, "count": 2}}}
    for lang, expect in (("en", "13:54"), ("es", "13:54")):
        body = ad.describe(alert, resolved=False, site_name="Ukiyo", tz_name="America/Costa_Rica", strings=email_i18n.get(lang), site_url="https://x")["body"]
        assert expect in body and "32" in body and "2" in body and "{" not in body
    live = dict(alert, detail={"alarms": ["overload"]})
    assert ad.describe(live, resolved=False, site_name="U", tz_name=None, strings=email_i18n.get("en"), site_url="https://x")["body"] == "Active: overload."


# ── routing by property ──────────────────────────────────────────────────
def in_property(store, prop="p1", emails=(), site="s1"):
    store["sites"] = [{**r, "property_id": prop} if r["site_id"] == site else r for r in store["sites"]]
    store["property_recipients"] = [{"property_id": prop, "email": e} for e in emails]


def test_a_propertys_owner_gets_the_email_even_when_the_account_switched_email_off(env):
    store, sent = env
    in_property(store, emails=["Owner@Villa.com"])
    store["alert_preferences"] = [{"customer_id": "c1", "kind": "low_battery", "enabled": True, "email": False, "push": True}]
    alert(store)
    out = run()
    assert [m["to"] for m in sent] == ["owner@villa.com"] and out["sent"] == 1


def test_the_account_and_the_property_owner_each_get_one_email(env):
    store, sent = env
    in_property(store, emails=["owner@villa.com", "tech@villa.com"])
    alert(store)
    run()
    assert sorted(m["to"] for m in sent) == ["owner@example.com", "owner@villa.com", "tech@villa.com"]


def test_an_address_that_is_both_the_account_and_a_recipient_gets_the_alert_once(env):
    store, sent = env
    in_property(store, emails=["owner@example.com"])
    alert(store)
    run()
    assert [m["to"] for m in sent] == ["owner@example.com"]


def test_a_property_recipient_only_hears_about_that_propertys_sites(env):
    store, sent = env
    store["sites"].append({"site_id": "s2", "display_name": "Other", "timezone": "America/Costa_Rica"})
    in_property(store, emails=["owner@villa.com"], site="s1")
    alert(store, site="s2")
    run()
    assert [m["to"] for m in sent] == ["owner@example.com"]


def test_a_property_recipient_in_test_mode_is_redirected_and_labelled(env, monkeypatch):
    store, sent = env
    monkeypatch.setenv("ALERTS_EMAIL_TEST_TO", "me@test.com")
    monkeypatch.setenv("ALERTS_EMAIL_TEST_ALL", "on")
    in_property(store, emails=["owner@villa.com"])
    alert(store)
    run(mode="test")
    assert sorted((m["to"], m["subject"].split("]")[0]) for m in sent) == [("me@test.com", "[TEST → owner@example.com"), ("me@test.com", "[TEST → owner@villa.com")]


def test_a_phone_scoped_to_a_property_only_gets_that_propertys_alerts(env, pushes):
    store, sent = env
    in_property(store, prop="p1", site="s1")
    device(store, id=1)                                                     # takes everything
    device(store, id=2)
    store["push_subscriptions"][1]["property_ids"] = ["p2"]                 # takes another property only
    device(store, id=3)
    store["push_subscriptions"][2]["property_ids"] = ["p1"]                 # takes this one
    alert(store)
    out = run_push()
    assert out["pushed"] == 2 and len(pushes["payloads"]) == 2


def test_a_scoped_phone_gets_nothing_from_a_site_in_no_property(env, pushes):
    store, sent = env
    device(store, id=1)
    store["push_subscriptions"][0]["property_ids"] = ["p1"]
    alert(store)
    out = run_push()
    assert out["pushed"] == 0 and not pushes["payloads"]


def test_only_a_recipient_no_phone_or_account_email_is_enough_to_deliver(env):
    store, sent = env
    store["customers"][0]["contact_email"] = None
    store["customers"][0]["auth_email"] = None
    in_property(store, emails=["owner@villa.com"])
    row = alert(store)
    run()
    assert [m["to"] for m in sent] == ["owner@villa.com"] and row["notified_at"]


def test_a_property_recipient_is_told_why_they_get_it_and_has_no_settings_link(env):
    store, sent = env
    in_property(store, emails=["owner@villa.com"])
    store["properties"] = [{"id": "p1", "name": "Villa Azul"}]
    store["customers"][0]["name"] = "Pauly & Co"
    alert(store)
    run()
    by = {m["to"]: m["html"] for m in sent}
    assert "added your address as a recipient for Villa Azul" in by["owner@villa.com"] and "Pauly &amp; Co" in by["owner@villa.com"]
    assert "/app/alerts" not in by["owner@villa.com"] and "/app/alerts?tab=notifications" in by["owner@example.com"]


# ── test mode is for the admin's own fleet ───────────────────────────────
def test_in_test_mode_another_customers_alerts_do_not_land_in_the_admin_inbox(env, monkeypatch):
    store, sent = env
    monkeypatch.setenv("ALERTS_EMAIL_TEST_TO", "me@test.com")
    row = alert(store)                                                # c1 is not a fleet account
    out = run(mode="test")
    assert sent == [] and out["sent"] == 0 and row["notified_at"]       # handled, not held for later


def test_in_test_mode_the_admins_own_fleet_is_still_redirected_and_labelled(env, monkeypatch):
    store, sent = env
    monkeypatch.setenv("ALERTS_EMAIL_TEST_TO", "me@test.com")
    monkeypatch.setenv("ALERTS_FORCE_CUSTOMER_IDS", "c1")
    alert(store)
    run(mode="test")
    assert [(m["to"], m["subject"].split("]")[0]) for m in sent] == [("me@test.com", "[TEST → owner@example.com")]


def test_a_phone_still_gets_another_customers_alert_in_test_mode(env, pushes, monkeypatch):
    store, sent = env
    monkeypatch.setenv("ALERTS_EMAIL_TEST_TO", "me@test.com")
    device(store)
    alert(store)
    out = ad.deliver_pending(now=NOW, mode="test", push=True, site_url="https://vrm.example.com")
    assert sent == [] and out["pushed"] == 1


# ── an outage only one system of a property saw ─────────────────────────
def test_a_local_outage_is_worded_as_this_systems_problem_not_the_utilitys(env):
    from victron import email_i18n
    alert_row = {"id": 1, "kind": "grid_outage", "severity": "warning", "customer_id": "c1", "site_id": "s1",
                 "detail": {"soc_pct": 100.0, "ac_input_v": 54, "scope": "site_only", "neighbors": 3, "group": "El Encino"}}
    for lang, title, fragment in (("en", "AC input lost at El Encino (Cabaña)", "the other 3 at El Encino still have grid power"),
                                  ("es", "Se perdió la entrada de CA en El Encino (Cabaña)", "los otros 3 de El Encino siguen con red")):
        card = ad.describe(alert_row, resolved=False, site_name="El Encino (Cabaña)", tz_name=None, strings=email_i18n.get(lang), site_url="https://x")
        assert card["title"] == title and fragment in card["body"]
        assert ("(charge: 100%)" if lang == "en" else "(carga: 100%)") in card["body"]
    en = email_i18n.get("en")
    assert ad.describe(alert_row, resolved=False, site_name="X", tz_name=None, strings=en, site_url=None)["push_title"] == "AC input lost (this system only)"
    back = ad.describe(alert_row, resolved=True, site_name="El Encino (Cabaña)", tz_name=None, strings=en, site_url=None)
    assert back["title"] == "AC input is back at El Encino (Cabaña)" and back["push_title"] == "AC input is back"


def test_a_shared_outage_names_the_property_and_a_plain_one_is_unchanged(env):
    from victron import email_i18n
    en = email_i18n.get("en")
    shared = {"id": 1, "kind": "grid_outage", "severity": "warning", "customer_id": "c1", "site_id": "s1", "detail": {"soc_pct": 60.0, "scope": "shared", "neighbors": 3, "group": "El Encino"}}
    card = ad.describe(shared, resolved=False, site_name="El Encino (Casona)", tz_name=None, strings=en, site_url=None)
    assert card["title"] == "Grid outage at El Encino (Casona)" and "Utility power is out at El Encino: the other 3 systems there lost it too" in card["body"]
    plain = {**shared, "detail": {"soc_pct": 60.0}}
    assert ad.describe(plain, resolved=False, site_name="X", tz_name=None, strings=en, site_url=None)["body"] == "Utility power is out. The system is running on its battery (charge: 60%)."


def _card(kind_title, site):
    return ({}, {"push_title": kind_title, "title": kind_title, "site": site, "severity": "warning"})


def test_summary_push_says_each_kind_once_and_names_every_site():
    items = [_card("Grid outage", f"El Encino ({u})") for u in ("Apartamento", "Casita", "Casona")] + [_card("Low battery", "Vista Atenas")]
    body = ad.summary_body(items, "Tap to see them.")
    assert body == "Grid outage: El Encino (Apartamento, Casita, Casona) · Low battery: Vista Atenas"
    assert body.count("Grid outage") == 1


def test_summary_push_falls_back_to_counts_when_too_long():
    items = [_card("Grid outage", f"A Very Long Property Name {i}") for i in range(6)] + [_card("Low battery", "Other")]
    assert ad.summary_body(items, "Tap to see them.") == "Grid outage (6) · Low battery (1). Tap to see them."
