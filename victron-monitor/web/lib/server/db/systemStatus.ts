import 'server-only';

// ADMIN-ONLY (same rule as `admin.ts`): cross-customer, read only by `app/(admin)/admin/status`.
//
// What /admin/status shows: the watchdog's own results (vrm_watchdog.sql — it runs inside Supabase every 5 minutes and emails
// when something fails), plus how recently each piece of background work last wrote something. The watchdog is what alerts;
// this page is where to look when an email arrives, or before one would.
import { getSupabaseAdmin } from '@/lib/server/supabase';

export type Health = 'ok' | 'warn' | 'fail' | 'unknown';

export type WatchdogCheck = {
  check_key: string;
  label: string;
  status: Health;
  detail: string | null;
  status_since: string | null;
  checked_at: string | null;
};

export type WatchdogIncident = {
  id: number;
  check_key: string;
  opened_at: string;
  resolved_at: string | null;
  detail: string | null;
};

export type PipelineKey =
  | 'sweep'
  | 'history'
  | 'weather'
  | 'forecast'
  | 'daily_sync'
  | 'ai'
  | 'reports'
  | 'push'
  | 'vrm_tokens'
  | 'billing'
  | 'jobs';

export type Pipeline = {
  key: PipelineKey;
  status: Health;
  /** When it last wrote something. */
  last: string | null;
  /** Problems found in the last 7 days (failed runs, errors). */
  problems: number;
};

export type SystemStatus = {
  watchdog: {
    enabled: boolean;
    emails: string[];
    checks: WatchdogCheck[];
    incidents: WatchdogIncident[];
    lastRun: string | null;
  } | null;
  pipelines: Pipeline[];
  db: { bytes: number; limitMb: number } | null;
  openSystemAlerts: number | null;
  /** When this was read (ms), so the page can say "5 min ago" without reading the clock itself. */
  now: number;
};

const H = 3600_000;

/** Older than `warnH` hours is a warning, older than `failH` a failure. */
function byAge(last: string | null, warnH: number, failH: number, now: number): Health {
  if (!last) return 'unknown';
  const age = now - new Date(last).getTime();
  return age > failH * H ? 'fail' : age > warnH * H ? 'warn' : 'ok';
}

async function latest(table: string, column: string): Promise<string | null> {
  const { data, error } = await getSupabaseAdmin()
    .schema('vrm')
    .from(table)
    .select(column)
    .not(column, 'is', null)
    .order(column, { ascending: false })
    .limit(1);
  if (error) return null;
  const row = (data?.[0] ?? null) as unknown as Record<string, string> | null;
  return row ? row[column] : null;
}

async function countSince(table: string, since: string, apply: (q: any) => any): Promise<number> { // eslint-disable-line @typescript-eslint/no-explicit-any
  const base = getSupabaseAdmin().schema('vrm').from(table).select('*', { count: 'exact', head: true });
  const { count, error } = await apply(base).gte(table === 'billing_events' ? 'received_at' : 'created_at', since);
  return error ? 0 : count ?? 0;
}

async function readWatchdog(): Promise<SystemStatus['watchdog']> {
  const db = getSupabaseAdmin().schema('vrm');
  const [settings, checks, incidents] = await Promise.all([
    db.from('watchdog_settings').select('enabled, alert_emails').limit(1).maybeSingle(),
    db.from('watchdog_checks').select('check_key, label, status, detail, status_since, checked_at'),
    db.from('watchdog_incidents').select('id, check_key, opened_at, resolved_at, detail').order('opened_at', { ascending: false }).limit(25),
  ]);
  if (settings.error || checks.error) return null;
  const rows = (checks.data ?? []) as WatchdogCheck[];
  const order = ['data', 'render', 'cronjob', 'resend'];
  const rank = (k: string) => (order.includes(k) ? order.indexOf(k) : order.length);
  rows.sort((a, b) => rank(a.check_key) - rank(b.check_key));
  const lastRun = rows.reduce<string | null>((m, r) => (r.checked_at && (!m || r.checked_at > m) ? r.checked_at : m), null);
  return {
    enabled: Boolean(settings.data?.enabled),
    emails: (settings.data?.alert_emails as string[] | null) ?? [],
    checks: rows,
    incidents: (incidents.data ?? []) as WatchdogIncident[],
    lastRun,
  };
}

async function readDb(): Promise<SystemStatus['db']> {
  const db = getSupabaseAdmin().schema('vrm');
  const [size, settings] = await Promise.all([db.rpc('system_db_size'), db.from('watchdog_settings').select('db_limit_mb').limit(1).maybeSingle()]);
  if (size.error || typeof size.data !== 'number') return null;
  return { bytes: size.data, limitMb: (settings.data?.db_limit_mb as number | undefined) ?? 500 };
}

async function readTokens(): Promise<{ last: string | null; failing: number }> {
  const { data, error } = await getSupabaseAdmin()
    .schema('vrm')
    .from('customers')
    .select('vrm_token_added_at, vrm_token_revoked_at, vrm_token_last_checked_at, vrm_token_last_ok_at');
  if (error) return { last: null, failing: 0 };
  let last: string | null = null;
  let failing = 0;
  for (const c of data ?? []) {
    if (!c.vrm_token_added_at || c.vrm_token_revoked_at || !c.vrm_token_last_checked_at) continue;
    if (!last || c.vrm_token_last_checked_at > last) last = c.vrm_token_last_checked_at;
    if (!c.vrm_token_last_ok_at || c.vrm_token_last_ok_at < c.vrm_token_last_checked_at) failing += 1;
  }
  return { last, failing };
}

async function readPush(): Promise<{ last: string | null; failing: boolean }> {
  const [ok, bad] = await Promise.all([latest('push_subscriptions', 'last_success_at'), latest('push_subscriptions', 'last_failure_at')]);
  return { last: ok, failing: Boolean(bad && (!ok || bad > ok)) };
}

/** The API's own alerts about the monitor (vrm.admin_alerts); `null` while that table is not created yet. */
async function openSystemAlerts(): Promise<number | null> {
  // Not a head/count request: those come back without an error when the table is missing.
  const { data, error } = await getSupabaseAdmin().schema('vrm').from('admin_alerts').select('id').eq('status', 'open').limit(100);
  return error ? null : (data ?? []).length;
}

export async function getSystemStatus(): Promise<SystemStatus> {
  const now = Date.now();
  const week = new Date(now - 7 * 24 * H).toISOString();

  const [watchdog, db, alerts, sweep, history, weather, forecast, dailySync, ai, lastReport, tokens, push, lastBilling, reportFails, billingFails, jobFails, lastJob] =
    await Promise.all([
      readWatchdog().catch(() => null),
      readDb().catch(() => null),
      openSystemAlerts().catch(() => null),
      latest('site_snapshots', 'updated_at'),
      latest('site_samples', 'ts'),
      latest('weather_hourly', 'fetched_at'),
      latest('site_forecasts', 'generated_at'),
      latest('sites', 'vrm_last_synced_at'),
      latest('ai_summaries', 'created_at'),
      latest('report_runs', 'created_at'),
      readTokens(),
      readPush(),
      latest('billing_events', 'received_at'),
      countSince('report_runs', week, (q) => q.or('status.eq.failed,email_status.eq.failed')),
      countSince('billing_events', week, (q) => q.not('error', 'is', null)),
      countSince('jobs', week, (q) => q.eq('status', 'failed')),
      latest('jobs', 'created_at'),
    ]);

  const pipelines: Pipeline[] = [
    { key: 'sweep', last: sweep, status: byAge(sweep, 0.6, 2, now), problems: 0 },
    { key: 'history', last: history, status: byAge(history, 2, 6, now), problems: 0 },
    { key: 'weather', last: weather, status: byAge(weather, 8, 24, now), problems: 0 },
    { key: 'forecast', last: forecast, status: byAge(forecast, 3, 12, now), problems: 0 },
    { key: 'daily_sync', last: dailySync, status: byAge(dailySync, 30, 54, now), problems: 0 },
    { key: 'ai', last: ai, status: byAge(ai, 30, 54, now), problems: 0 },
    { key: 'reports', last: lastReport, status: reportFails > 0 ? 'warn' : 'ok', problems: reportFails },
    { key: 'push', last: push.last, status: push.failing ? 'warn' : 'ok', problems: push.failing ? 1 : 0 },
    { key: 'vrm_tokens', last: tokens.last, status: tokens.failing > 0 ? 'warn' : 'ok', problems: tokens.failing },
    { key: 'billing', last: lastBilling, status: billingFails > 0 ? 'warn' : 'ok', problems: billingFails },
    { key: 'jobs', last: lastJob, status: jobFails > 0 ? 'warn' : 'ok', problems: jobFails },
  ];

  // The watchdog itself is checked here too: it runs every 5 minutes, so a last run older than 15 means it stopped.
  if (watchdog && watchdog.lastRun && now - new Date(watchdog.lastRun).getTime() > 15 * 60_000) {
    watchdog.checks = watchdog.checks.map((c) => ({ ...c, status: 'unknown' as Health }));
  }

  return { watchdog, pipelines, db, openSystemAlerts: alerts, now };
}
