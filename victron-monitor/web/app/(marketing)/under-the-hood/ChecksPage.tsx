import Link from 'next/link';
import { Button, SectionHead } from '@/components/ui';
import { Footer, Nav } from '@/components/marketing';
import { ChecksManual } from '@/components/app';
import { checksManual } from '@/lib/checksManual';
import { t, type Lang } from '@/lib/i18n/strings';
import styles from '../whats-inside/whats-inside.module.css';

// The public "Under the hood" manual, EN and ES (the two routes only set metadata and the language).
export function ChecksPage({ lang }: { lang: Lang }) {
  const base = lang === 'es' ? '/es' : '';
  const m = checksManual(lang);
  return (
    <>
      <Nav lang={lang} toggle={{ kind: 'href', href: lang === 'es' ? '/under-the-hood' : '/es/under-the-hood' }} />
      <header className={`wrap ${styles.intro}`}>
        <Link href={`${base}/whats-inside`} className={styles.backLink}>
          {t(lang, 'marketing_checks_back')}
        </Link>
        <SectionHead eyebrow={t(lang, 'marketing_capabilities_eyebrow')} lede={m.lede}>
          {m.title}
        </SectionHead>
      </header>
      <div className="wrap" style={{ paddingBottom: 64 }}>
        <ChecksManual lang={lang} />
      </div>
      <div className={`wrap ${styles.ctaBand}`}>
        <h2>{t(lang, 'marketing_whatsinside_cta_title')}</h2>
        <p>{t(lang, 'marketing_pricing_trial_banner')}</p>
        <Button href="/signup" arrow>
          {t(lang, 'marketing_cta_get_started')}
        </Button>
      </div>
      <Footer lang={lang} />
    </>
  );
}
