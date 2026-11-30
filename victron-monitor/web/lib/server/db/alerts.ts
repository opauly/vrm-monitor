import 'server-only';

// Customer-scoped reads/writes for `/app/alerts` (fleet alerts, Phase 3).
// Every function takes `customerId` from the session — never from the client.
// The alerts themselves are written by the Python sweep, not here: this module
// only reads them and saves the customer's own preferences.
//
// Tolerates the tables not existing yet (SQL not run): reads return "nothing /
// defaults" so deploying the web app ahead of the migration cannot break
// every page that calls `countOpenAlerts()` (the nav badge, on every /app
// page). A SAVE against a missing table still fails loudly.
import { getSupabaseAdmin } from '@/lib/server/supabase';
import type { AlertKind, AlertPreference, AlertRecord, AlertWithSite, InsightKind, PreferenceKind } from './types';

export const ALERT_KINDS: readonly AlertKind[] = ['site_offline', 'grid_outage', 'low_battery', 'system_alarm', 'vrm_link_broken', 'device_fault', 'generator_use'];

/** Heads-ups and tips (`victron/insight_notices.py`): not problems, so they get their own group in the settings. */
export const INSIGHT_KINDS: readonly InsightKind[] = ['daily_briefing', 'solar_day', 'storm_battery', 'high_usage', 'usage_day'];

/** Everything the settings page saves. */
export const PREFERENCE_KINDS: readonly PreferenceKind[] = [...ALERT_KINDS, ...INSIGHT_KINDS];

/** Kinds that are off until the customer switches them on (matches `DEFAULT_OFF_KINDS` in victron/alerts.py; every insight is opt-in). */
const DEFAULT_OFF_KINDS: readonly PreferenceKind[] = ['generator_use', ...INSIGHT_KINDS];

const DEFAULT_PREFERENCE: AlertPreference = { enabled: true, email: true, push: true };

// 42P01 = Postgres "undefined_table"; PGRST205 = PostgREST "not in schema cache".
function isMissingTable(error: { code?: string } | null): boolean {
  return error?.code === '42P01' || error?.code === 'PGRST205';
}

async function attachSites(customerId: string, alerts: AlertRecord[]): Promise<AlertWithSite[]> {
  const siteIds = [...new Set(alerts.map((a) => a.site_id).filter((id): id is string => !!id))];
  const sites = new Map<string, { display_name: string; timezone: string | null }>();
  if (siteIds.length > 0) {
    const { data, error } = await getSupabaseAdmin()
      .schema('vrm')
      .from('sites')
      .select('site_id, display_name, timezone')
      .eq('customer_id', customerId)
      .in('site_id', siteIds);
    if (error) throw error;
    for (const s of data ?? []) sites.set(s.site_id as string, { display_name: s.display_name as string, timezone: (s.timezone as string | null) ?? null });
  }
  return alerts.map((a) => ({
    ...a,
    site_name: a.site_id ? (sites.get(a.site_id)?.display_name ?? a.site_id) : null,
    site_timezone: a.site_id ? (sites.get(a.site_id)?.timezone ?? null) : null,
  }));
}

/** Open alerts, most severe then most recent first. */
export async function listOpenAlerts(customerId: string): Promise<AlertWithSite[]> {
  const { data, error } = await getSupabaseAdmin()
    .schema('vrm')
    .from('alerts')
    .select('id, customer_id, site_id, kind, severity, status, opened_at, resolved_at, detail')
    .eq('customer_id', customerId)
    .eq('status', 'open')
    .order('opened_at', { ascending: false });
  if (error) {
    if (isMissingTable(error)) return [];
    throw error;
  }
  const rows = (data ?? []) as AlertRecord[];
  rows.sort((a, b) => Number(b.severity === 'critical') - Number(a.severity === 'critical'));
  return attachSites(customerId, rows);
}

/** Alerts resolved within the last `days` days, newest first. */
export async function listRecentResolvedAlerts(customerId: string, days = 14, limit = 30): Promise<AlertWithSite[]> {
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
  const { data, error } = await getSupabaseAdmin()
    .schema('vrm')
    .from('alerts')
    .select('id, customer_id, site_id, kind, severity, status, opened_at, resolved_at, detail')
    .eq('customer_id', customerId)
    .eq('status', 'resolved')
    .gte('resolved_at', since)
    .order('resolved_at', { ascending: false })
    .limit(limit);
  if (error) {
    if (isMissingTable(error)) return [];
    throw error;
  }
  return attachSites(customerId, (data ?? []) as AlertRecord[]);
}

/** One site's alerts — ongoing ones and those opened in the last `days` — newest first, for the site page's
 * Alerts tab. `customerId` scopes a customer's read; the admin passes null and sees the site's alerts whoever
 * they went to, with the copies sent to more than one account shown once. */
export async function listSiteAlerts(siteId: string, customerId: string | null, days = 30, limit = 50): Promise<AlertRecord[]> {
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
  let query = getSupabaseAdmin()
    .schema('vrm')
    .from('alerts')
    .select('id, customer_id, site_id, kind, severity, status, opened_at, resolved_at, detail')
    .eq('site_id', siteId)
    .or(`opened_at.gte.${since},status.eq.open`);
  if (customerId) query = query.eq('customer_id', customerId);
  const { data, error } = await query.order('opened_at', { ascending: false }).limit(limit * 2);
  if (error) {
    if (isMissingTable(error)) return [];
    throw error;
  }
  const seen = new Set<string>();
  const out: AlertRecord[] = [];
  for (const row of (data ?? []) as AlertRecord[]) {
    const key = `${row.kind}|${row.opened_at.slice(0, 16)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(row);
  }
  return out.slice(0, limit);
}

/** Number of open alerts — the nav badge. Never throws: a badge is not worth
 * breaking a page over. */
export async function countOpenAlerts(customerId: string): Promise<number> {
  try {
    const { count, error } = await getSupabaseAdmin()
      .schema('vrm')
      .from('alerts')
      .select('id', { count: 'exact', head: true })
      .eq('customer_id', customerId)
      .eq('status', 'open');
    if (error) return 0;
    return count ?? 0;
  } catch {
    return 0;
  }
}

/** One entry per kind; kinds with no saved row get the defaults (everything on, except the kinds that start off). */
export async function getAlertPreferences(customerId: string): Promise<Record<PreferenceKind, AlertPreference>> {
  const result = Object.fromEntries(
    PREFERENCE_KINDS.map((k) => [k, { ...DEFAULT_PREFERENCE, enabled: !DEFAULT_OFF_KINDS.includes(k) }]),
  ) as Record<PreferenceKind, AlertPreference>;
  // `push` came with the phone-notification migration; if only the earlier one
  // has run, the column is missing and the read falls back to the columns that
  // exist — the saved enabled/email choices must still show.
  type PrefRow = { kind: string; enabled: boolean; email: boolean; push?: boolean };
  const table = () => getSupabaseAdmin().schema('vrm').from('alert_preferences');
  const first = await table().select('kind, enabled, email, push').eq('customer_id', customerId);
  let data = first.data as PrefRow[] | null;
  let error: { code?: string } | null = first.error;
  if (error && !isMissingTable(error)) {
    const second = await table().select('kind, enabled, email').eq('customer_id', customerId);
    data = second.data as PrefRow[] | null;
    error = second.error;
  }
  if (error) {
    if (isMissingTable(error)) return result;
    throw error;
  }
  for (const row of data ?? []) {
    if ((PREFERENCE_KINDS as readonly string[]).includes(row.kind)) {
      result[row.kind as PreferenceKind] = { enabled: row.enabled, email: row.email, push: row.push ?? true };
    }
  }
  return result;
}

/** Saves every kind. The alert kinds go first and on their own, so a database that has not been given the newer insight kinds yet
 * (their SQL not run) still keeps the alert choices, and only the insight part fails. */
export async function saveAlertPreferences(customerId: string, prefs: Record<PreferenceKind, AlertPreference>): Promise<void> {
  const now = new Date().toISOString();
  const toRows = (kinds: readonly PreferenceKind[]) =>
    kinds.map((kind) => ({
      customer_id: customerId,
      kind,
      enabled: prefs[kind].enabled,
      email: prefs[kind].email,
      push: prefs[kind].push,
      updated_at: now,
    }));
  const table = () => getSupabaseAdmin().schema('vrm').from('alert_preferences');
  for (const kinds of [ALERT_KINDS, INSIGHT_KINDS] as const) {
    const rows = toRows(kinds);
    let { error } = await table().upsert(rows, { onConflict: 'customer_id,kind' });
    if (error && !isMissingTable(error) && error.code !== '23514') {
      // The `push` column may not exist yet (migration not run): save the rest
      // rather than failing the whole settings page.
      ({ error } = await table().upsert(
        rows.map((row) => ({ customer_id: row.customer_id, kind: row.kind, enabled: row.enabled, email: row.email, updated_at: row.updated_at })),
        { onConflict: 'customer_id,kind' },
      ));
    }
    if (error) throw error;
  }
}
