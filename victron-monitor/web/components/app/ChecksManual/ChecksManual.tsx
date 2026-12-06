import type { Lang } from '@/lib/i18n/strings';
import { checksManual, type CheckGroup, type CheckLevel, type ChecksManualText } from '@/lib/checksManual';
import styles from './ChecksManual.module.css';

const LEVEL_CLASS: Record<CheckLevel, string> = {
  urgent: styles.levelUrgent,
  alert: styles.levelAlert,
  notice: styles.levelNotice,
  app: styles.levelApp,
};

const DATA_IDS: CheckGroup['id'][] = ['sources', 'calculated', 'forecast', 'ai'];

function Group({ g, m, details }: { g: CheckGroup; m: ChecksManualText; details: boolean }) {
  return (
    <div id={g.id} className={styles.group}>
      <h2>{g.title}</h2>
      <p className={styles.groupIntro}>{g.intro}</p>
      {g.parts.map((part, i) => (
        <div key={part.title ?? i} className={styles.part}>
          {part.title && <h3>{part.title}</h3>}
          <ul className={styles.items}>
            {part.items.map((item) => (
              <li key={item.name} className={item.smart ? styles.smart : undefined}>
                <div className={styles.itemHead}>
                  <b>{item.name}</b>
                  {item.smart && <span className={styles.smartTag}>{m.smartTag}</span>}
                  {item.level && <span className={`${styles.level} ${LEVEL_CLASS[item.level]}`}>{m.levels[item.level]}</span>}
                  {item.tag && <span className={`${styles.level} ${styles.tag}`}>{item.tag}</span>}
                </div>
                <p>{item.when}</p>
                {details && item.tech && (
                  <details className={styles.tech}>
                    <summary>{m.details}</summary>
                    <p>{item.tech}</p>
                  </details>
                )}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

// The "Under the hood" manual (lib/checksManual.ts), shared by the public page and the app's /app/under-the-hood and /admin/under-the-hood.
// Three parts: the data and what is made from it, the alerts and checks (with the legend for how each one reaches you), and
// the honest limits. Items carry an optional engineering detail behind a closed "Details" toggle, for the engineers.
// `headed` adds the lede (the public page puts it in its own header). `details` shows the engineering lines: the app
// passes it (signed-in subscribers); the public page never does, so the method stays out of competitors' reach.
export function ChecksManual({ lang, headed = false, details = false }: { lang: Lang; headed?: boolean; details?: boolean }) {
  const m = checksManual(lang);
  const data = m.groups.filter((g) => DATA_IDS.includes(g.id));
  const checks = m.groups.filter((g) => !DATA_IDS.includes(g.id) && g.id !== 'limits');
  const limits = m.groups.filter((g) => g.id === 'limits');
  return (
    <div className={styles.manual}>
      {headed && <p className={styles.lede}>{details ? `${m.lede} ${m.detailsHint}` : m.lede}</p>}

      <nav className={styles.toc} aria-label={m.title}>
        {[
          { label: m.halves.data, groups: data },
          { label: m.halves.checks, groups: checks },
          { label: m.halves.limits, groups: limits },
        ].map((half) => (
          <div key={half.label} className={styles.tocHalf}>
            <span>{half.label}</span>
            {half.groups.map((g) => (
              <a key={g.id} href={`#${g.id}`}>{g.title}</a>
            ))}
          </div>
        ))}
      </nav>

      <h2 className={styles.half}>{m.halves.data}</h2>
      {data.map((g) => <Group key={g.id} g={g} m={m} details={details} />)}

      <h2 className={styles.half}>{m.halves.checks}</h2>
      <div className={styles.legend}>
        <div className={styles.legendLevels}>
          {(Object.keys(m.levels) as CheckLevel[]).map((lv) => (
            <span key={lv} className={`${styles.level} ${LEVEL_CLASS[lv]}`}>{m.levels[lv]}</span>
          ))}
        </div>
        <p>{m.levelsNote}</p>
      </div>
      {checks.map((g) => <Group key={g.id} g={g} m={m} details={details} />)}

      <h2 className={styles.half}>{m.halves.limits}</h2>
      {limits.map((g) => <Group key={g.id} g={g} m={m} details={details} />)}
    </div>
  );
}
