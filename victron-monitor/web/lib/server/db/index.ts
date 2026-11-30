import 'server-only';

// The tenant-scoped choke point (PLAN_PHASE14.md §1.2 rule 4): "Page and
// route-handler code may import only this module — never a raw Supabase
// client." `admin.ts` is deliberately NOT re-exported here — see its own
// header comment. Importing `@/lib/server/db` gets you the tenant-scoped
// surface; importing `@/lib/server/db/admin` is a visible, separate choice
// only `/admin/*` code should make.
export { getCustomer, updateCustomerProfile } from './customers';
export type { ProfileUpdateFields } from './customers';

export {
  assertOwnsSite,
  listSites,
  getSite,
  updateSite,
  siteCount,
  canAddSite,
  createSite,
  applyScheduleToAllSites,
  countSchedulableSites,
  ScheduleRequiresVrmApi,
  MAX_REPORT_RECIPIENTS,
  getReportModulesAccess,
  REPORT_MODULES,
} from './sites';
export type { SiteUpdateFields, CreateSiteFields, CanAddSiteResult, BulkScheduleFields } from './sites';

export { listIngestions } from './ingestions';
export type { ListIngestionsOptions } from './ingestions';

export { getVrmLinkStatus } from './vrmLink';

export { listNewInstallations } from './newInstallations';
export type { NewInstallation, NewInstallationPrefill, NewInstallationEquipment } from './newInstallations';
export type { VrmLinkStatusOut, VrmLinkSiteStatus } from './vrmLink';

export { getBillingStatus, getBillingPlans, getBillingInvoices } from './billing';
export type { BillingStatusOut, BillingPlanOut, BillingInvoiceOut, BillingInvoicesOut, BillingAddressIn } from './billing';

export { getManualReportLimits, getWhiteLabelAllowed, getDashboardAllowed, getScheduledCapLimit, estimatedReportsPerPeriod } from './reportLimits';
export type { ManualReportLimits } from './reportLimits';

export { getBranding, getBrandingAccess, updateBranding, BrandingNotAllowed } from './branding';
export type { BrandingFields } from './branding';

export { getDashboardAccess, getCustomerFleetOverview, getCustomerFleetSiteDetail } from './fleetDashboard';
export type {
  FleetConnectionStatus,
  SiteAnomalyRow,
  FleetOverviewRow,
  FleetOverview,
  BatteryStress,
  PeriodIndicators,
} from './fleetOverviewCore';

export { listReportRuns, getReportRunScoped } from './reportRuns';
export type { ReportRunRecord } from './reportRuns';

export { createFeedback } from './feedback';
export type { CreateFeedbackFields } from './feedback';

export { listOpenAdminAlerts, listRecentResolvedAdminAlerts } from './adminAlerts';
export { ALERT_KINDS, INSIGHT_KINDS, PREFERENCE_KINDS, listOpenAlerts, listRecentResolvedAlerts, listSiteAlerts, countOpenAlerts, getAlertPreferences, saveAlertPreferences } from './alerts';

export {
  listProperties, listAllProperties, assertOwnsProperty, createProperty, renameProperty, deleteProperty, setSiteProperty,
  adminSetSiteProperty, getSitePropertyMap, suggestPropertyGroups, applyPropertyGroups,
} from './properties';
export { listRecentInsightNotices } from './insightNotices';
export type { InsightNoticeRecord } from './insightNotices';
export { listPropertyRecipients, addPropertyRecipient, removePropertyRecipient, listOwnerDevices, setDeviceProperties } from './routing';
export type { PropertyRecipient, OwnerDevice } from './routing';
export { getSiteAlarmPatterns, getSiteDevices } from './devices';

export { savePushSubscription, deletePushSubscription } from './push';
export type { PushOwner } from './push';

export { NotAuthorized } from './errors';

export type { CustomerRecord, SiteRecord, IngestionLogRecord, Lang, AccountType, SystemType, ReportSchedule } from './types';
export type { FeedbackRecord, FeedbackKind, FeedbackSeverity } from './types';
export type { SiteDevice, DeviceStatus, SiteAlarmPattern } from './types';
export type { PropertyRecord } from './types';
export type { AlertKind, InsightKind, PreferenceKind, AlertSeverity, AlertRecord, AlertWithSite, AlertPreference, AdminAlert, AdminAlertKind } from './types';
