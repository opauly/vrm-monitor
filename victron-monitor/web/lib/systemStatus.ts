import type { Lang } from '@/lib/i18n/strings';
import type { Health, PipelineKey } from '@/lib/server/db/systemStatus';

// Text of /admin/status, both languages. Admin-only page, so it can name services and rhythms plainly.

type Item = { name: string; rhythm: string };

export type SystemStatusText = {
  title: string;
  lede: string;
  overall: Record<Health, string>;
  watchdogLine: string; // {time} {emails}
  watchdogOff: string;
  watchdogMissing: string;
  watchdogStopped: string;
  servicesTitle: string;
  servicesIntro: string;
  checks: Record<string, Item>;
  vercel: Item & { detail: string; env: Record<string, string> };
  supabase: Item & { detail: string; missing: string };
  since: string; // {time}
  checkedAgo: string; // {ago}
  pipelinesTitle: string;
  pipelinesIntro: string;
  pipelines: Record<PipelineKey, Item>;
  lastWrite: string; // {ago}
  never: string;
  problems: string; // {n}
  systemAlerts: string; // {n}
  systemAlertsNone: string;
  systemAlertsMissing: string;
  systemAlertsLink: string;
  incidentsTitle: string;
  incidentsIntro: string;
  incidentsNone: string;
  open: string;
  lasted: string; // {d}
  status: Record<Health, string>;
  ago: { now: string; m: string; h: string; d: string };
};

const en: SystemStatusText = {
  title: 'System status',
  lede: 'Everything VRM Monitor depends on, in one place. A watchdog inside the database checks the key services every 5 minutes and emails you when one fails, and again when it recovers. It does not depend on the API server, so it still works when that server is down.',
  overall: {
    ok: 'Everything is working',
    warn: 'Working, with something to look at',
    fail: 'Something is down',
    unknown: 'Status unknown',
  },
  watchdogLine: 'Watchdog last ran {time} · alerts go to {emails}',
  watchdogOff: 'The watchdog is switched off: no emails will be sent.',
  watchdogMissing: 'The watchdog is not installed in the database yet (sql/vrm_watchdog.sql).',
  watchdogStopped: 'The watchdog has not run for more than 15 minutes, so the results below are old. Check the vrm-watchdog job in Supabase (Integrations → Cron).',
  servicesTitle: 'Services',
  servicesIntro: 'The outside services the product runs on. A red card here means customers are affected or soon will be.',
  checks: {
    data: { name: 'VRM data', rhythm: 'New readings every 15 minutes' },
    render: { name: 'API server (Render)', rhythm: 'Answers /health' },
    cronjob: { name: 'Scheduler (cron-job.org)', rhythm: 'Starts the 15-minute sweep' },
    resend: { name: 'Email (Resend)', rhythm: 'Alerts and reports by email' },
  },
  vercel: {
    name: 'Web app (Vercel)',
    rhythm: 'This page',
    detail: 'Serving this page.',
    env: { production: 'Production', preview: 'Preview', development: 'Local' },
  },
  supabase: {
    name: 'Database (Supabase)',
    rhythm: 'Space used of the plan',
    detail: '{used} of {limit} used ({pct}%).',
    missing: 'Size not available yet: run sql/vrm_system_status.sql.',
  },
  since: 'Since {time}',
  checkedAgo: 'Checked {ago}',
  pipelinesTitle: 'Background work',
  pipelinesIntro: 'Each job that keeps the data current, and when it last wrote something. These do not send email; look here when something seems off.',
  pipelines: {
    sweep: { name: 'Live sweep', rhythm: 'Every 15 minutes' },
    history: { name: 'Hourly history', rhythm: 'Every hour' },
    weather: { name: 'Weather', rhythm: 'About every 6 hours' },
    forecast: { name: 'Solar forecasts', rhythm: 'About every hour' },
    daily_sync: { name: 'Daily VRM sync', rhythm: 'Once a day per site' },
    ai: { name: 'AI summaries', rhythm: 'Once a day' },
    reports: { name: 'Reports', rhythm: 'On schedule; failures in the last 7 days' },
    push: { name: 'Phone notifications', rhythm: 'Last delivered' },
    vrm_tokens: { name: 'Customer VRM links', rhythm: 'Tokens that stopped working' },
    billing: { name: 'Billing events', rhythm: 'Payment provider; errors in the last 7 days' },
    jobs: { name: 'Manual jobs', rhythm: 'Imports and syncs; failures in the last 7 days' },
  },
  lastWrite: 'Last {ago}',
  never: 'Never',
  problems: '{n} with problems',
  systemAlerts: '{n} open alert(s) from the API about the monitor itself.',
  systemAlertsNone: 'No open alerts from the API about the monitor itself.',
  systemAlertsMissing: 'The API’s own alerts about the monitor are not stored yet: run sql/vrm_admin_alerts.sql.',
  systemAlertsLink: 'See them',
  incidentsTitle: 'Incidents',
  incidentsIntro: 'Each time a service failed, newest first. You got an email when it started and when it ended.',
  incidentsNone: 'No incidents yet.',
  open: 'Still open',
  lasted: 'Lasted {d}',
  status: { ok: 'OK', warn: 'Check', fail: 'Down', unknown: 'Unknown' },
  ago: { now: 'just now', m: '{n} min ago', h: '{n} h ago', d: '{n} days ago' },
};

const es: SystemStatusText = {
  title: 'Estado del sistema',
  lede: 'Todo aquello de lo que depende VRM Monitor, en un solo lugar. Un vigilante dentro de la base de datos revisa los servicios clave cada 5 minutos y te manda un correo cuando uno falla, y otro cuando vuelve. No depende del servidor de la API, así que sigue funcionando aunque ese servidor esté caído.',
  overall: {
    ok: 'Todo funciona',
    warn: 'Funciona, con algo que revisar',
    fail: 'Algo está caído',
    unknown: 'Estado desconocido',
  },
  watchdogLine: 'El vigilante corrió {time} · los avisos van a {emails}',
  watchdogOff: 'El vigilante está apagado: no se enviarán correos.',
  watchdogMissing: 'El vigilante todavía no está instalado en la base de datos (sql/vrm_watchdog.sql).',
  watchdogStopped: 'El vigilante no ha corrido en más de 15 minutos, así que lo de abajo está desactualizado. Revisá el trabajo vrm-watchdog en Supabase (Integrations → Cron).',
  servicesTitle: 'Servicios',
  servicesIntro: 'Los servicios externos sobre los que corre el producto. Una tarjeta roja aquí significa que los clientes están afectados o pronto lo estarán.',
  checks: {
    data: { name: 'Datos de VRM', rhythm: 'Lecturas nuevas cada 15 minutos' },
    render: { name: 'Servidor de la API (Render)', rhythm: 'Responde /health' },
    cronjob: { name: 'Programador (cron-job.org)', rhythm: 'Arranca el barrido de 15 minutos' },
    resend: { name: 'Correo (Resend)', rhythm: 'Alertas y reportes por correo' },
  },
  vercel: {
    name: 'App web (Vercel)',
    rhythm: 'Esta página',
    detail: 'Sirviendo esta página.',
    env: { production: 'Producción', preview: 'Vista previa', development: 'Local' },
  },
  supabase: {
    name: 'Base de datos (Supabase)',
    rhythm: 'Espacio usado del plan',
    detail: '{used} de {limit} usados ({pct}%).',
    missing: 'Tamaño todavía no disponible: corré sql/vrm_system_status.sql.',
  },
  since: 'Desde {time}',
  checkedAgo: 'Revisado {ago}',
  pipelinesTitle: 'Trabajo en segundo plano',
  pipelinesIntro: 'Cada proceso que mantiene los datos al día, y cuándo escribió algo por última vez. Estos no mandan correo; mirá aquí cuando algo parezca raro.',
  pipelines: {
    sweep: { name: 'Barrido en vivo', rhythm: 'Cada 15 minutos' },
    history: { name: 'Historial por hora', rhythm: 'Cada hora' },
    weather: { name: 'Clima', rhythm: 'Cada 6 horas, aprox.' },
    forecast: { name: 'Pronósticos solares', rhythm: 'Cada hora, aprox.' },
    daily_sync: { name: 'Sincronización diaria de VRM', rhythm: 'Una vez al día por sitio' },
    ai: { name: 'Resúmenes con IA', rhythm: 'Una vez al día' },
    reports: { name: 'Reportes', rhythm: 'Según calendario; fallos en los últimos 7 días' },
    push: { name: 'Notificaciones al celular', rhythm: 'Última entregada' },
    vrm_tokens: { name: 'Conexiones VRM de clientes', rhythm: 'Tokens que dejaron de funcionar' },
    billing: { name: 'Eventos de facturación', rhythm: 'Proveedor de pagos; errores en los últimos 7 días' },
    jobs: { name: 'Trabajos manuales', rhythm: 'Cargas y sincronizaciones; fallos en los últimos 7 días' },
  },
  lastWrite: 'Último {ago}',
  never: 'Nunca',
  problems: '{n} con problemas',
  systemAlerts: '{n} alerta(s) abierta(s) de la API sobre el propio monitor.',
  systemAlertsNone: 'No hay alertas abiertas de la API sobre el propio monitor.',
  systemAlertsMissing: 'Las alertas de la API sobre el propio monitor todavía no se guardan: corré sql/vrm_admin_alerts.sql.',
  systemAlertsLink: 'Verlas',
  incidentsTitle: 'Incidentes',
  incidentsIntro: 'Cada vez que un servicio falló, lo más reciente primero. Te llegó un correo al empezar y otro al terminar.',
  incidentsNone: 'Todavía no hay incidentes.',
  open: 'Sigue abierto',
  lasted: 'Duró {d}',
  status: { ok: 'OK', warn: 'Revisar', fail: 'Caído', unknown: 'Desconocido' },
  ago: { now: 'recién', m: 'hace {n} min', h: 'hace {n} h', d: 'hace {n} días' },
};

export function systemStatusText(lang: Lang): SystemStatusText {
  return lang === 'es' ? es : en;
}

/** "12 min ago" / "hace 3 h" — coarse on purpose. */
export function ago(text: SystemStatusText, iso: string, now: number): string {
  const min = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60_000));
  if (min < 1) return text.ago.now;
  if (min < 90) return text.ago.m.replace('{n}', String(min));
  const h = Math.round(min / 60);
  if (h < 48) return text.ago.h.replace('{n}', String(h));
  return text.ago.d.replace('{n}', String(Math.round(h / 24)));
}

/** "35 min" / "4 h" / "2 days" for how long an incident lasted. */
export function span(text: SystemStatusText, fromIso: string, toIso: string): string {
  return ago(text, fromIso, new Date(toIso).getTime()).replace(/^hace /, '').replace(/ ago$/, '');
}
