'use client';

// Battery cycles, outages, charge range and self-sufficient days on a site page, for the last
// 7 or 30 days — whichever the page's one period switch (PeriodBar) shows; under Today it has
// nothing of its own to add and hides. Both windows are sums already computed server-side
// (`getFleetOverview()`), so switching is only picking which to render.
import { usePeriod } from '@/components/app/PeriodView/PeriodView';
import type { BatteryStress, PeriodIndicators } from '@/lib/server/db/fleetOverviewCore';
import { t, type Lang } from '@/lib/i18n/strings';
import styles from './[site_id]/site.module.css';

function stressLabel(stress: BatteryStress, lang: Lang): string {
  if (stress === 'high_stress') return t(lang, 'admin_fleet_stress_high');
  if (stress === 'working_hard') return t(lang, 'admin_fleet_stress_working');
  if (stress === 'no_data') return t(lang, 'admin_fleet_stress_no_data');
  return t(lang, 'admin_fleet_stress_normal');
}

export function PeriodStatsPanel({ week, month, lang }: { week: PeriodIndicators; month: PeriodIndicators; lang: Lang }) {
  const period = usePeriod();
  if (period === 'today') return null;
  const d = period === 'week' ? week : month;

  return (
    <div className={styles.weekCard}>
      <div className={styles.weekCardHead}>
        <h2>{t(lang, 'period_stats_title').replace('{n}', period === 'week' ? '7' : '30')}</h2>
      </div>
      <div className={styles.weekStats}>
        <div className={styles.weekStat}>
          <span className={styles.weekStatLabel}>{t(lang, 'admin_fleet_stat_battery_cycles')}</span>
          <span className={styles.weekStatValue}>{d.batteryCycles ?? '—'}</span>
          <span className={`${styles.stressBadge} ${styles[`stress_${d.batteryStress}`]}`}>
            {stressLabel(d.batteryStress, lang)}
          </span>
          {d.batteryCyclesEstimated && (
            <span className={styles.weekStatSub}>{t(lang, 'admin_fleet_stat_battery_estimated')}</span>
          )}
        </div>
        <div className={styles.weekStat}>
          <span className={styles.weekStatLabel}>{t(lang, 'admin_fleet_stat_outages')}</span>
          <span className={styles.weekStatValue}>
            {/* `d.daysWithData === 0` means no energy_daily rows exist in this
                window at all (e.g. a site that stopped syncing weeks ago) —
                "0" there would misreport "no outages" as fact when it's
                really "no data," the same distinction every other stat in
                this panel already makes. */}
            {d.daysWithData === 0 ? '—' : d.outageCount > 0 ? `${d.outageCount} (${d.outageMinutes} min)` : '0'}
          </span>
        </div>
        <div className={styles.weekStat}>
          <span className={styles.weekStatLabel}>{t(lang, 'admin_fleet_stat_soc_range')}</span>
          <span className={styles.weekStatValue}>
            {d.minSoc !== null && d.maxSoc !== null ? `${d.minSoc}–${d.maxSoc}%` : '—'}
          </span>
          {d.avgSoc !== null && <span className={styles.weekStatSub}>{t(lang, 'admin_fleet_stat_avg').replace('{pct}', String(d.avgSoc))}</span>}
        </div>
        <div className={styles.weekStat}>
          <span className={styles.weekStatLabel}>{t(lang, 'admin_fleet_stat_days_self_sufficient')}</span>
          <span className={styles.weekStatValue}>{d.daysWithData > 0 ? `${d.daysSelfSufficient} / ${d.daysWithData}` : '—'}</span>
        </div>
      </div>
    </div>
  );
}
