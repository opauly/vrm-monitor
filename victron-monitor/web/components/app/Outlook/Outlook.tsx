import type { ReactNode } from 'react';
import { AiSummary } from '@/components/app/AiSummary/AiSummary';
import { ForecastPanel } from '@/components/app/ForecastPanel/ForecastPanel';
import { t, type Lang } from '@/lib/i18n/strings';
import styles from './Outlook.module.css';

// "Outlook" on a site page: one card for what happened and what is coming, read top to bottom —
// the last full day (the daily summary), tonight & tomorrow (the forecast), and, only when one of
// the background checks found something, what is worth a look. These used to be three separate
// cards. Each part hides itself when it has nothing to show.
export function Outlook({
  lang,
  summaryEndpoint,
  forecastEndpoint,
  watch,
}: {
  lang: Lang;
  summaryEndpoint: string;
  forecastEndpoint: string;
  /** The checks' findings (already worded by the page), or nothing. */
  watch?: ReactNode;
}) {
  return (
    <section className={styles.card} id="insights">
      <h2 className={styles.title}>{t(lang, 'outlook_title')}</h2>
      <div className={styles.parts}>
        <AiSummary lang={lang} endpoint={summaryEndpoint} embedded />
        <ForecastPanel lang={lang} endpoint={forecastEndpoint} embedded />
        {watch && (
          <div className={styles.watch}>
            <div className={styles.watchLabel}>{t(lang, 'outlook_watch')}</div>
            {watch}
            <div className={styles.note}>{t(lang, 'outlook_watch_note')}</div>
          </div>
        )}
      </div>
    </section>
  );
}
