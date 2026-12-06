import type { Metadata } from 'next';
import { requireAdmin } from '@/lib/server/auth';
import { ChecksManual } from '@/components/app';
import { checksManual } from '@/lib/checksManual';

export const metadata: Metadata = { title: 'Under the hood — Admin' };

// `/admin/under-the-hood` — the same manual customers see in the app, details included.
export default async function AdminUnderTheHoodPage() {
  const session = await requireAdmin();
  const lang = session.uiLanguage;
  return (
    <div>
      <h1>{checksManual(lang).title}</h1>
      <ChecksManual lang={lang} headed details />
    </div>
  );
}
