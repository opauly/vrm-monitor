import type { Metadata } from 'next';
import { requireCustomerAllowPending } from '@/lib/server/auth';
import { ChecksManual } from '@/components/app';
import { checksManual } from '@/lib/checksManual';

export const metadata: Metadata = { title: 'Under the hood' };

// `/app/under-the-hood` — its own entry in the menu, since it covers the whole product (data, reports, dashboard, alerts),
// not just alerts. The signed-in version of the public /under-the-hood, with the engineering details (`details`), which are
// app-only. Open to every customer, pending ones included: knowing how it works helps before paying, and nothing here is site data.
export default async function UnderTheHoodPage() {
  const session = await requireCustomerAllowPending();
  const lang = session.uiLanguage;
  return (
    <div>
      <h1>{checksManual(lang).title}</h1>
      <ChecksManual lang={lang} headed details />
    </div>
  );
}
