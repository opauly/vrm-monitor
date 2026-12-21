import Link from 'next/link';
import { getSystemStatus, type Health } from '@/lib/server/db/systemStatus';
import { ago, span, systemStatusText, type SystemStatusText } from '@/lib/systemStatus';
import { formatDateTime } from '@/lib/dates';
import type { Lang } from '@/lib/i18n/strings';
import styles from './status.module.css';

const RANK: Record<Health, number> = { ok: 0, unknown: 1, warn: 2, fail: 3 };
const worst = (list: Health[]): Health => list.reduce<Health>((w, h) => (RANK[h] > RANK[w] ? h : w), 'ok');

function Chip({ status, text }: { status: Health; text: SystemStatusText }) {
  return (
    <span className={styles.chip} data-status={status}>
      <span className={styles.dot} />
      {text.status[status]}
    </span>
  );
}

function ServiceCard({ status, name, rhythm, detail, foot, text }: { status: Health; name: string; rhythm: string; detail: string | null; foot?: string; text: SystemStatusText }) {
  return (
    <article className={styles.card} data-status={status}>
      <div className={styles.cardHead}>
        <h3 className={styles.cardName}>{name}</h3>
        <Chip status={status} text={text} />
      </div>
      <div className={styles.rhythm}>{rhythm}</div>
      {detail && <p className={styles.detail}>{detail}</p>}
      {foot && <div className={styles.foot}>{foot}</div>}
    </article>
  );
}

function formatBytes(b: number): string {
  return b >= 1024 ** 3 ? `${(b / 1024 ** 3).toFixed(1)} GB` : `${Math.round(b / 1024 ** 2)} MB`;
}

// The body of `/admin/status` — is everything VRM Monitor depends on working right now. The watchdog (sql/vrm_watchdog.sql) does the alerting;
// this page shows its results plus how recently each background job last wrote something.
export async function StatusView({ lang }: { lang: Lang }) {
  const text = systemStatusText(lang);
  const locale = lang === 'es' ? 'es-CR' : 'en-US';
  const status = await getSystemStatus();
  const now = status.now;
  const when = (iso: string) => formatDateTime(iso, locale);

  const wd = status.watchdog;
  const stopped = Boolean(wd?.lastRun && now - new Date(wd.lastRun).getTime() > 15 * 60_000);

  const dbPct = status.db ? Math.round((status.db.bytes / (status.db.limitMb * 1024 ** 2)) * 100) : null;
  const dbStatus: Health = dbPct === null ? 'unknown' : dbPct >= 95 ? 'fail' : dbPct >= 80 ? 'warn' : 'ok';

  const vercelEnv = process.env.VERCEL_ENV ?? 'development';
  const sha = process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7);
  const vercelFoot = [text.vercel.env[vercelEnv] ?? vercelEnv, sha, process.env.VERCEL_REGION].filter(Boolean).join(' · ');

  const overall = !wd
    ? 'unknown'
    : worst([
        ...wd.checks.map((c) => c.status),
        stopped ? 'warn' : 'ok',
        dbStatus === 'unknown' ? 'ok' : dbStatus,
        ...status.pipelines.map((p) => (p.status === 'unknown' ? 'ok' : p.status)),
      ]);

  const checkName = (key: string) => text.checks[key]?.name ?? key;

  return (
    <div className={styles.page}>
      <h1>{text.title}</h1>
      <p className={styles.lede}>{text.lede}</p>

      <section className={styles.banner} data-status={overall}>
        <span className={styles.bannerDot} />
        <div>
          <div className={styles.bannerTitle}>{text.overall[overall]}</div>
          <div className={styles.bannerSub}>
            {!wd
              ? text.watchdogMissing
              : !wd.enabled
                ? text.watchdogOff
                : stopped
                  ? text.watchdogStopped
                  : text.watchdogLine.replace('{time}', wd.lastRun ? ago(text, wd.lastRun, now) : text.never).replace('{emails}', wd.emails.join(', ') || '—')}
          </div>
        </div>
      </section>

      <section className={styles.section}>
        <h2 className={styles.h2}>{text.servicesTitle}</h2>
        <p className={styles.intro}>{text.servicesIntro}</p>
        <div className={styles.grid}>
          {(wd?.checks ?? []).map((c) => (
            <ServiceCard
              key={c.check_key}
              status={c.status}
              name={checkName(c.check_key)}
              rhythm={text.checks[c.check_key]?.rhythm ?? ''}
              detail={c.detail}
              foot={[c.status !== 'ok' && c.status_since ? text.since.replace('{time}', when(c.status_since)) : null, c.checked_at ? text.checkedAgo.replace('{ago}', ago(text, c.checked_at, now)) : null]
                .filter(Boolean)
                .join(' · ')}
              text={text}
            />
          ))}
          <ServiceCard status="ok" name={text.vercel.name} rhythm={text.vercel.rhythm} detail={text.vercel.detail} foot={vercelFoot} text={text} />
          <ServiceCard
            status={dbStatus}
            name={text.supabase.name}
            rhythm={text.supabase.rhythm}
            detail={
              status.db && dbPct !== null
                ? text.supabase.detail.replace('{used}', formatBytes(status.db.bytes)).replace('{limit}', formatBytes(status.db.limitMb * 1024 ** 2)).replace('{pct}', String(dbPct))
                : text.supabase.missing
            }
            text={text}
          />
        </div>
        {status.db && dbPct !== null && (
          <div className={styles.meter} data-status={dbStatus} aria-hidden>
            <span style={{ width: `${Math.min(100, dbPct)}%` }} />
          </div>
        )}
      </section>

      <section className={styles.section}>
        <h2 className={styles.h2}>{text.pipelinesTitle}</h2>
        <p className={styles.intro}>{text.pipelinesIntro}</p>
        <div className={styles.rows}>
          {status.pipelines.map((p) => (
            <div key={p.key} className={styles.row} data-status={p.status}>
              <span className={styles.dot} />
              <div className={styles.rowMain}>
                <div className={styles.rowName}>{text.pipelines[p.key].name}</div>
                <div className={styles.rhythm}>{text.pipelines[p.key].rhythm}</div>
              </div>
              <div className={styles.rowRight}>
                {p.problems > 0 && <span className={styles.problems}>{text.problems.replace('{n}', String(p.problems))}</span>}
                <span className={styles.rowWhen} title={p.last ? when(p.last) : undefined}>
                  {p.last ? text.lastWrite.replace('{ago}', ago(text, p.last, now)) : text.never}
                </span>
              </div>
            </div>
          ))}
        </div>
        <p className={styles.note}>
          {status.openSystemAlerts === null
            ? text.systemAlertsMissing
            : status.openSystemAlerts > 0
              ? (
                <>
                  {text.systemAlerts.replace('{n}', String(status.openSystemAlerts))} <Link href="/admin/fleet/alerts?tab=system">{text.systemAlertsLink}</Link>
                </>
              )
              : text.systemAlertsNone}
        </p>
      </section>

      <section className={styles.section}>
        <h2 className={styles.h2}>{text.incidentsTitle}</h2>
        <p className={styles.intro}>{text.incidentsIntro}</p>
        {(wd?.incidents.length ?? 0) === 0 ? (
          <p className={styles.empty}>{text.incidentsNone}</p>
        ) : (
          <ol className={styles.incidents}>
            {wd!.incidents.map((i) => (
              <li key={i.id} className={styles.incident} data-status={i.resolved_at ? 'ok' : 'fail'}>
                <span className={styles.dot} />
                <div className={styles.rowMain}>
                  <div className={styles.rowName}>{checkName(i.check_key)}</div>
                  {i.detail && <div className={styles.rhythm}>{i.detail}</div>}
                </div>
                <div className={styles.rowRight}>
                  <span className={styles.rowWhen}>{when(i.opened_at)}</span>
                  <span className={i.resolved_at ? styles.lasted : styles.openTag}>
                    {i.resolved_at ? text.lasted.replace('{d}', span(text, i.opened_at, i.resolved_at)) : text.open}
                  </span>
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
