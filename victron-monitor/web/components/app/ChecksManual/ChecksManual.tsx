import type { Lang } from '@/lib/i18n/strings';
import { checksManual, type CheckGroup, type CheckLevel, type ChecksManualText } from '@/lib/checksManual';
import { Icon, type IconName } from './Icon';
import styles from './ChecksManual.module.css';

const LEVELS: CheckLevel[] = ['urgent', 'alert', 'notice', 'app'];
const LEVEL_ICON: Record<CheckLevel, IconName> = { urgent: 'urgent', alert: 'alerts', notice: 'headsups', app: 'app' };
const DATA_IDS: CheckGroup['id'][] = ['sources', 'calculated', 'forecast', 'ai'];
const FLOW_IN_ICONS: IconName[] = ['sources', 'weather', 'settings'];
const FLOW_OUT_ICONS: IconName[] = ['app', 'push', 'report'];

function LevelChip({ level, m }: { level: CheckLevel; m: ChecksManualText }) {
  return (
    <span className={styles.level} data-level={level}>
      <i aria-hidden="true" />
      {m.levels[level]}
    </span>
  );
}

// The overview at the top: what comes in, what VRM Monitor makes of it (each chip jumps to its section), and where it reaches you.
function Flow({ m, groups }: { m: ChecksManualText; groups: CheckGroup[] }) {
  const made = groups.filter((g) => g.id !== 'sources' && g.id !== 'limits');
  const limits = groups.find((g) => g.id === 'limits');
  return (
    <div className={styles.flow}>
      <a href="#sources" className={`${styles.flowCol} ${styles.flowEnd}`}>
        <span className={styles.flowTitle}>{m.flow.in.title}</span>
        {m.flow.in.items.map((it, i) => (
          <span key={it.label} className={styles.flowItem}>
            <Icon name={FLOW_IN_ICONS[i]} />
            <span>
              <b>{it.label}</b>
              <small>{it.sub}</small>
            </span>
          </span>
        ))}
      </a>
      <span className={styles.flowArrow} aria-hidden="true" />
      <div className={`${styles.flowCol} ${styles.flowMid}`}>
        <span className={styles.flowTitle}>{m.flow.mid.title}</span>
        <p>{m.flow.mid.sub}</p>
        <div className={styles.flowChips}>
          {made.map((g) => (
            <a key={g.id} href={`#${g.id}`} className={styles.chip} data-group={g.id}>
              <Icon name={g.id} size={16} />
              {g.title}
            </a>
          ))}
        </div>
        {limits && (
          <a href="#limits" className={styles.flowLimits}>
            <Icon name="limits" size={15} />
            {limits.title}
          </a>
        )}
      </div>
      <span className={styles.flowArrow} aria-hidden="true" />
      <div className={`${styles.flowCol} ${styles.flowEnd}`}>
        <span className={styles.flowTitle}>{m.flow.out.title}</span>
        {m.flow.out.items.map((it, i) => (
          <span key={it.label} className={styles.flowItem}>
            <Icon name={FLOW_OUT_ICONS[i]} />
            <span>
              <b>{it.label}</b>
              <small>{it.sub}</small>
            </span>
          </span>
        ))}
      </div>
    </div>
  );
}

function Group({ g, m, details }: { g: CheckGroup; m: ChecksManualText; details: boolean }) {
  const n = g.parts.reduce((sum, p) => sum + p.items.length, 0);
  return (
    <section id={g.id} className={styles.group} data-group={g.id}>
      <header className={styles.groupHead}>
        <span className={styles.groupIcon}>
          <Icon name={g.id} size={24} />
        </span>
        <div>
          <h2>{g.title}</h2>
          <p className={styles.groupIntro}>{g.intro}</p>
        </div>
        <span className={styles.count}>{m.count.replace('{n}', String(n))}</span>
      </header>
      {g.parts.map((part, i) => (
        <div key={part.title ?? i} className={styles.part}>
          {part.title && (
            <h3>
              {part.icon && <Icon name={part.icon} size={17} />}
              {part.title}
            </h3>
          )}
          <ul className={styles.cards}>
            {part.items.map((item) => (
              <li key={item.name} className={item.smart ? `${styles.card} ${styles.smart}` : styles.card} data-level={item.level}>
                <div className={styles.cardHead}>
                  <b>{item.name}</b>
                  {item.smart && <span className={styles.smartTag}>{m.smartTag}</span>}
                </div>
                <p>{item.when}</p>
                {(item.level || item.tag) && (
                  <div className={styles.cardFoot}>
                    {item.level && <LevelChip level={item.level} m={m} />}
                    {item.tag && <span className={styles.tag}>{item.tag}</span>}
                  </div>
                )}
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
    </section>
  );
}

// The "Under the hood" manual (lib/checksManual.ts), shared by the public page and the app's /app/under-the-hood and /admin/under-the-hood.
// An overview diagram, then three parts: the data and what is made from it, the alerts and checks (with how each level reaches
// you), and the honest limits. Each group is a colour-coded band of cards; alerts and checks carry a coloured level. Red, amber, blue and grey belong to the levels only, so no section uses them.
// `headed` adds the lede (the public page puts it in its own header). `details` shows the engineering lines behind a closed
// toggle: the app passes it (signed-in subscribers); the public page never does, so the method stays out of competitors' reach.
export function ChecksManual({ lang, headed = false, details = false }: { lang: Lang; headed?: boolean; details?: boolean }) {
  const m = checksManual(lang);
  const data = m.groups.filter((g) => DATA_IDS.includes(g.id));
  const checks = m.groups.filter((g) => !DATA_IDS.includes(g.id) && g.id !== 'limits');
  const limits = m.groups.filter((g) => g.id === 'limits');
  return (
    <div className={styles.manual}>
      {headed && <p className={styles.lede}>{details ? `${m.lede} ${m.detailsHint}` : m.lede}</p>}

      <Flow m={m} groups={m.groups} />

      <h2 className={styles.half}>{m.halves.data}</h2>
      {data.map((g) => <Group key={g.id} g={g} m={m} details={details} />)}

      <h2 className={styles.half}>{m.halves.checks}</h2>
      <ul className={styles.levels}>
        {LEVELS.map((lv) => (
          <li key={lv} data-level={lv}>
            <span className={styles.levelIcon}>
              <Icon name={LEVEL_ICON[lv]} size={18} />
            </span>
            <b>{m.levels[lv]}</b>
            <p>{m.levelsHow[lv]}</p>
          </li>
        ))}
      </ul>
      <p className={styles.levelsNote}>{m.levelsNote}</p>
      {checks.map((g) => <Group key={g.id} g={g} m={m} details={details} />)}

      <h2 className={styles.half}>{m.halves.limits}</h2>
      {limits.map((g) => <Group key={g.id} g={g} m={m} details={details} />)}
    </div>
  );
}
