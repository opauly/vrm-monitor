'use client';

import { useEffect, useState, type ReactNode } from 'react';
import styles from './DevicesCard.module.css';

export type CardTab = { id: string; label: string; badge?: string; content: ReactNode };

// The Equipment / Alerts switch on a site page. A link ending in "#alerts" (what an alert's push
// and email open) lands on the Alerts tab; the browser scrolls to the card by its id.
export function CardTabs({ tabs, aside }: { tabs: CardTab[]; aside?: ReactNode }) {
  const [active, setActive] = useState(tabs[0]?.id);

  useEffect(() => {
    const fromHash = () => {
      const id = window.location.hash.slice(1);
      if (tabs.some((tab) => tab.id === id)) setActive(id);
    };
    fromHash();
    window.addEventListener('hashchange', fromHash);
    return () => window.removeEventListener('hashchange', fromHash);
  }, [tabs]);

  return (
    <>
      <div className={styles.head}>
      <div className={styles.tabs} role="tablist">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            id={`tab-${tab.id}`}
            type="button"
            role="tab"
            aria-selected={tab.id === active}
            aria-controls={`panel-${tab.id}`}
            className={`${styles.tab} ${tab.id === active ? styles.tabActive : ''}`}
            onClick={() => setActive(tab.id)}
          >
            {tab.label}
            {tab.badge && <span className={styles.tabBadge}>{tab.badge}</span>}
          </button>
        ))}
      </div>
      {active === tabs[0]?.id && aside}
      </div>
      {tabs.map((tab) => (
        <div key={tab.id} id={`panel-${tab.id}`} role="tabpanel" aria-labelledby={`tab-${tab.id}`} hidden={tab.id !== active} className={styles.panel}>
          {tab.content}
        </div>
      ))}
    </>
  );
}
