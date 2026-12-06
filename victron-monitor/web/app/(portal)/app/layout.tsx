import type { ReactNode } from 'react';
import { AppShell, type AppNavItem } from '@/components/app';
import { requireCustomerAllowPending } from '@/lib/server/auth';
import { countOpenAlerts, getCustomer, listSites } from '@/lib/server/db';
import { t } from '@/lib/i18n/strings';
import { ProfileModalContent } from './profile/ProfileModalContent';

// First statement of the layout, per PLAN_PHASE14.md §1.2 rule 4 —
// this is what actually keeps a signed-out visitor or a wrong-role (admin)
// session out of everything under `/app/*`; the fact that this same layout
// also happens to build the nav is incidental. Every page under
// `app/(portal)/app/**` inherits this without repeating the check, because
// Next.js always renders a route's layouts before its page.
//
// `requireCustomerAllowPending()`, NOT `requireCustomer()` (PLAN_PHASE16.md
// §6.4): this layout wraps EVERY page under `/app/**`, including
// `/app/billing` itself — if the pending-account gate ran here too, a
// pending customer visiting `/app/billing` directly would be redirected to
// `/app/billing` by the layout that renders `/app/billing`, an infinite
// redirect loop. The actual gate still applies: each individual page under
// this layout makes its own `provisioningState` decision (see e.g.
// `app/(portal)/app/page.tsx`'s own "never inferred from layout nesting"
// comment) — most now via `requireCustomerAllowPending()` plus an explicit
// `PendingSubscriptionUpsell` branch (2026-09-21, `lib/server/auth.ts:
// requireCustomer()`'s own comment has the full list and why), a few still
// via plain `requireCustomer()`'s own redirect where no page body would
// make sense pending (e.g. a site's own drill-down page).
export default async function PortalLayout({ children }: { children: ReactNode }) {
  const session = await requireCustomerAllowPending();

  // PLAN_BETA_PROGRAM.md §11 Q1 / § Phase 6 — two small, cheap `vrm.*`
  // reads (not a `vrm_api` round trip), scoped to this session's own
  // customer: `billing_status` for the BETA badge, and the customer's own
  // sites for the feedback widget's site select (fetched once here, per
  // the plan's own "the options list is passed from the layout" — never
  // refetched by the widget itself).
  const [customer, sites, openAlerts] = await Promise.all([
    getCustomer(session.customerId),
    listSites(session.customerId),
    countOpenAlerts(session.customerId),
  ]);
  const badge = customer.billing_status === 'beta' ? t(session.uiLanguage, 'nav_beta_badge') : undefined;
  const feedbackSites = sites.map((s) => ({ site_id: s.site_id, display_name: s.display_name }));

  // One entry per job: Reports also holds Import CSV and Branding (tabs under it); Billing, Help and Profile live in the avatar menu.
  // My Sites and Reports sit on the left; the live-monitoring pair (VRM Fleet, Alerts) is floated to the right, as on /admin.
  const navItems: AppNavItem[] = [
    { href: '/app/sites', label: t(session.uiLanguage, 'nav_my_sites') },
    { href: '/app', label: t(session.uiLanguage, 'nav_reports'), exact: true, match: ['/app/upload', '/app/branding'] },
    // Shown to every customer regardless of tier — navigation-level gating is UX, never the control; the page itself
    // (requireCustomerAllowPending() + getDashboardAccess()) decides real content vs. one of two upsells.
    { href: '/app/dashboard', label: t(session.uiLanguage, 'nav_dashboard'), personal: true },
    // Open-alert count in a pill; a customer without live monitoring never has open alerts (the sweep doesn't raise them).
    { href: '/app/alerts', label: t(session.uiLanguage, 'nav_alerts'), personal: true, child: true, count: openAlerts || undefined },
    // How the whole product works (data, calculations, forecasts, alerts, limits): its own entry, not a tab of Alerts.
    { href: '/app/under-the-hood', label: t(session.uiLanguage, 'nav_under_hood') },
  ];

  return (
    <AppShell role="customer" email={session.email} navItems={navItems} lang={session.uiLanguage} badge={badge} feedbackSites={feedbackSites}
      accountItems={[
        { href: '/app/billing', label: t(session.uiLanguage, 'nav_billing') },
        { href: '/app/help', label: t(session.uiLanguage, 'nav_help') },
      ]}
      profile={<ProfileModalContent customer={customer} email={session.email} siteCount={sites.length} lang={session.uiLanguage} />}>
      {children}
    </AppShell>
  );
}
