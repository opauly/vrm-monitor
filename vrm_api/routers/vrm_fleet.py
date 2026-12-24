from __future__ import annotations
"""
`vrm_api`'s router for Oscar's OWN VRM fleet — a second, parallel token
model to `vrm_link.py`'s customer self-serve one (PLAN_PHASE15.md §3.3).

`vrm_link.py`/`vrm_sync.py` answer "can a customer connect and pull their
own VRM account." This router answers a different question: "can Oscar keep
his existing install-everything-himself workflow (the same role CSV upload
already plays, `pages/06_vrm_monitor.py`'s 'Cargar' tab / the Next.js
`/admin` panel), just pulling from Victron's VRM cloud instead of a CSV
file." Both ship; neither replaces the other (§3.3).

── Why this is safe without reopening §0.5 Q6 ("no, admin does not paste a
   customer's token") ──────────────────────────────────────────────────────
§0.5 Q6 was about Oscar becoming custodian of a CUSTOMER'S OWN credential —
a liability transfer. This is different: it is Oscar's OWN token, which he
already holds, read the same way every other platform-wide credential in
this product is (`os.environ["VRM_ADMIN_TOKEN"]`, alongside
`PIPELINE_API_KEY`/`RESEND_API_KEY`) — never a `vrm.customers`/Vault-backed
per-tenant secret, because there is exactly one of these, not one per
customer. No customer's credential is ever touched by this module.

── Storage — a platform secret, not a Vault-per-customer one (§3.3) ────────
`VRM_ADMIN_TOKEN` lives in the shared root `.env`, read via `os.environ`
exactly like every other credential `vrm_api` reads through
`database.supabase_client`'s bare `load_dotenv()` — there is no separate
`vrm_api/.env` file (checked before writing this module; see §3.3's own
"corrected 2026-08-18" note). Never logged, never returned from an endpoint,
never written into `vrm.jobs.params` (`post_sync()` below builds `params` by
hand, the same discipline `vrm_sync.py:post_sync()` already uses for the
customer path — see that module's own docstring).

── Authorization — admin-role check only, and it is Next.js's job, not
   this router's (§3.3, coder correction) ──────────────────────────────────
This router carries the exact same `dependencies=[Depends(require_pipeline_key)]`
every other `vrm_api` router already has, and NOTHING MORE. There is no
`assertOwnsSite()`/per-role check inside `vrm_api` itself for this flow — by
design: there is no single owning "requesting customer" to check a `site_id`
against (a fleet sync's site could belong to any customer). The actual
"is this an admin" gate is entirely Next.js's `requireAdmin()`/
`requireAdminForRoute()` (`lib/server/auth.ts`), which every route under
`app/(admin)/admin/vrm-fleet/` and `app/api/admin/pipeline/vrm-fleet/*`
calls as its first statement — the same proven pattern every existing
`/admin/*` page and `app/api/admin/pipeline/*` route already uses (e.g.
`app/(admin)/admin/upload/`). A non-admin session never reaches this router
at all; it never gets far enough to matter that this router itself has no
opinion on roles.

── The one legitimate `upsert_customer()` call site in `vrm_api` ───────────
`routers/ingest.py:_do_commit()`'s own docstring explains why a
customer-initiated request must never create/rename a tenant
(PLAN_PHASE14.md §1.12 rule 1) and leaves a TODO for "an admin-initiated
upload." `post_link()` below is that admin-only path, for THIS flow: there
is no self-serve customer session here whose tenant-creation authority needs
protecting — the entire router is only reachable via an admin fleet-browse
UI. `victron.ingest.upsert_customer()`/`upsert_site()` (create-or-reuse by
slug/site_id, exactly as `pages/06_vrm_monitor.py`'s own manual site form
and `tab_upload()`'s CSV path already use) are called directly, matching
`/admin/customers`' own tenant-creation authority on the Next.js side.
"""
import logging
import os
import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from typing import Callable, Literal

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query
from pydantic import ValidationError

from database.supabase_client import get_client

from victron import ingest as victron_ingest
from vrm_api import admin_alerts, alarm_log_service, alerts_delivery, alerts_push, alerts_service, devices_service, insight_notices_service
from victron.anomaly_battery import check_incomplete_charging
from victron import export_policy
from victron.anomaly_drift import check_quiet_drift, check_underperformance
from victron.anomaly_silence import check_unexpected_silence
from victron.vrm_live import fetch_live_snapshot
from victron.vrm_remote import VrmRemoteAuthError, VrmRemoteClient
from victron.vrm_series import DEFAULT_TZ_NAME
from victron.vrm_savings import fetch_site_savings
from victron.vrm_shape import RANGE_DAYS
from vrm_api import samples_service, site_discovery

from vrm_api import jobs, secrets, tenancy
from vrm_api.deps import require_pipeline_key
from vrm_api.routers.vrm_sync import _do_sync
from vrm_api.schemas import (
    FleetAnomalyDetectDailyOut,
    FleetSnapshotsRefreshOut,
    JobCreated,
    SiteFieldsIn,
    SiteSavingsOut,
    SiteShapeOut,
    VrmFleetInstallationOut,
    VrmFleetInstallationsOut,
    VrmFleetLinkedSiteOut,
    VrmFleetLinkOut,
    VrmFleetLinkRequest,
    VrmFleetSyncRequest,
)

logger = logging.getLogger("vrm_api.vrm_fleet")

# Bug-fix pass 2026-08-18 (Bug 1) — a bad, live report on a real customer
# happened because linking an installation through this router collected no
# site metadata at all (`system_type` silently defaulted to 'hybrid',
# location/lat/lng/pv_kwp/battery_* all NULL). `SiteFieldsIn` on
# `VrmFleetLinkRequest`/`post_link()` closes that gap (both already existed —
# only the Next.js form never sent it, fixed in `VrmFleetManager.tsx`). This
# regex is the OTHER half of the fix: a genuinely useful pre-fill, not just
# an empty form — see `_monitoring_suggestions_by_installation()` below.
# Deliberately loose (substring/regex match, not a strict URL parse) per the
# bug report: matches e.g.
# "https://vrm.victronenergy.com/installation/156868/dashboard".
_VRM_INSTALLATION_URL_RE = re.compile(r"/installation/(\d+)/")

router = APIRouter(prefix="/v1/vrm-fleet", tags=["vrm-fleet"],
                   dependencies=[Depends(require_pipeline_key)])

SCHEMA = "vrm"

# See post_refresh_snapshots()'s own comment on energy_daily_by_site — kept
# equal to victron/anomaly_silence.py's own _LOOKBACK_DAYS by convention,
# not by import (a plain int literal, not worth a cross-module constant).
_ANOMALY_ENERGY_LOOKBACK_DAYS = 30

# See post_detect_anomalies_daily()'s own comment on energy_daily_by_site —
# needs to comfortably cover anomaly_drift.py's own
# _BASELINE_WINDOW_DAYS (90) + _RECENT_WINDOW_DAYS (14) = 104, with a little
# slack for a site whose most recent valid day isn't literally yesterday
# (a sync gap, etc.) so the baseline window doesn't quietly shrink below
# that module's own _MIN_BASELINE_VALID_DAYS floor. Restated here rather
# than imported, same "OK to duplicate a small literal across a module
# boundary" call _ANOMALY_ENERGY_LOOKBACK_DAYS above already makes.
_DRIFT_ENERGY_LOOKBACK_DAYS = 120


def _t(name: str):
    return get_client().schema(SCHEMA).table(name)


def _admin_token() -> str:
    """`VRM_ADMIN_TOKEN` from the shared root `.env` (§3.3's corrected
    storage note — no separate `vrm_api/.env`). Raised as a clean 500
    (never a token, never a raw env-lookup error) rather than a
    `KeyError`/`None`-token crash deep inside `VrmRemoteClient`."""
    token = os.environ.get("VRM_ADMIN_TOKEN")
    if not token:
        logger.error("vrm-fleet: VRM_ADMIN_TOKEN is not set in the environment.")
        raise HTTPException(status_code=500, detail={"code": "vrm_admin_token_missing"})
    return token


_MONITORING_SUGGESTION_COLUMNS = (
    "system_type", "location", "latitude", "longitude", "pv_kwp",
    "battery_nominal_kwh", "battery_dod_pct", "timezone", "report_language",
)


def _monitoring_suggestions_by_installation() -> dict[int, SiteFieldsIn]:
    """Oscar's own `monitoring` schema (a different, older product —
    Node-RED-monitored sites, predating VRM Monitor) often already has real,
    human-entered settings for the exact same physical installation being
    linked here: many of his fleet installations are sites he already
    monitors via Node-RED too. `monitoring.sites.monitoring_urls` is a
    `text[]` that, for some rows, embeds the site's VRM dashboard URL
    (`https://vrm.victronenergy.com/installation/<id>/dashboard`) — the
    installation id is right there in the URL.

    Confirmed live 2026-08-18: `monitoring.sites` id 7
    (`site_id='karen-montealegre'`) has
    `monitoring_urls=['https://vrm.victronenergy.com/installation/156868/
    dashboard']`, matching VRM installation 156868 exactly, with real
    `system_type='off_grid'`/`location`/`latitude`/`longitude`/`pv_kwp`/
    `battery_nominal_kwh`/`battery_dod_pct` — the correct values for the site
    that got linked with none of that filled in (this bug-fix pass's
    originating bug). This is what makes the pre-fill genuinely useful
    rather than just an empty form the second time too.

    ONE query for the whole fleet, not one per installation (called once by
    `get_installations()`, not from `post_link()` or per-row) — `not_every
    installation will have a match` (only 13 of 25 `monitoring.sites` rows
    have `monitoring_urls` populated at all, and fewer still are
    VRM-flavored vs. eGauge/SolarWeb/SMA links) is expected and fine; a
    non-match simply isn't a key in the returned dict. Never auto-applied —
    `VrmFleetInstallationOut.suggested_fields`'s own docstring is the
    "admin confirms, nothing writes until they click" contract this
    function's result feeds into.
    """
    rows = (get_client().schema("monitoring").table("sites")
           .select("monitoring_urls," + ",".join(_MONITORING_SUGGESTION_COLUMNS))
           .not_.is_("monitoring_urls", "null")
           .execute().data or [])
    out: dict[int, SiteFieldsIn] = {}
    for row in rows:
        urls = row.get("monitoring_urls") or []
        id_site: int | None = None
        for url in urls:
            m = _VRM_INSTALLATION_URL_RE.search(url or "")
            if m:
                id_site = int(m.group(1))
                break
        if id_site is None or id_site in out:
            # First match wins on a duplicate (not expected in practice —
            # one physical installation, one monitoring.sites row).
            continue
        values = {col: row.get(col) for col in _MONITORING_SUGGESTION_COLUMNS
                  if row.get(col) is not None}
        try:
            out[id_site] = SiteFieldsIn(**values)
        except ValidationError:
            # A monitoring row with a value outside vrm.sites' own
            # vocabulary (e.g. a system_type/report_language SiteFieldsIn
            # doesn't accept) must not break the whole installations list —
            # that installation just gets no suggestion, same as if
            # monitoring_urls hadn't matched at all.
            logger.warning(
                "vrm-fleet: monitoring.sites suggestion for installation "
                "%s failed validation, skipping.", id_site,
            )
    return out


@router.get("/installations", response_model=VrmFleetInstallationsOut)
def get_installations() -> VrmFleetInstallationsOut:
    """Oscar's whole VRM fleet, live from Victron, plus each installation's
    link state — never cached/stored here, the same "fetched live, before
    anything is stored" spirit `vrm_link.py:post_validate()` has for the
    customer path (PLAN_PHASE15.md §3.1 step 1), even though this endpoint
    itself writes nothing either way."""
    client = VrmRemoteClient(_admin_token())
    try:
        me = client.get_me()
        user = me.get("user") or {}
        vrm_user_id = user.get("id")
        if vrm_user_id is None:
            raise HTTPException(
                status_code=502,
                detail={"code": "vrm_unexpected_response",
                       "message": "Victron VRM API did not return a user id."},
            )
        installations = client.list_installations(vrm_user_id, extended=True)
    except VrmRemoteAuthError as exc:
        # VRM_ADMIN_TOKEN itself is bad/expired/revoked — a platform-config
        # problem, not a per-customer one (contrast vrm_link.py's
        # customer-facing 400 for the same underlying exception type). The
        # exception's own text is already token-free (vrm_remote.py's own
        # rule), so it is safe to log verbatim server-side.
        logger.error("vrm-fleet: VRM_ADMIN_TOKEN rejected by Victron — %s", exc)
        raise HTTPException(
            status_code=502,
            detail={"code": "vrm_admin_token_invalid",
                   "message": "Victron rejected the admin VRM token."},
        ) from None

    records = [r for r in (installations.get("records") or [])
              if isinstance(r, dict) and r.get("idSite") is not None]
    id_sites = [r["idSite"] for r in records]

    # Join against vrm.sites (PLAN_PHASE15.md §3.3's own bullet for this
    # endpoint: "for each, whether it is already linked ... by joining
    # against vrm.sites.vrm_installation_id"). One installation id can map
    # to MORE than one site row (§1.1's per-customer-not-global unique) —
    # grouped into a list per installation, not squashed to one.
    links_by_installation: dict[int, list[VrmFleetLinkedSiteOut]] = {}
    if id_sites:
        site_rows = (_t("sites")
                    .select("site_id,display_name,customer_id,vrm_installation_id,"
                           "vrm_sync_enabled,vrm_last_synced_at")
                    .in_("vrm_installation_id", id_sites).execute().data or [])
        customer_ids = sorted({r["customer_id"] for r in site_rows})
        customer_names: dict[str, str] = {}
        if customer_ids:
            customer_names = {
                c["id"]: c["name"]
                for c in (_t("customers").select("id,name")
                         .in_("id", customer_ids).execute().data or [])
            }
        for row in site_rows:
            links_by_installation.setdefault(row["vrm_installation_id"], []).append(
                VrmFleetLinkedSiteOut(
                    customer_id=row["customer_id"],
                    customer_name=customer_names.get(row["customer_id"]),
                    site_id=row["site_id"],
                    site_display_name=row["display_name"],
                    vrm_sync_enabled=bool(row.get("vrm_sync_enabled")),
                    vrm_last_synced_at=row.get("vrm_last_synced_at"),
                )
            )

    # One query for every installation on this page, not N+1 (Bug 1's own
    # instruction — "prefer computing it once per installation list").
    suggestions = _monitoring_suggestions_by_installation()

    out = [
        VrmFleetInstallationOut(
            id_site=r["idSite"], name=r.get("name"), identifier=r.get("identifier"),
            links=links_by_installation.get(r["idSite"], []),
            suggested_fields=suggestions.get(r["idSite"]),
        )
        for r in records
    ]
    return VrmFleetInstallationsOut(installations=out)


@router.post("/link", response_model=VrmFleetLinkOut)
def post_link(body: VrmFleetLinkRequest) -> VrmFleetLinkOut:
    """Create-or-reuse on BOTH customer and site (PLAN_PHASE15.md §3.3) —
    unlike `vrm_link.py`'s customer connect flow, which only ever creates a
    *site* under an already-existing (self-serve, already-authenticated)
    customer. Nothing here re-validates the installation against Victron
    (unlike `vrm_link.py:post_connect()`'s re-validate-before-write step) —
    there is no customer-pasted token whose validity could have changed
    between two requests; the installation id came straight from this same
    router's own `get_installations()` moments earlier.
    """
    if bool(body.customer_id) == bool(body.new_customer_name):
        raise HTTPException(
            status_code=400,
            detail={"code": "exactly_one_customer_field_required",
                   "message": "Provide exactly one of customer_id or new_customer_name."},
        )

    if body.customer_id:
        customer = tenancy.get_customer(body.customer_id)
        customer_is_existing = True
    else:
        # upsert_customer() itself is create-or-reuse by slug — look the
        # slug up FIRST so the response can honestly say which one happened,
        # the same "site_is_existing" honesty VrmLinkSiteResult/
        # VrmLinkConnectOut already give the customer connect flow.
        slug = victron_ingest.slugify(body.new_customer_name)
        pre_existing = (_t("customers").select("id").eq("slug", slug)
                        .limit(1).execute().data)
        customer = victron_ingest.upsert_customer(body.new_customer_name)
        customer_is_existing = bool(pre_existing)

    existing_site = tenancy.find_customer_site(customer["id"], body.site_name_or_id)
    site_id = (existing_site["site_id"] if existing_site
              else victron_ingest.make_site_id(customer["slug"], body.site_name_or_id))

    site_fields = body.site_fields.model_dump(exclude_none=True)
    display_name = site_fields.pop("display_name", None) or body.site_name_or_id
    # Not part of SiteFieldsIn's whitelist (schemas.py's own comment:
    # vrm_installation_id is "derived, not caller-set") — set here,
    # programmatically, the one place that's actually true, same as
    # vrm_link.py:post_connect()'s equivalent line.
    site_fields["vrm_installation_id"] = body.vrm_installation_id
    site_fields["source"] = "vrm_api"
    site_fields["vrm_sync_enabled"] = True

    try:
        victron_ingest.upsert_site(customer["id"], site_id, display_name, **site_fields)
    except Exception as exc:  # noqa: BLE001 — translate the one expected
        # Postgres conflict (§1.1's UNIQUE (customer_id, vrm_installation_id))
        # into a typed, customer-safe 409 rather than a raw 500; anything
        # else re-raises to main.py's generic handler unchanged.
        msg = str(exc).lower()
        if "idx_vrm_sites_customer_installation" in msg or "vrm_installation_id" in msg:
            raise HTTPException(
                status_code=409,
                detail={"code": "installation_already_linked_to_customer",
                       "vrm_installation_id": body.vrm_installation_id},
            ) from None
        raise

    return VrmFleetLinkOut(
        customer_id=customer["id"], customer_is_existing=customer_is_existing,
        site_id=site_id, site_is_existing=bool(existing_site),
    )


@router.post("/sync", response_model=JobCreated)
def post_sync(body: VrmFleetSyncRequest, background_tasks: BackgroundTasks) -> JobCreated:
    """Same job machinery as `POST /v1/vrm-sync` (`jobs.create_job`/
    `jobs.run_job`, the shared `vrm_sync._do_sync()` work function) — no
    duplicated sync logic. The one real difference: no
    `tenancy.assert_owns_site()`, because there is no single owning
    "requesting customer" in this flow to check `site_id` against — this
    router looks the site up directly and uses whatever `customer_id` it
    already has (PLAN_PHASE15.md §3.3's own framing, restated in this
    module's docstring).
    """
    rows = _t("sites").select("*").eq("site_id", body.site_id).limit(1).execute().data
    if not rows:
        raise HTTPException(status_code=404, detail={"code": "no_such_site"})
    site = rows[0]

    token = _admin_token()

    # Hand-built, not body.model_dump() — same §2.5 rule 4 discipline
    # vrm_sync.py:post_sync() documents for the customer path (there is no
    # token field on VrmFleetSyncRequest to accidentally include here
    # either, but the admin token is read into a local variable just above,
    # and must never end up in this dict).
    job = jobs.create_job(
        "vrm_sync", customer_id=site["customer_id"], site_id=body.site_id,
        params={"site_id": body.site_id, "start": body.start, "end": body.end},
    )
    background_tasks.add_task(
        jobs.run_job, job["id"],
        lambda: _do_sync(site["customer_id"], site, body.start, body.end,
                         triggered_by="admin", token=token),
    )
    return JobCreated(job_id=job["id"])


# How many sites' VRM calls `post_refresh_snapshots()` runs at once. Small on
# purpose: each worker is one site's pair of sequential VRM requests, and
# Victron's API is throttled per token — 4 cuts a 13-site sweep to roughly a
# quarter of its time without a burst anyone would notice.
_SNAPSHOT_FETCH_WORKERS = 4


def _fetch_site_snapshot(site: dict, admin_token: str | None, diagnostics_out: dict | None = None,
                         alarm_log_out: dict | None = None) -> tuple[str, dict | None]:
    """Phase 1 of `post_refresh_snapshots()` for ONE site: resolve its token
    and fetch its live snapshot. Returns `("ok", snapshot)`, `("skipped",
    None)` (no installation id / no token / nothing published) or `("failed",
    None)` (unexpected error, already logged) — never raises, so one site can
    never take down the thread pool or the sweep."""
    id_site = site.get("vrm_installation_id")
    if id_site is None:
        return "skipped", None

    token: str | None = None
    try:
        token = secrets.read_customer_vrm_token(site["customer_id"])
    except Exception:  # noqa: BLE001 — a broken vault read for one customer
        # must not stop the rest of the sweep; fall through to the admin
        # token below, same as "never connected" would.
        logger.warning("vrm-fleet refresh-snapshots: could not read customer token for customer_id=%s",
                      site["customer_id"])
    token = token or admin_token
    if not token:
        return "skipped", None

    try:
        client = VrmRemoteClient(token)
        diagnostics = client.get_diagnostics(id_site)
        if diagnostics_out is not None:
            diagnostics_out[site["site_id"]] = diagnostics
        if alarm_log_out is not None:
            # Best effort: the log is extra to the snapshot, never a reason to lose it.
            try:
                alarm_log_out[site["site_id"]] = client.get_alarm_log(id_site)
            except Exception:  # noqa: BLE001
                logger.warning("vrm-fleet refresh-snapshots: alarm log unavailable for site %s", site["site_id"])
        snapshot = fetch_live_snapshot(client, id_site, site["site_id"],
                                      tz=site.get("timezone") or DEFAULT_TZ_NAME,
                                      diagnostics=diagnostics,
                                      alarm_log=(alarm_log_out or {}).get(site["site_id"]))
    except Exception:  # noqa: BLE001
        logger.exception("vrm-fleet refresh-snapshots: unexpected error for site %s", site["site_id"])
        return "failed", None

    return ("ok", snapshot) if snapshot is not None else ("skipped", None)


def _keep_site_samples(site: dict, admin_token: str | None, diagnostics: dict | None) -> bool:
    """Store one site's newest 15-minute readings. Never raises (one site must not stop the rest)."""
    try:
        token = None
        try:
            token = secrets.read_customer_vrm_token(site["customer_id"])
        except Exception:  # noqa: BLE001
            logger.warning("vrm-fleet samples: could not read customer token for customer_id=%s", site["customer_id"])
        token = token or admin_token
        if not token or site.get("vrm_installation_id") is None:
            return False
        samples_service.keep_fresh(VrmRemoteClient(token), site, diagnostics)
        return True
    except Exception:  # noqa: BLE001
        logger.warning("vrm-fleet samples: could not store the readings for site %s", site.get("site_id"), exc_info=True)
        return False


def _keep_samples_fresh(sites: list[dict], admin_token: str | None, diagnostics_by_site: dict[str, dict]) -> None:
    """Background step of the sweep: store every site's newest 15-minute readings, a few sites at a time."""
    started = time.monotonic()
    with ThreadPoolExecutor(max_workers=_SNAPSHOT_FETCH_WORKERS) as pool:
        done = list(pool.map(lambda s: _keep_site_samples(s, admin_token, diagnostics_by_site.get(s["site_id"])), sites))
    logger.info("vrm-fleet samples: stored for %d of %d sites in %.1fs", sum(done), len(sites), time.monotonic() - started)


def _sweep_sites() -> list[dict]:
    """The sites the live sweep covers: active VRM-API sites, EXCEPT shared ones. A shared site is an installation another account
    registered first (`vrm.sites.is_shared`, vrm_shared_sites.sql): that account already gets its live data and its alerts, so
    polling it again would only duplicate every notification. A database without the column yet has none."""
    columns = "site_id, customer_id, vrm_installation_id, timezone, system_type, reserve_soc_pct, latitude, longitude"
    try:
        rows = _t("sites").select(columns + ", is_shared").eq("source", "vrm_api").eq("active", True).execute().data or []
    except Exception:  # noqa: BLE001 — the column does not exist yet
        rows = _t("sites").select(columns).eq("source", "vrm_api").eq("active", True).execute().data or []
    return [r for r in rows if not r.get("is_shared")]


# The sweep takes 30-40 s (29 sites, 2-3 Victron calls each), and the external scheduler gives up on a response after 30 s,
# so it reported "Failed (timeout)" on every run although the sweep finished. The endpoint now answers at once and runs the
# sweep after the response; this guard keeps two sweeps from overlapping (a scheduler retry, a manual `?wait=true`).
_SWEEP_LOCK = threading.Lock()
_SWEEP_STARTED: float | None = None
_SWEEP_STALE_S = 10 * 60        # a sweep "running" for longer than this is assumed dead, not busy


def _claim_sweep() -> bool:
    global _SWEEP_STARTED
    with _SWEEP_LOCK:
        if _SWEEP_STARTED is not None and time.monotonic() - _SWEEP_STARTED < _SWEEP_STALE_S:
            return False
        _SWEEP_STARTED = time.monotonic()
        return True


def _release_sweep() -> None:
    global _SWEEP_STARTED
    with _SWEEP_LOCK:
        _SWEEP_STARTED = None


def _sweep_after_response() -> None:
    """The whole sweep, run after the scheduler already has its answer. Never raises (a background task has nobody to tell)."""
    try:
        _, keep_samples = _run_sweep()
        keep_samples()
    except Exception:  # noqa: BLE001
        logger.exception("vrm-fleet refresh-snapshots: the sweep failed")
    finally:
        _release_sweep()


@router.post("/refresh-snapshots", response_model=FleetSnapshotsRefreshOut)
def post_refresh_snapshots(background_tasks: BackgroundTasks, wait: bool = Query(False)) -> FleetSnapshotsRefreshOut:
    """Start the live-snapshot sweep. By default it answers at once (`status: "started"`) and the sweep runs after the response;
    `status: "busy"` means the previous sweep is still running, so this call did nothing. `?wait=true` runs it inside the request and
    returns the counts (`status: "done"`) — for manual runs where the numbers matter. The sweep itself is described in `_run_sweep`."""
    if not _claim_sweep():
        return FleetSnapshotsRefreshOut(status="busy", checked=0, refreshed=0, skipped=0, failed=0)
    if not wait:
        background_tasks.add_task(_sweep_after_response)
        return FleetSnapshotsRefreshOut(status="started", checked=0, refreshed=0, skipped=0, failed=0)
    try:
        out, keep_samples = _run_sweep()
    finally:
        _release_sweep()
    background_tasks.add_task(keep_samples)
    return out


def _run_sweep() -> tuple[FleetSnapshotsRefreshOut, Callable[[], None]]:
    """Fleet Dashboard Phase 2's live-snapshot sweep (2026-08-30) — meant
    to run every ~15 minutes via a GitHub Actions `cron:`, same shape as
    `billing-reconcile.yml`'s daily sweep. Synchronous, not a `vrm.jobs`
    row: this is a short, bounded, per-site loop (like `vrm_sync.py:
    post_run_due()`), not a long single-site render worth its own job
    record.

    Token per site, not one token for everything: a customer-connected
    site should be read with THAT CUSTOMER's own VRM credential (the same
    one `vrm_sync.py:post_sync()`'s "Sync now" already reads) — correct
    scoping, and it works even for an installation `VRM_ADMIN_TOKEN` was
    never granted to see. `VRM_ADMIN_TOKEN` is the fallback, for a site
    that only exists because it was linked through THIS router's own admin
    fleet flow, which never collects a customer token at all (`post_sync()`
    above always passes `token=VRM_ADMIN_TOKEN` explicitly, for the same
    reason). A site with neither is skipped, not failed — there is
    genuinely nothing to fetch it with.

    One site's failure never stops the sweep — same per-site isolation
    `vrm_sync.py:post_run_due()` already uses for exactly this reason.

    Live alarm/critical-alert state added 2026-09-01 (see
    `victron/vrm_live.py`'s module docstring for why): `fetch_live_snapshot()`
    below now folds each category's current state directly into this same
    snapshot row (`raw.alarms`/`raw.critical_alerts`) — a plain "is this
    present right now" read, not an episode/history record. The historical
    sync still owns `vrm.alarm_events`/`vrm.critical_alerts` for report/
    health-score purposes, untouched by this.

    Unexpected-silence anomaly detection added 2026-09-03 (Fleet Dashboard
    Phase 3b, PLAN_PHASE19_FLEET_P3.md §3 — see `victron/anomaly_silence.py`'s
    own module docstring for the full check). Same "reuse data this sweep
    already fetched, zero extra VRM API cost" reasoning as the live-alarm
    work above; this one is DB-only (no VRM call of its own), it just needs
    each site's PREVIOUS `site_snapshots` reading (for the 2-consecutive-
    check debounce) fetched BEFORE this loop's own upserts overwrite it, and
    each site's recent `vrm.energy_daily` rows (for the "should be
    producing" gate) — both batched in ONE query each for the whole sweep,
    not per-site, same "one query for the whole page, not N+1" discipline
    `_monitoring_suggestions_by_installation()` already uses above.
    """
    sites = _sweep_sites()
    admin_token = os.environ.get("VRM_ADMIN_TOKEN")
    site_ids = [s["site_id"] for s in sites]

    # Snapshot BEFORE this sweep's own upserts overwrite it — the "previous
    # check" half of anomaly_silence.py's debounce. `site_snapshots` is
    # latest-only (migration 031), so this is the only place that prior
    # reading is ever visible; read once for every site up front rather than
    # per-site inside the loop below (which would race against that same
    # site's own upsert a few lines down).
    previous_snapshots_by_site: dict[str, dict] = {}
    if site_ids:
        prev_rows = (_t("site_snapshots").select("site_id, captured_at, pv_power_w, load_power_w, soc_pct, raw")
                    .in_("site_id", site_ids).execute().data or [])
        previous_snapshots_by_site = {r["site_id"]: r for r in prev_rows}

    # This sweep's own view of each site's "should be producing" history —
    # see anomaly_silence.py's module docstring for exactly what this gates.
    # `_ANOMALY_ENERGY_LOOKBACK_DAYS` mirrors that module's own
    # `_LOOKBACK_DAYS` constant (restated here rather than imported so this
    # query's window can't silently drift out of sync with what that module
    # actually reads — same "OK to duplicate a small literal across a module
    # boundary, not OK to duplicate real logic" call this codebase already
    # makes elsewhere).
    energy_daily_by_site: dict[str, list[dict]] = {}
    if site_ids:
        lookback_date = (datetime.now(timezone.utc) - timedelta(days=_ANOMALY_ENERGY_LOOKBACK_DAYS)).date().isoformat()
        energy_rows = (_t("energy_daily").select("site_id, date, pv_kwh, grid_kwh, complete_day")
                      .in_("site_id", site_ids).gte("date", lookback_date).execute().data or [])
        for row in energy_rows:
            energy_daily_by_site.setdefault(row["site_id"], []).append(row)

    # Phase 1 — every site's vault read + VRM calls, a few at a time. This is
    # all network wait (one site is ~2 VRM round trips plus a vault lookup),
    # and run strictly one site after another the whole sweep took longer
    # than the 30s an external cron service allows a response (2026-10-05:
    # the scheduler reported "Failed (timeout)" on every run even though the
    # sweep itself finished). Each site gets its own VrmRemoteClient, so the
    # client's per-instance throttle is unaffected. Phase 2 below — the
    # database writes — stays sequential and unchanged.
    started = time.monotonic()
    diagnostics_by_site: dict[str, dict] = {}
    alarm_logs_by_site: dict[str, dict] = {}
    log_sink = alarm_logs_by_site if alarm_log_service.alarm_log_mode() == "on" else None
    with ThreadPoolExecutor(max_workers=_SNAPSHOT_FETCH_WORKERS) as pool:
        fetched = list(pool.map(lambda site: _fetch_site_snapshot(site, admin_token, diagnostics_by_site, log_sink), sites))

    refreshed, skipped, failed = 0, 0, 0
    for site, (status, snapshot) in zip(sites, fetched):
        if status == "failed":
            failed += 1
            continue
        if status == "skipped" or snapshot is None:
            skipped += 1
            continue

        # `updated_at DEFAULT now()` only fires on INSERT, not on the UPDATE
        # half of an upsert — found from `tools/run_migration_031.py`'s own
        # verification output, where a second upsert with different values
        # left `updated_at` frozen at its first-ever value. Set explicitly
        # on every write instead of relying on the column default.
        _t("site_snapshots").upsert({
            "site_id": site["site_id"], **snapshot,
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }).execute()
        refreshed += 1

        # Unexpected-silence check (Fleet Dashboard Phase 3b) — reads the
        # PRE-upsert previous reading captured above, and this site's own
        # recent energy_daily history; writes at most one vrm.site_anomalies
        # row. A failure here must not un-count a snapshot refresh that
        # already succeeded (nor stop the rest of the sweep) — logged and
        # skipped, same per-site isolation this whole loop already uses for
        # every other step.
        try:
            previous = previous_snapshots_by_site.get(site["site_id"])
            check_unexpected_silence(
                _t("site_anomalies"),
                site_id=site["site_id"],
                tz_name=site.get("timezone"),
                new_pv_power_w=snapshot.get("pv_power_w"),
                new_captured_at=snapshot.get("captured_at"),
                previous_pv_power_w=previous.get("pv_power_w") if previous else None,
                previous_captured_at=previous.get("captured_at") if previous else None,
                energy_daily_rows=energy_daily_by_site.get(site["site_id"], []),
            )
        except Exception:  # noqa: BLE001 — see this block's own comment above
            logger.exception("vrm-fleet refresh-snapshots: unexpected_silence check failed for site %s",
                             site["site_id"])

    # Per-device health (batteries / inverters / solar chargers), from the same diagnostics.
    # Walled off like the alerts below: a failure is logged and never costs the sweep.
    devices_by_site: dict[str, list[dict]] = {}
    if devices_service.devices_mode() == "on":
        try:
            devices_by_site = devices_service.run_pass(sites, diagnostics_by_site)
        except Exception:  # noqa: BLE001
            logger.exception("vrm-fleet refresh-snapshots: device pass failed (snapshots are unaffected)")

    # Victron's own alarm log: real overload trips for the alert pass, repeating warnings for the site pages.
    alarm_events_by_site: dict[str, list] = {}
    if alarm_logs_by_site:
        try:
            alarm_events_by_site = alarm_log_service.run_pass(sites, alarm_logs_by_site)
        except Exception:  # noqa: BLE001
            logger.exception("vrm-fleet refresh-snapshots: alarm log pass failed (snapshots are unaffected)")

    # Fleet alerts (offline / grid outage / low battery / alarms / VRM link / device fault).
    # Off unless ALERTS_MODE is set, and walled off from everything above: a
    # failure here is logged and ignored, never a failed or slow snapshot sweep.
    if alerts_service.alerts_mode() != "off":
        try:
            summary = alerts_service.run_alert_pass(
                sites=sites, fetched=fetched,
                previous_by_site=previous_snapshots_by_site, energy_by_site=energy_daily_by_site,
                devices_by_site=devices_by_site, alarm_events_by_site=alarm_events_by_site,
            )
            logger.info("vrm-fleet refresh-snapshots: alerts %s", summary)
        except Exception:  # noqa: BLE001
            logger.exception("vrm-fleet refresh-snapshots: alert pass failed (snapshots are unaffected)")
        # Notifications only go out for persisted alerts, and only on a channel
        # that is switched on (ALERTS_EMAIL and/or ALERTS_PUSH).
        if alerts_service.alerts_mode() == "live" and (alerts_delivery.email_mode() != "off" or alerts_push.push_enabled()):
            try:
                logger.info("vrm-fleet refresh-snapshots: alert notifications %s", alerts_delivery.deliver_pending())
            except Exception:  # noqa: BLE001
                logger.exception("vrm-fleet refresh-snapshots: alert notifications failed (snapshots are unaffected)")

    # Insight notices (the day's outlook, a great solar day, a storm with a low battery, high use): not alerts, every
    # kind is opt-in per customer. Walled off like the alerts: a failure is logged and never costs a sweep.
    if insight_notices_service.notices_mode() == "on":
        try:
            logger.info("vrm-fleet refresh-snapshots: insight notices %s", insight_notices_service.run_pass(
                sites=sites, fetched=fetched, previous_by_site=previous_snapshots_by_site))
            if alerts_delivery.email_mode() != "off" or alerts_push.push_enabled():
                logger.info("vrm-fleet refresh-snapshots: insight notifications %s", insight_notices_service.deliver())
        except Exception:  # noqa: BLE001
            logger.exception("vrm-fleet refresh-snapshots: insight notices failed (snapshots are unaffected)")

    # Admin fleet-health alerts (many sites silent, reads failing, sweep/history
    # stale). Off unless ALERTS_ADMIN is set; same rule as above: never costs a sweep.
    if admin_alerts.admin_mode() != "off":
        try:
            logger.info("vrm-fleet refresh-snapshots: admin alerts %s", admin_alerts.run_sweep_pass(fetched=fetched, site_ids=site_ids))
            if admin_alerts.admin_mode() == "on":
                logger.info("vrm-fleet refresh-snapshots: admin notifications %s", admin_alerts.deliver_pending())
        except Exception:  # noqa: BLE001
            logger.exception("vrm-fleet refresh-snapshots: admin alert pass failed (snapshots are unaffected)")

    # New systems in a VRM account (vrm_api/site_discovery.py): looked for about once an hour, on the sweep that falls in
    # the first quarter of the hour. Off with NEW_SITES=off. Like everything above, a failure never costs the sweep.
    if os.environ.get("NEW_SITES", "on").strip().lower() != "off" and datetime.now(timezone.utc).minute < 15:
        try:
            logger.info("vrm-fleet refresh-snapshots: new installations %s", site_discovery.run_pass())
            logger.info("vrm-fleet refresh-snapshots: new installation notifications %s", site_discovery.deliver())
        except Exception:  # noqa: BLE001
            logger.exception("vrm-fleet refresh-snapshots: new installation check failed (snapshots are unaffected)")

    logger.info("vrm-fleet refresh-snapshots: checked=%d refreshed=%d skipped=%d failed=%d in %.1fs",
                len(sites), refreshed, skipped, failed, time.monotonic() - started)
    # Keep the stored 15-minute copy current — after the response, so the extra Victron calls never count against the
    # scheduler's 30-second limit. Pages then read the copy instead of asking Victron.
    return (FleetSnapshotsRefreshOut(status="done", checked=len(sites), refreshed=refreshed, skipped=skipped, failed=failed),
            lambda: _keep_samples_fresh(sites, admin_token, diagnostics_by_site))


@router.post("/detect-anomalies-daily", response_model=FleetAnomalyDetectDailyOut)
def post_detect_anomalies_daily() -> FleetAnomalyDetectDailyOut:
    """Fleet Dashboard Phase 3a ("quiet drift") + Phase 3c ("underperformance
    vs. design") + Phase 3d ("incomplete charging") anomaly detection —
    3a/3c added 2026-09-03 (PLAN_PHASE19_FLEET_P3.md §4/§5 — see
    `victron/anomaly_drift.py`'s own module docstring for the full checks),
    3d added the same day once those three were live (see
    `victron/anomaly_battery.py`'s own module docstring — needs no PVGIS/
    coordinates at all, unlike 3a/3c, so it runs for every site regardless
    of the lat/lon gate below). Sibling of `post_refresh_snapshots()` above
    (same per-site isolation, same "one query for the whole sweep, not N+1"
    batching of `vrm.energy_daily`), but NOT hooked into that ~15-minute
    live sweep — all three read `vrm.
    energy_daily`, which is daily-grain and only actually advances once per
    site per day (via `vrm_sync.py:post_run_due()`'s own due-ness gate), so
    running this on the same 15-minute cadence would just recompute an
    identical result ~96 times a day for nothing.

    Meant to be called once daily, piggybacking on the existing daily sync
    cadence per PLAN_PHASE19_FLEET_P3.md §4 point 4 / §5 ("same cadence as
    3a") — wired into `.github/workflows/scheduled-reports.yml`, right after
    that workflow's own "Sync due VRM-API sites" step, the same job that
    already keeps `vrm.energy_daily` current. That workflow's own cron is
    hourly, not daily (§0 of that file's own comment explains why: coarser
    per-site local-hour scheduling doesn't mean anything at daily
    granularity) — calling this endpoint on every one of those hourly ticks
    is harmless, not wasteful in any way that matters: `vrm.energy_daily`
    itself only changes once a day per site (same due-ness gate above), so
    every call before that day's sync lands just recomputes the same
    result idempotently, and each check's own Supabase read/write cost is
    trivial next to a VRM API call. This is a real, deliberate choice, not
    an oversight — building a literal once-daily-only trigger would need
    this workflow to track its own last-run date somewhere, additional
    state for no behavioral gain over "safe to call more often than it
    needs to matter."

    One site's failure never stops the sweep — same per-site isolation
    `post_refresh_snapshots()` above and `vrm_sync.py:post_run_due()` both
    already use for exactly this reason.
    """
    sites = (_t("sites").select("site_id, system_type, latitude, longitude, pv_kwp")
            .eq("source", "vrm_api").eq("active", True).execute().data or [])
    site_ids = [s["site_id"] for s in sites]

    # One query for the whole sweep, not per-site — same discipline
    # post_refresh_snapshots() already uses for its own energy_daily_by_site.
    # `battery_reached_float` is only for check_incomplete_charging() (3d)
    # below — the PVGIS-based checks never touch it.
    energy_daily_by_site: dict[str, list[dict]] = {}
    if site_ids:
        lookback_date = (datetime.now(timezone.utc) - timedelta(days=_DRIFT_ENERGY_LOOKBACK_DAYS)).date().isoformat()
        energy_rows = (_t("energy_daily").select("site_id, date, pv_kwh, max_soc, complete_day, battery_reached_float")
                      .in_("site_id", site_ids).gte("date", lookback_date).execute().data or [])
        for row in energy_rows:
            energy_daily_by_site.setdefault(row["site_id"], []).append(row)
    # A grid site that may not export (or only up to a limit; the GX settings the live sweep stores) holds its panels back
    # once the battery is full: those days say nothing about the panels, so the solar checks leave them out.
    capped_sites: set[str] = set()
    if site_ids:
        for snap in _t("site_snapshots").select("site_id, raw").in_("site_id", site_ids).execute().data or []:
            if export_policy.capped((snap.get("raw") or {}).get("export") if isinstance(snap.get("raw"), dict) else None):
                capped_sites.add(snap["site_id"])

    checked, skipped, failed = 0, 0, 0
    for site in sites:
        checked += 1
        rows = energy_daily_by_site.get(site["site_id"], [])

        # 3d (incomplete_charging) needs no PVGIS/coordinates at all — runs
        # for every site regardless of the lat/lon gate below, unlike 3a/3c.
        try:
            check_incomplete_charging(
                _t("site_anomalies"), site_id=site["site_id"],
                system_type=site.get("system_type") or "hybrid", energy_daily_rows=rows,
            )
        except Exception:  # noqa: BLE001 — one site's failure must not stop the rest of the sweep
            logger.exception("vrm-fleet detect-anomalies-daily: incomplete_charging check failed for site %s",
                             site["site_id"])
            failed += 1

        if site["site_id"] in capped_sites and site.get("system_type") != "off_grid":
            rows = [r for r in rows if not (r.get("battery_reached_float") is True
                                            or (r.get("max_soc") is not None and float(r["max_soc"]) >= 98))]

        lat, lon = site.get("latitude"), site.get("longitude")
        if lat is None or lon is None:
            # Neither PVGIS-based check can derive a shape at all without
            # coordinates -- both 3a (which otherwise needs no pv_kwp) and
            # 3c are equally blocked. Counted once here rather than twice
            # (once per check) so "skipped" means "this site, this sweep,"
            # not "this site-check pair."
            skipped += 1
            continue

        try:
            check_quiet_drift(
                _t("site_anomalies"), site_id=site["site_id"],
                lat=float(lat), lon=float(lon), energy_daily_rows=rows,
            )
        except Exception:  # noqa: BLE001 — one site's failure must not stop the rest of the sweep
            logger.exception("vrm-fleet detect-anomalies-daily: quiet_drift check failed for site %s",
                             site["site_id"])
            failed += 1

        pv_kwp = site.get("pv_kwp")
        try:
            check_underperformance(
                _t("site_anomalies"), site_id=site["site_id"],
                lat=float(lat), lon=float(lon),
                pv_kwp=float(pv_kwp) if pv_kwp is not None else None,
                energy_daily_rows=rows,
            )
        except Exception:  # noqa: BLE001 — see this block's own comment above
            logger.exception("vrm-fleet detect-anomalies-daily: underperformance check failed for site %s",
                             site["site_id"])
            failed += 1

    # Free fallback watchdog: even with no dedicated admin-check job, a dead
    # sweep or history sync is noticed once a day, when this job runs.
    if admin_alerts.admin_mode() != "off":
        try:
            admin_alerts.run_watchdog_pass()
            if admin_alerts.admin_mode() == "on":
                admin_alerts.deliver_pending()
        except Exception:  # noqa: BLE001
            logger.exception("vrm-fleet detect-anomalies-daily: admin watchdog failed (anomaly checks are unaffected)")

    return FleetAnomalyDetectDailyOut(checked=checked, skipped=skipped, failed=failed)


@router.get("/site-shape", response_model=SiteShapeOut)
def get_site_shape(
    site_id: str = Query(...),
    range: Literal["today", "week", "month"] = Query(...),
) -> SiteShapeOut:
    """Fleet Dashboard Phase 2.5 (2026-08-30) — one site's hour-of-day
    PV/load/battery/grid shape, computed fresh from VRM on every call
    (`victron/vrm_shape.py`; see that module's own docstring for the
    "confirmed 180+ days of real 15-min history" finding this is built on).
    Never stored — this is the on-demand alternative to a new accumulating
    snapshot-history table, cheaper for a fleet this size.

    Same site lookup / token resolution as `post_refresh_snapshots()`
    above: a customer-connected site reads with that customer's own VRM
    credential, `VRM_ADMIN_TOKEN` is the fallback for an admin-fleet-linked
    site. 404 for a site this API doesn't know as `source='vrm_api'` — a
    CSV-only site or an unknown `site_id` has nothing this endpoint could
    ever answer.
    """
    row = (_t("sites").select("site_id, customer_id, vrm_installation_id, timezone, source")
          .eq("site_id", site_id).limit(1).execute().data)
    if not row or row[0].get("source") != "vrm_api" or row[0].get("vrm_installation_id") is None:
        raise HTTPException(status_code=404, detail={"code": "site_not_found"})
    site = row[0]

    token: str | None = None
    try:
        token = secrets.read_customer_vrm_token(site["customer_id"])
    except Exception:  # noqa: BLE001 — see post_refresh_snapshots()'s own try/except
        logger.warning("vrm-fleet site-shape: could not read customer token for customer_id=%s",
                      site["customer_id"])
    token = token or os.environ.get("VRM_ADMIN_TOKEN")

    # Read from the stored 15-minute copy, which the sweep keeps fresh. A token only lets a copy that is clearly behind be
    # topped up (or read live if there is no copy); without one the stored readings are served as they are.
    shape = samples_service.site_shape(VrmRemoteClient(token) if token else None, site, range)
    if not token and all(v is None for v in shape["load"]) and all(v is None for v in shape["solar"]):
        raise HTTPException(status_code=409, detail={"code": "no_vrm_token_available"})
    return SiteShapeOut(**shape)


@router.get("/site-savings", response_model=SiteSavingsOut)
def get_site_savings(
    site_id: str = Query(...),
    range: Literal["today", "week", "month"] = Query(...),
) -> SiteSavingsOut:
    """Fleet Dashboard Phase 2.5 (2026-08-31) — estimated savings for one
    site over today/the last 7 days/the last 30 days. A thin wrapper around
    `victron/vrm_savings.py:fetch_site_savings()`, which itself only calls
    `victron/savings.py:compute_weekly_savings()` — the exact function the
    PDF report already uses (real ARESEP-blended CR tariff, or a site's own
    configured flat `savings_rate`/`savings_currency` elsewhere). No new
    tariff math lives here or in that wrapper.

    404 for the same reason `get_site_shape()` above does — a CSV-only site
    or an unknown `site_id` isn't something this endpoint can ever answer
    for, regardless of what savings math it might otherwise support.
    """
    row = _t("sites").select("site_id, source").eq("site_id", site_id).limit(1).execute().data
    if not row or row[0].get("source") != "vrm_api":
        raise HTTPException(status_code=404, detail={"code": "site_not_found"})

    result = fetch_site_savings(site_id, range_key=range)
    if result is None:
        return SiteSavingsOut(amount=None, currency=None, basis_count=None, days_with_data=0)
    return SiteSavingsOut(**result)
