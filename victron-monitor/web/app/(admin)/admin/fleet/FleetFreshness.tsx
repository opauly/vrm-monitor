'use client';

// The one fleet-wide "how fresh is this" badge, used by the admin fleet page and the customer dashboard. Rendered in the
// VIEWER's own browser timezone: it is about "when did I, looking at this screen, last see new data", which only the
// browser's clock can answer. Computed after hydration (in an effect) so server and client HTML match.
//
// It also says when the data has stopped: during the Dec 2026 outage it kept reading "LIVE — refreshed 20:34:59" for days.
//   under 45 min  LIVE (green, pulsing)
//   45 min – 3 h  DELAYED (amber), with the time of the last reading
//   over 3 h      NO NEW DATA (red), with the date and time
// It re-checks every minute, so a page left open changes on its own.
import { useEffect, useState } from 'react';
import { t, type Lang } from '@/lib/i18n/strings';
import styles from './freshness.module.css';

const DELAYED_AFTER_MIN = 45;
const STALE_AFTER_MIN = 180;

type State = 'live' | 'delayed' | 'stale';

export function FleetFreshness({ mostRecentCapturedAt, lang }: { mostRecentCapturedAt: string | null; lang: Lang }) {
  const [view, setView] = useState<{ state: State; text: string } | null>(null);

  useEffect(() => {
    if (!mostRecentCapturedAt) return;
    const at = new Date(mostRecentCapturedAt);
    const locale = lang === 'es' ? 'es-CR' : 'en-US';
    const update = () => {
      const ageMin = (Date.now() - at.getTime()) / 60_000;
      const state: State = ageMin > STALE_AFTER_MIN ? 'stale' : ageMin > DELAYED_AFTER_MIN ? 'delayed' : 'live';
      const time = at.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', ...(state === 'live' ? { second: '2-digit' } : {}), hour12: false });
      const when = state === 'stale' ? `${at.toLocaleDateString(locale, { month: 'short', day: 'numeric' })}, ${time}` : time;
      const key = state === 'stale' ? 'fleet_freshness_stale' : state === 'delayed' ? 'fleet_freshness_delayed' : 'admin_fleet_freshness_label';
      setView({ state, text: t(lang, key).replace('{time}', when) });
    };
    // Deferred into a microtask rather than called directly in the effect body (react-hooks/set-state-in-effect).
    Promise.resolve().then(update);
    const timer = window.setInterval(update, 60_000);
    return () => window.clearInterval(timer);
  }, [mostRecentCapturedAt, lang]);

  if (!mostRecentCapturedAt) return null;

  return (
    <div className={styles.badge} data-state={view?.state ?? 'pending'} role="status">
      <span className={styles.dot} />
      <span>{view?.text ?? '—'}</span>
    </div>
  );
}
