import { describeAlert } from '@/lib/alertText';
import { deviceName, deviceNote, fill } from '@/lib/deviceText';
import { t, type Lang, type StringKey } from '@/lib/i18n/strings';
import type { AlertWithSite, SiteAlarmPattern, SiteDevice } from '@/lib/server/db';
import { CardTabs } from './CardTabs';
import styles from './DevicesCard.module.css';

// "Equipment" on a site page: one table, one row per battery / inverter / solar charger,
// problems first. The checks behind it run in the background on every sweep
// (victron/devices.py); this only shows the result — a dot, one current figure, and a note
// that appears only when something is odd. No devices stored (the SQL not run, or a site VRM
// reports nothing for) renders nothing.
//
// With `alerts` (the site pages pass them) the card has a second tab: this site's alerts, ongoing
// and from the last 30 days — when each started, what it said, and how long it lasted. An alert's
// push and email link to "#alerts", which opens that tab.

function nowText(lang: Lang, device: SiteDevice): string {
  const m = device.metrics;
  if (device.kind === 'charger') {
    if (m.last_kwh === null || m.last_kwh === undefined) return t(lang, 'devices_now_charger_none');
    return fill(t(lang, 'devices_now_charger_last'), { kwh: m.last_kwh < 1 ? m.last_kwh.toFixed(2) : m.last_kwh.toFixed(1) });
  }
  if (device.kind === 'battery') {
    const online = m.modules_online ?? 0;
    return fill(t(lang, 'devices_now_battery'), { online, total: online + (m.modules_offline ?? 0) });
  }
  if (device.kind === 'pv_inverter') {
    const w = m.power_w;
    if (w === null || w === undefined || w < 1) return t(lang, 'devices_now_pv_inverter_idle');
    return fill(t(lang, 'devices_now_pv_inverter'), { power: w >= 1000 ? `${(w / 1000).toFixed(1)} kW` : `${Math.round(w)} W` });
  }
  const units = m.units ?? 1;
  return units === 1 ? t(lang, 'devices_now_inverter_one') : fill(t(lang, 'devices_now_inverter_many'), { n: units });
}

const PATTERN_CATEGORIES = ['overload', 'temperature', 'high_current', 'low_battery', 'battery_voltage', 'bms', 'grid_input', 'vebus_error', 'internal_failure', 'charger_error'];

// "Inverter overload" + "3 times in the last 14 days · latest Oct 12 · VE.Bus System".
function patternName(lang: Lang, p: SiteAlarmPattern): string {
  const base = PATTERN_CATEGORIES.includes(p.category) ? t(lang, `alarmpat_cat_${p.category}` as StringKey) : p.category;
  return (p.category === 'charger_error' || p.category === 'vebus_error') && p.detail ? `${base} (${p.detail})` : base;
}

function patternSub(lang: Lang, p: SiteAlarmPattern, timeZone: string | null | undefined): string {
  const date = new Date(p.last_at).toLocaleDateString(lang === 'es' ? 'es-ES' : 'en-US', { month: 'short', day: 'numeric', timeZone: timeZone || undefined });
  return [
    fill(t(lang, 'alarmpat_times'), { n: p.count, days: p.window_days }),
    fill(t(lang, 'alarmpat_latest'), { date }),
    p.active ? t(lang, 'alarmpat_active') : '',
    p.device,
  ]
    .filter(Boolean)
    .join(' · ');
}

function durationText(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / 60000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return minutes % 60 ? `${hours} h ${minutes % 60} min` : `${hours} h`;
  const days = Math.floor(hours / 24);
  return hours % 24 ? `${days} d ${hours % 24} h` : `${days} d`;
}

/** From `start` to `end`, or to now while the alert is still going. */
function elapsed(start: string, end: string | null): number {
  return (end ? new Date(end).getTime() : Date.now()) - new Date(start).getTime();
}

function whenText(lang: Lang, iso: string, timeZone: string | null | undefined): string {
  return new Date(iso).toLocaleString(lang === 'es' ? 'es-ES' : 'en-US', {
    month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: timeZone || undefined,
  });
}

function AlertsTable({ lang, alerts, timeZone }: { lang: Lang; alerts: AlertWithSite[]; timeZone?: string | null }) {
  if (alerts.length === 0) return <p className={styles.empty}>{t(lang, 'site_alerts_none')}</p>;
  return (
    <div className={styles.scroll}>
      <table className={styles.table}>
        <thead>
          <tr>
            <th aria-hidden="true" />
            <th>{t(lang, 'site_alerts_col_when')}</th>
            <th>{t(lang, 'site_alerts_col_what')}</th>
            <th>{t(lang, 'site_alerts_col_status')}</th>
          </tr>
        </thead>
        <tbody>
          {alerts.map((a) => {
            const open = a.status === 'open';
            const lasted = durationText(elapsed(a.opened_at, open ? null : a.resolved_at));
            const dot = open ? (a.severity === 'critical' ? 'bad' : 'warn') : 'ok';
            return (
              <tr key={a.id}>
                <td className={styles.dotCell}>
                  <span className={`${styles.dot} ${styles[`dot_${dot}`]}`} aria-hidden="true" />
                </td>
                <td className={styles.now}>{whenText(lang, a.opened_at, timeZone)}</td>
                <td>
                  <span className={styles.name}>{t(lang, `alerts_kind_${a.kind}` as StringKey)}</span>
                  <span className={styles.alertBody}>{describeAlert(lang, a).body}</span>
                </td>
                <td className={styles.status}>
                  <span className={open ? (a.severity === 'critical' ? styles.statusCritical : styles.statusOpen) : undefined}>{t(lang, open ? 'site_alerts_status_open' : 'site_alerts_status_resolved')}</span>
                  {' · '}
                  {fill(t(lang, open ? 'site_alerts_so_far' : 'site_alerts_lasted'), { duration: lasted })}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function DevicesCard({
  lang,
  devices,
  patterns = [],
  alerts,
  timeZone,
}: {
  lang: Lang;
  devices: SiteDevice[];
  patterns?: SiteAlarmPattern[];
  alerts?: AlertWithSite[];
  timeZone?: string | null;
}) {
  if (devices.length === 0 && patterns.length === 0 && !alerts?.length) return null;
  const attention = devices.filter((d) => d.status !== 'ok').length;
  const summary = attention === 0 ? t(lang, 'devices_summary_ok') : attention === 1 ? t(lang, 'devices_summary_one') : fill(t(lang, 'devices_summary_many'), { n: attention });
  const summaryEl = devices.length > 0 && <div className={`${styles.summary} ${attention > 0 ? styles.summaryWarn : ''}`}>{summary}</div>;

  const equipment = (
    <>
      {devices.length > 0 && (
      <div className={styles.scroll}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th aria-hidden="true" />
              <th>{t(lang, 'devices_col_device')}</th>
              <th>{t(lang, 'devices_col_now')}</th>
              <th>{t(lang, 'devices_col_note')}</th>
            </tr>
          </thead>
          <tbody>
            {devices.map((d) => (
              <tr key={d.device_key}>
                <td className={styles.dotCell}>
                  <span className={`${styles.dot} ${styles[`dot_${d.status}`]}`} role="img" aria-label={t(lang, `devices_status_${d.status}`)} />
                </td>
                <td>
                  <span className={styles.name}>{deviceName(lang, d.kind, d.metrics.n, d.metrics.of)}</span>
                  {d.label && <span className={styles.model}>{d.label}</span>}
                </td>
                <td className={styles.now}>{nowText(lang, d)}</td>
                <td className={d.status === 'bad' ? styles.noteBad : styles.note}>{d.note ? deviceNote(lang, d.note.code, d.note.params) : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      )}
      {patterns.length > 0 && (
        <div className={styles.patterns}>
          <div className={styles.patternsTitle}>{t(lang, 'alarmpat_title')}</div>
          <div className={styles.patternsHint}>{t(lang, 'alarmpat_hint')}</div>
          <ul className={styles.patternList}>
            {patterns.map((p) => (
              <li key={p.category} className={styles.pattern}>
                <span className={`${styles.dot} ${styles.dot_warn}`} aria-hidden="true" />
                <span>
                  <span className={styles.name}>{patternName(lang, p)}</span>
                  <span className={styles.patternSub}>{patternSub(lang, p, timeZone)}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );

  if (alerts === undefined) {
    return (
      <section className={styles.card}>
        <div className={styles.head}>
          <div className={styles.title}>{t(lang, 'devices_title')}</div>
          {summaryEl}
        </div>
        {equipment}
      </section>
    );
  }

  const ongoing = alerts.filter((a) => a.status === 'open').length;
  return (
    <section className={styles.card} id="alerts">
      <CardTabs
        aside={summaryEl}
        tabs={[
          { id: 'equipment', label: t(lang, 'devices_title'), content: equipment },
          {
            id: 'alerts',
            label: t(lang, 'site_alerts_tab'),
            badge: ongoing > 0 ? fill(t(lang, 'site_alerts_ongoing'), { n: ongoing }) : alerts.length > 0 ? String(alerts.length) : undefined,
            content: <AlertsTable lang={lang} alerts={alerts} timeZone={timeZone} />,
          },
        ]}
      />
    </section>
  );
}
