import type { Metadata } from 'next';
import { requireAdmin } from '@/lib/server/auth';
import { StatusView } from './StatusView';

export const metadata: Metadata = { title: 'System status — Admin' };

// `/admin/status` — the watchdog's results and the background jobs, for the admin only. See StatusView.
export default async function AdminStatusPage() {
  const session = await requireAdmin();
  return <StatusView lang={session.uiLanguage} />;
}
