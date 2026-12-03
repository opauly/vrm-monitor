'use client';

import { useEffect, useState } from 'react';
import { t, type Lang, type StringKey } from '@/lib/i18n/strings';
import type { ForecastOut } from '@/lib/server/pipeline';
import styles from './ForecastPanel.module.css';

// "Tonight & tomorrow" on a site page: how long the battery should last tonight,
// what tomorrow's weather means for solar, and a few practical tips. Everything
// shown is an ESTIMATE from a weather forecast plus this system's own history
// (see victron/forecast.py) and is labelled so. Fetched client-side because a stale
// forecast is rebuilt on demand; when there is nothing to show (switched off, no
// location for the site, weather unreachable) nothing is rendered.

type Available = Extract<ForecastOut, { available: true }>;
type State = { status: 'loading' } | { status: 'hidden' } | { status: 'ready'; forecast: Available };

const hhmm = (iso: string) => iso.slice(11, 16);
// "2026-10-14" -> "10-14-2026" (English) / "14-10-2026" (Spanish): the site's own calendar
// date, so the panel says exactly which night and which day it is about.
const dateLabel = (iso: string, lang: Lang) => {
  const [y, m, d] = iso.split('-');
  return lang === 'es' ? `${d}-${m}-${y}` : `${m}-${d}-${y}`;
};
const fill = (text: string, values: Record<string, string | number | null | undefined>) =>
  Object.entries(values).reduce((out, [k, v]) => out.replaceAll(`{${k}}`, v === null || v === undefined ? '—' : String(v)), text);

/** `embedded`: a section of the site page's Outlook card (no card of its own). */
export function ForecastPanel({ lang, endpoint, embedded = false }: { lang: Lang; endpoint: string; embedded?: boolean }) {
  const [state, setState] = useState<State>({ status: 'loading' });

  useEffect(() => {
    let active = true;
    // Building a forecast calls a weather service (and VRM once a day), so the first try can time out while
    // the server still finishes it: try once more shortly after before giving up and showing nothing.
    const load = (attemptsLeft: number): void => {
      fetch(endpoint)
        .then((r) => (r.ok ? (r.json() as Promise<ForecastOut>) : Promise.reject(new Error('fetch failed'))))
        .then((data) => active && setState(data.available ? { status: 'ready', forecast: data } : { status: 'hidden' }))
        .catch(() => {
          if (!active) return;
          if (attemptsLeft > 0) setTimeout(() => load(attemptsLeft - 1), 5000);
          else setState({ status: 'hidden' });
        });
    };
    load(1);
    return () => {
      active = false;
    };
  }, [endpoint]);

  if (state.status === 'hidden') return null;
  // Inside the Outlook card a part is a plain block: the site's base styles pad every <section> for the marketing pages.
  const Box = embedded ? 'div' : 'section';
  if (state.status === 'loading') {
    return (
      <Box className={embedded ? styles.section : styles.card} aria-busy="true">
        <div className={embedded ? styles.sectionLabel : styles.label}>{t(lang, 'forecast_title')}</div>
        <div className={styles.muted}>{t(lang, 'forecast_loading')}</div>
      </Box>
    );
  }

  const { forecast } = state;
  const { tomorrow, backup, tomorrow_battery: battery } = forecast;
  const solar = tomorrow.solar;
  // Grid-tied with the grid up, the battery figure is a what-if, said plainly and never in warning colour.
  const whatIf = forecast.backup_scenario !== 'now';
  // Each tip sits under the column it is about, so a tip on tomorrow's sun never looks like part of tonight.
  // A storm tip covers both, and goes under the two.
  const TONIGHT = ['backup_short'];
  const TOMORROW = ['low_solar_tomorrow', 'high_solar_tomorrow', 'battery_wont_fill'];
  const tonightTips = backup ? forecast.advice.filter((a) => TONIGHT.includes(a.code)) : [];
  const tomorrowTips = forecast.advice.filter((a) => TOMORROW.includes(a.code));
  const general = forecast.advice.filter((a) => !tonightTips.includes(a) && !tomorrowTips.includes(a));
  const tips = (items: typeof forecast.advice) =>
    items.length > 0 && (
      <ul className={`${styles.advice} ${styles.columnTips}`}>
        {items.map((item) => (
          <li key={item.code}>{fill(t(lang, `forecast_advice_${item.code}` as StringKey), item.params)}</li>
        ))}
      </ul>
    );
  const vs = solar?.vs_typical_pct ?? null;
  const updated = new Date(forecast.generated_at).toLocaleTimeString(lang === 'es' ? 'es-CR' : 'en-US', { hour: '2-digit', minute: '2-digit' });

  return (
    <Box className={embedded ? styles.section : styles.card}>
      <div className={embedded ? styles.sectionLabel : styles.label}>{t(lang, 'forecast_title')}</div>
      <div className={styles.columns}>
        {backup && (
          <div className={styles.block}>
            <div className={styles.blockTitle}>
              {whatIf ? t(lang, 'forecast_if_grid_fails') : `${t(lang, 'forecast_tonight')} (${dateLabel(forecast.today.date, lang)})`}
            </div>
            {whatIf ? (
              <div className={styles.big}>
                {backup.reaches_sunrise
                  ? fill(t(lang, 'forecast_whatif_ok'), { time: hhmm(backup.until_sunrise), soc: backup.soc_at_sunrise_pct })
                  : fill(t(lang, 'forecast_whatif_short'), { time: backup.empty_at ? hhmm(backup.empty_at) : '—', hours: backup.hours })}
              </div>
            ) : (
              <div className={`${styles.big} ${backup.reaches_sunrise ? '' : styles.warn}`}>
                {backup.reaches_sunrise
                  ? fill(t(lang, 'forecast_backup_ok'), { time: hhmm(backup.until_sunrise), soc: backup.soc_at_sunrise_pct })
                  : fill(t(lang, 'forecast_backup_short'), { time: backup.empty_at ? hhmm(backup.empty_at) : '—', hours: backup.hours })}
              </div>
            )}
            <div className={styles.muted}>{t(lang, whatIf ? 'forecast_whatif_note' : 'forecast_backup_note_now')}</div>
            {tips(tonightTips)}
          </div>
        )}
        <div className={styles.block}>
          <div className={styles.blockTitle}>
            {t(lang, 'forecast_tomorrow')} ({dateLabel(tomorrow.date, lang)})
          </div>
          <div className={styles.big}>
            {tomorrow.sky ? t(lang, `forecast_sky_${tomorrow.sky}` as StringKey) : '—'}
            {tomorrow.temp_max_c !== null ? ` · ${tomorrow.temp_max_c}°C` : ''}
          </div>
          {solar && solar.kwh !== null && (
            <div className={styles.line}>
              {solar.capped
                ? fill(t(lang, 'forecast_solar_capped'), { kwh: solar.kwh })
                : fill(t(lang, 'forecast_solar'), { kwh: solar.kwh, low: solar.low_kwh, high: solar.high_kwh })}
              {vs !== null && (
                <span className={styles.muted}>
                  {' · '}
                  {Math.abs(vs) < 5 ? t(lang, 'forecast_vs_typical') : fill(t(lang, vs < 0 ? 'forecast_vs_below' : 'forecast_vs_above'), { pct: Math.abs(vs) })}
                </span>
              )}
            </div>
          )}
          {solar?.capped && solar.potential_kwh != null && solar.kwh != null && solar.potential_kwh > solar.kwh && (
            <div className={styles.muted}>
              {fill(t(lang, solar.export_limit_w ? 'forecast_solar_capped_limit_note' : 'forecast_solar_capped_note'),
                { potential: solar.potential_kwh, limit: solar.export_limit_w ?? 0 })}
            </div>
          )}
          {battery && (battery.full_by || battery.show_peak) && (
            <div className={styles.line}>
              {battery.full_by ? fill(t(lang, 'forecast_full_by'), { time: hhmm(battery.full_by) }) : fill(t(lang, 'forecast_peak'), { pct: battery.peak_pct })}
            </div>
          )}
          {tips(tomorrowTips)}
        </div>
      </div>

      {general.length > 0 && (
        <ul className={styles.advice}>
          {general.map((item) => (
            <li key={item.code}>{fill(t(lang, `forecast_advice_${item.code}` as StringKey), item.params)}</li>
          ))}
        </ul>
      )}
      <div className={styles.footer}>
        {t(lang, 'forecast_footer')} · {fill(t(lang, 'forecast_updated'), { time: updated })}
      </div>
    </Box>
  );
}
