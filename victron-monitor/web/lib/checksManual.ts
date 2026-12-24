import type { Lang } from '@/lib/i18n/strings';

// The "Under the hood" manual: what is read from VRM and other sources, what is calculated, forecast and written by AI,
// and every alert, equipment check and heads-up the subscription includes, in plain words.
// The `tech` lines are app-only (never on the public page): they are the method, and the method is ours.
// One source for the public page (/under-the-hood, /es/under-the-hood) and the app's own "Under the hood" pages (/app/under-the-hood, /admin/under-the-hood).
// Keep it in step with victron/alerts.py (alert kinds and thresholds), victron/devices.py (equipment checks, its docstring
// lists them), the insight kinds in vrm_api/insights_service.py, and the data, scores and forecast notes in
// victron/vrm_samples.py, open_meteo.py, forecast.py, anomaly_*.py, savings.py and insight_ai.py.

export type CheckLevel = 'urgent' | 'alert' | 'notice' | 'app';

export type CheckItem = {
  name: string;
  /** What it is, or what triggers it. */
  when: string;
  /** For alerts and checks: how you hear about it. */
  level?: CheckLevel;
  /** For data, calculations and forecasts: a short neutral label (a source or how often). */
  tag?: string;
  /** The engineering detail behind it (readings used, thresholds, confirmations), behind a "Details" toggle. */
  tech?: string;
  /** A check worth pointing at (shown with a "Smart check" tag). */
  smart?: boolean;
};

/** The device a sub-list is about, drawn next to its title. */
export type PartIcon = 'charger' | 'battery' | 'inverter' | 'sun' | 'device';

export type CheckGroup = {
  id: 'sources' | 'calculated' | 'forecast' | 'ai' | 'alerts' | 'equipment' | 'headsups' | 'limits';
  title: string;
  intro: string;
  /** Sub-lists (equipment is split by device); a group without sub-lists has one, untitled. */
  parts: { title?: string; icon?: PartIcon; items: CheckItem[] }[];
};

export type ChecksManualText = {
  title: string;
  lede: string;
  /** Labels for the two halves of the page, shown above their groups. */
  halves: { data: string; checks: string; limits: string };
  /** The toggle that opens an item's engineering detail, and the line that points to it (app only). */
  details: string;
  detailsHint: string;
  levels: Record<CheckLevel, string>;
  levelsNote: string;
  smartTag: string;
  /** One line per level, for the "how it reaches you" cards above the alerts. */
  levelsHow: Record<CheckLevel, string>;
  /** The overview diagram at the top: what comes in, what is made of it, and where it reaches you. */
  flow: {
    in: { title: string; items: { label: string; sub: string }[] };
    mid: { title: string; sub: string };
    out: { title: string; items: { label: string; sub: string }[] };
  };
  /** "{n} items" under each group title. */
  count: string;
  groups: CheckGroup[];
};

const EN: ChecksManualText = {
  title: 'Under the hood',
  lede: 'Everything a subscription includes, in plain words: what is read from Victron VRM and other sources, what is calculated, forecast and written by AI, and every alert and check, with how you hear about it, plus where the monitoring stops.',
  detailsHint: 'Open "Details" on any item for the readings, thresholds and method behind it.',
  halves: { data: 'Data & insights', checks: 'Alerts & checks', limits: 'Limits' },
  details: 'Details',
  levels: { urgent: 'Urgent alert', alert: 'Alert', notice: 'Heads-up', app: 'Shown in the app' },
  levelsNote:
    'Alerts arrive by phone push, email or both (you choose, per type) and again when things are back to normal. An urgent alert is sent at once and again if a problem gets worse. "Shown in the app" means it appears on the site\'s Equipment table without a notification.',
  smartTag: 'Smart check',
  levelsHow: {
    urgent: 'Push and email at once, and again if it gets worse.',
    alert: 'Push, email or both, as you choose.',
    notice: 'Optional, and each one can be turned off.',
    app: 'On the Equipment table, no notification.',
  },
  flow: {
    in: {
      title: 'Comes in',
      items: [
        { label: 'Your Victron system', sub: 'Through VRM, every 15 min' },
        { label: 'Local weather', sub: 'Sun, cloud, storms' },
        { label: 'Your site settings', sub: 'Location, size, rates' },
      ],
    },
    mid: { title: 'VRM Monitor', sub: 'Calculates, forecasts, writes and checks, day and night' },
    out: {
      title: 'Reaches you',
      items: [
        { label: 'App and dashboards', sub: 'Every site, live' },
        { label: 'Phone push and email', sub: 'When something needs you' },
        { label: 'PDF reports', sub: 'Daily, weekly, monthly' },
      ],
    },
  },
  count: '{n} items',
  groups: [
    {
      id: 'sources',
      title: 'Where the data comes from',
      intro: 'Nothing is installed at the site: VRM Monitor reads what your Victron system already sends to VRM, plus public weather and solar data for the site\'s location.',
      parts: [
        {
          items: [
            { name: 'Live readings', tag: 'VRM API · every 15 min', when: 'Solar power (every charger and any Fronius-type inverter), home use, battery power and charge (SOC), grid import and export, grid voltage, battery voltage and temperature, inverter state and generator run time.', tech: 'VRM stats API, 15-minute averages. Codes: PVP (each charger) plus AC-coupled PV per phase, a1/a2 (AC consumption), bp (battery power), SOC, g1–g3 grid meter (else IP1–IP3 inverter input), IV1/IV2 (AC input voltage), V and BT (battery voltage and temperature), S (inverter state), Gt (generator run-time counter).'  },
            { name: 'Device diagnostics', tag: 'VRM API · every 15 min', when: 'One record per battery, inverter and solar charger: status, error codes, panel voltage and power, daily yield, battery modules online, warning flags. This is what the equipment checks read.', tech: 'VRM diagnostics endpoint, one record per device attribute, grouped by device instance. Chargers: PVV, PVP, ScS (state), ScERR (error), YT/YY (yield today/yesterday), ScV. Batteries: modules online and blocking flags from the BMS. Inverters: VE.Bus error, unit count, warning flags, ESS minimum SOC.'  },
            { name: "Victron's alarm log", tag: 'VRM API', when: 'Every alarm with when it started and cleared, including short ones a 15-minute check would miss, such as an overload that tripped the inverter for 30 seconds.', tech: 'VRM alarm-log endpoint. Used for overloads that tripped (about 30 s, too short for a 15-minute average) and for warnings that keep coming back.'  },
            { name: 'Daily totals and history', tag: 'VRM API or CSV', when: 'Energy per day (solar, use, grid, battery). From the VRM API, or from a VRM CSV export you upload; CSV is enough for reports, while live data, alerts and equipment checks need the API link.', tech: 'Days are cut at local midnight in the site\'s time zone. A day with too little coverage is marked partial and is not scored as if it were complete.'  },
            { name: 'Local weather', tag: 'Open-Meteo · hourly', when: "Sunlight (W/m²), cloud, temperature, rain chance and thunderstorm codes for the site's location: the last two weeks and the next three days.", tech: 'Open-Meteo hourly: shortwave radiation, cloud cover, temperature, precipitation and probability, weather code (95–99 = thunderstorm), sunshine duration, sunrise and sunset. Stored copy refreshed when over an hour old.'  },
            { name: 'Long-term sunlight', tag: 'PVGIS', when: "The average sunlight the location gets in each month over many years, used to judge what a site's panels should deliver.", tech: 'PVGIS (EU Joint Research Centre): average monthly kWh/kWp for the coordinates, a multi-year average. Cached per location.'  },
            { name: 'Electricity rates', tag: 'ARESEP · or your rate', when: 'For savings: Costa Rica residential tariffs from ARESEP, or a flat rate you enter for sites elsewhere. Without a rate, savings are not shown.', tech: 'Costa Rica: the ARESEP tiered residential (T-RE) formula, blended across distributors into one effective ₡/kWh. Elsewhere: the flat rate and currency set on the site.'  },
            { name: 'What you tell us', tag: 'Site settings', when: 'Location, installed solar size (kWp) and the outage reserve you want kept, where VRM does not already know them.' },
          ],
        },
      ],
    },
    {
      id: 'calculated',
      title: 'What is calculated',
      intro: 'Worked out in plain code from the data above, the same way every time. Nothing is guessed: a reading a site does not publish is left blank, never filled in.',
      parts: [
        {
          items: [
            { name: 'System score', tag: '0–100 · daily', when: 'One number for how healthy the system was: alarms, battery charge and cycling, temperature, voltage and equipment faults, with every point it lost spelled out.', tech: 'Starts at 100 and loses fixed points: alarm events (5 each, up to 25), low battery minimum (8 / 15 / 25 by depth; resting at the outage reserve is not penalised), deep cycling (5 / 10), battery over 40 °C (5) or 45 °C (15), battery under 46 V (10), never reached float (5). Limits depend on the system type (off-grid, backup, grid-tied). Each deduction is listed in the app.'  },
            { name: 'Grid score', tag: '0–100 · daily', when: 'Outage time, and how much of the home ran on the grid instead of solar or battery.', tech: 'Starts at 100: outage time and count (5 to 20, capped at 20), and the share of use from the grid (5 or 10 above the limits for the system type).'  },
            { name: 'Energy and independence', tag: 'Today · 7 · 30 days', when: 'Solar produced, energy used, grid bought and sold, battery in and out, and the share of use covered by your own solar and battery.', tech: 'Independence = 1 − grid energy ÷ energy used, from daily totals.'  },
            { name: 'Live energy flow', tag: 'Every 15 min', when: 'Solar, home, battery and grid on one diagram, for a site or added up across a property or the fleet.' },
            { name: 'Battery time', tag: 'Every 15 min', when: 'At the current load, how many hours the battery lasts, or how long until it is full. A snapshot that moves with the sun and the load.', tech: 'SOC × usable capacity ÷ current battery discharge power; when charging, (100% − SOC) × usable capacity ÷ charge power. It runs to 0%, not to the reserve, and needs the usable battery size.'  },
            { name: 'Savings', tag: 'Reports', when: 'Grid energy you did not have to buy, times your electricity rate. Energy sold to the grid is not counted, since how it is paid varies by utility.', tech: '(energy used − grid import) × rate. Exported energy is left out.'  },
          ],
        },
        {
          title: 'Trend checks (shown in the app, under "Worth a look")',
          items: [
            { name: 'Unexpected silence', tag: 'Every 15 min', when: 'Solar reads a real zero, twice in a row, at an hour this site normally produces.', tech: 'Only a real 0 W counts (a missing reading does not), in an hour this site has produced in before, on two consecutive sweeps.'  },
            { name: 'Quiet drift', tag: 'Daily', when: 'Solar slowly falling below this site\'s own normal, after allowing for the season.', tech: 'Last 14 days vs the previous 90, each normalised by the PVGIS monthly shape. Flags below 75%. Needs 30+ days of history.'  },
            { name: 'Underperformance', tag: 'Daily', when: 'Solar well below what the installed size should deliver for the sunlight the location got.', tech: 'Performance ratio over 14 days: actual kWh ÷ (installed kWp × PVGIS expected kWh/kWp). Flags under 70%. Needs the installed size.'  },
            { name: 'Incomplete charging', tag: 'Daily', when: 'The battery has not been reaching full charge on most recent days.', tech: 'Peak SOC under full on 5 or more of the last 7 days (at least 5 complete days needed). A day that peaked at 98% or more counts as full.'  },
          ],
        },
      ],
    },
    {
      id: 'forecast',
      title: 'What is forecast',
      intro: "Estimates, labelled as such wherever they are shown. They need the site's location.",
      parts: [
        {
          items: [
            { name: 'Solar tomorrow', tag: 'Weather + history', when: "How much solar to expect tomorrow, with a likely range, from the weather forecast and how this site has actually been producing.", tech: 'k = site kWh ÷ sunlight kWh/m² for each of the last 14 days (days under 1 kWh/m² ignored, at least 5 needed); tomorrow = forecast sunlight × median k, with the range from the spread of k. With too little history: kWp × 0.75 per kWh/m².'  },
            { name: 'Tonight', tag: 'Weather + history', when: 'Where the battery should be at sunrise after a usual night, based on the site\'s own night-time use.', tech: 'Stepped hour by hour from now to sunrise using this site\'s usual use for each hour, with the reserve as the floor on grid-tied sites.'  },
            { name: 'Backup if the grid fails', tag: 'Grid-tied sites', when: 'While the grid is up, a grid-tied battery only gives down to its reserve, so this is a what-if: how long the battery would carry the home if the grid failed now. Off-grid homes, or a grid that is out right now, get a real warning instead.', tech: 'Same hourly step, with the floor at 0 instead of the reserve, and labelled as a what-if. A grid outage is known from an open grid-outage alert.'  },
            { name: 'Storms', tag: 'Open-Meteo', when: 'A thunderstorm in the forecast, when it should arrive, and whether the battery will be well charged by then.', tech: 'Weather codes 95, 96 and 99 in the hourly forecast. Mentioned when the battery is expected under 60% at storm time (70% off-grid).'  },
            { name: 'Tips', tag: 'Weather + history', when: 'Short suggestions tied to the forecast, for example a sunny day that suits heavy loads at midday.' },
          ],
        },
      ],
    },
    {
      id: 'ai',
      title: 'What AI writes',
      intro: "AI only turns facts into readable words. Every fact and number is worked out first in plain code, and the AI's text is checked against them before it is shown.",
      parts: [
        {
          items: [
            { name: 'Daily summary', tag: 'Site and fleet', when: "A short read of the last full day: what was produced and used, and what needs attention. If the AI writes any number that isn't in the facts, the plain-facts version is shown instead.", tech: 'All findings are computed first. The model rewrites them as prose; every number in its answer must appear in the facts, and the shape and length are checked. Any miss, error or timeout shows the template text instead.'  },
            { name: 'Report story', tag: 'Daily · weekly · monthly', when: 'The plain-language narrative at the top of each PDF report, written from the same checked figures.' },
          ],
        },
      ],
    },
    {
      id: 'alerts',
      title: 'Alerts',
      intro: 'The things that need someone to act, checked about every 15 minutes, day and night. Growth & Fleet plans.',
      parts: [
        {
          items: [
            { name: 'Site offline', when: 'A site stops sending data for 45 minutes or more.', level: 'alert', tech: 'No new reading for 45 minutes: three sweeps, tolerating one missed run. The same rule as the dashboard\'s "Online" badge.'  },
            { name: 'Grid outage', when: 'Utility power drops out at a grid-connected site (the system is then on its battery). Clears when the grid is back.', level: 'alert', tech: 'AC input voltage (IV1/IV2), 15-minute average under 60 V opens; above 100 V clears (120 V legs). Only on sites that imported from the grid in the last 7 days. Not the "active input" flag, which also opens while solar carries the load.'  },
            { name: 'Low battery', when: 'Battery charge falls to 20% or less; urgent at 10%. Clears once it is back above 25%.', level: 'alert', tech: 'SOC from the battery monitor. Opens at 20%, urgent at 10%, clears above 25%, so it does not flicker.'  },
            { name: 'System alarm', when: "The Victron system's own alarms: overload, DC ripple, a temperature fault or cell imbalance. A short overload blip is ignored. An alarm cleared in VRM clears here too, and shows again if it comes back.", level: 'alert', tech: 'VRM\'s alarm codes. Overload must show on two sweeps in a row; DC ripple, temperature fault and cell imbalance are raised at once as urgent.'  },
            { name: 'Equipment problem', when: 'One of the equipment checks below finds a fault. Urgent for a burnt or open solar connection, a failed battery, offline battery modules, an inverter error or a missing inverter unit.', level: 'alert', tech: 'Raised when a device check reaches "bad". If a problem escalates to an urgent kind, it is sent again.'  },
            { name: 'VRM connection', when: 'The link to your Victron VRM account stops working, so data is no longer arriving.', level: 'alert', tech: 'VRM refuses the access token on a sync (for example it was revoked in VRM). Raised once per account, not per site.'  },
            { name: 'Generator running', when: 'Off-grid sites only: the AC input is live, so a generator is feeding the system. Off until you switch it on.', level: 'alert', tech: 'AC input voltage above 80 V opens (a generator just starting averages lower than its steady ~118 V), under 60 V clears.'  },
          ],
        },
      ],
    },
    {
      id: 'equipment',
      title: 'Equipment checks',
      intro: 'Every battery, inverter and solar charger behind a site, one by one, about every 15 minutes. Needs a VRM API connection.',
      parts: [
        {
          title: 'Solar chargers', icon: 'charger',
          items: [
            {
              name: 'Panel voltage lost in daylight',
              when: 'A charger stops seeing its panels while the sun is up — what a burnt or melted PV connector looks like, even with the DC breaker still on. 0 V at night never counts. Caught within 15–30 minutes.',
              level: 'urgent',
              smart: true, tech: 'PVV under 10 V, or under 50% of the median of its last 30 daytime readings (taken while producing over 50 W; at least 6 needed). Daylight = local sunlight ≥ 200 W/m², or a sibling charger producing ≥ 100 W, or 10:00–14:00 local without weather. Under 10 V: two sweeps confirm, one is enough when both the sun and a healthy sibling agree. Only lower than usual: four sweeps in a row (about an hour), so a shadow or a passing cloud is not raised.' ,
            },
            { name: 'Charger error', when: 'The charger reports an error code or a Fault state.', level: 'alert' },
            { name: 'No output', when: 'Almost nothing produced all day while the other chargers at the site produced normally.', level: 'alert', tech: 'Yield under 0.1 kWh and peak under 50 W, while the site\'s other chargers made at least 1 kWh.'  },
            { name: 'Low output', when: "Far below its own normal while its siblings are normal. One day shows in the app; two days in a row raises an alert. A cloudy day that lowers every charger isn't flagged.", level: 'alert', tech: 'Under 30% of its own median day while siblings are at 70% or more of theirs. Needs 5 days of its own history.'  },
            { name: 'Not reporting', when: 'No reading from the charger for 45 minutes or more.', level: 'alert', tech: 'Last reading over 45 minutes old.'  },
          ],
        },
        {
          title: 'Batteries', icon: 'battery',
          items: [
            { name: 'Modules offline', when: 'Fewer battery modules online than the site normally has.', level: 'urgent' },
            { name: 'Battery failure', when: "The battery's own internal failure alarm.", level: 'urgent' },
            { name: 'Charging blocked', when: 'Modules are refusing charge or discharge while the battery is not full.', level: 'app' },
          ],
        },
        {
          title: 'Inverter / chargers', icon: 'inverter',
          items: [
            { name: 'Inverter error', when: 'A VE.Bus error on a MultiPlus or Quattro.', level: 'urgent' },
            { name: 'Unit missing', when: 'Fewer inverter units than the site normally has (for example one of a split-phase pair).', level: 'urgent' },
            { name: 'Inverter warning', when: "A unit's warning flags are set.", level: 'app' },
            { name: 'No outage reserve', when: 'A grid-connected battery site that does not keep at least 30% back for a power cut.', level: 'app' },
          ],
        },
        {
          title: 'Solar inverters (Fronius and similar)', icon: 'sun',
          items: [
            {
              name: 'Error in full sun',
              when: 'The inverter says Error while there is real sun to run it. "Error" at dawn, dusk or under a dark storm is normal and ignored.',
              level: 'alert',
              smart: true, tech: 'Status "Error" with local sunlight ≥ 300 W/m² (10:00–14:00 local without weather), on 3 sweeps in a row. Never flagged for not reporting, since it sleeps at night.' ,
            },
          ],
        },
        {
          title: 'Any device', icon: 'device',
          items: [{ name: 'Gone missing', when: 'A device disappears from the system for two checks in a row.', level: 'alert', tech: 'A device instance seen before is absent from diagnostics on 2 sweeps in a row.'  }],
        },
      ],
    },
    {
      id: 'headsups',
      title: 'Heads-ups',
      intro: "Optional notifications that aren't alarms. Each can be turned on or off. Growth & Fleet plans.",
      parts: [
        {
          items: [
            { name: 'Daily outlook', when: 'Every morning: how much solar to expect, any storm and when, and the battery level.', level: 'notice' },
            { name: 'Great solar day ahead', when: 'The evening before a day with clearly more sun than usual, a good day for heavy loads at midday.', level: 'notice' },
            { name: 'Storm and a low battery', when: 'A thunderstorm is a few hours away and the battery is low, while there is still time to charge it.', level: 'notice' },
            { name: 'High use right now', when: 'Use has been well above normal for this hour for a while.', level: 'notice' },
            { name: 'A high-use day', when: 'Yesterday used a lot more than a usual day.', level: 'notice' },
          ],
        },
      ],
    },
    {
      id: 'limits',
      title: 'What it does not do',
      intro: 'Where the monitoring stops, so you know what to rely on it for and what still needs a person on site.',
      parts: [
        {
          items: [
            { name: 'It only reads', when: 'VRM Monitor never sends commands to your system or changes a setting. It cannot switch anything off, even in an emergency.' },
            { name: '15-minute resolution', when: 'Readings are 15-minute averages, so an alert usually arrives 15–30 minutes after the event. Very short events show only if Victron logs them as an alarm.' },
            { name: 'Only what VRM receives', when: 'If the GX loses internet, there is no data and all we can say is that the site went offline. Equipment that is not connected to the GX, or a reading a site does not publish, cannot be checked; it is left blank, never estimated.' },
            { name: 'Weather is a model', when: "Open-Meteo is a weather model for the area, not a sensor at your site. A local cloud or shade it doesn't see can make a check or a forecast less exact." },
            { name: 'Needs some history', when: 'Checks that compare a device or a site to its own normal need a few days to weeks of data first. A total loss of panel voltage is caught from day one.' },
            { name: 'Estimates are estimates', when: 'Forecasts, battery time and savings are worked out from data, not measured. They are labelled as estimates wherever they appear.' },
            { name: 'Not a safety system', when: 'It can spot the signs a fault leaves in the data, like a charger that loses its panels. It does not replace breakers, fuses, smoke detection or a regular inspection by a technician.' },
          ],
        },
      ],
    },
  ],
};

const ES: ChecksManualText = {
  title: 'Por dentro',
  lede: 'Todo lo que incluye la suscripción, en palabras simples: qué se lee de Victron VRM y otras fuentes, qué se calcula, pronostica y escribe con IA, y cada alerta y chequeo, con cómo te enterás, más dónde termina el monitoreo.',
  detailsHint: 'Abrí «Detalle» en cualquier punto para ver las lecturas, umbrales y método detrás.',
  halves: { data: 'Datos y análisis', checks: 'Alertas y chequeos', limits: 'Límites' },
  details: 'Detalle',
  levels: { urgent: 'Alerta urgente', alert: 'Alerta', notice: 'Aviso', app: 'Se ve en la app' },
  levelsNote:
    'Las alertas llegan por notificación al teléfono, correo o ambos (vos elegís, por tipo) y otra vez cuando todo vuelve a la normalidad. Una alerta urgente se envía de inmediato y otra vez si el problema empeora. «Se ve en la app» significa que aparece en la tabla de Equipos del sitio, sin notificación.',
  smartTag: 'Chequeo inteligente',
  levelsHow: {
    urgent: 'Notificación y correo de inmediato, y otra vez si empeora.',
    alert: 'Notificación, correo o ambos, como prefieras.',
    notice: 'Opcional, y cada uno se puede apagar.',
    app: 'En la tabla de Equipos, sin notificación.',
  },
  flow: {
    in: {
      title: 'Entra',
      items: [
        { label: 'Tu sistema Victron', sub: 'Por VRM, cada 15 min' },
        { label: 'Clima local', sub: 'Sol, nubes, tormentas' },
        { label: 'Ajustes del sitio', sub: 'Ubicación, tamaño, tarifas' },
      ],
    },
    mid: { title: 'VRM Monitor', sub: 'Calcula, pronostica, redacta y revisa, de día y de noche' },
    out: {
      title: 'Te llega',
      items: [
        { label: 'App y paneles', sub: 'Cada sitio, en vivo' },
        { label: 'Notificación y correo', sub: 'Cuando algo te necesita' },
        { label: 'Reportes PDF', sub: 'Diarios, semanales, mensuales' },
      ],
    },
  },
  count: '{n} puntos',
  groups: [
    {
      id: 'sources',
      title: 'De dónde vienen los datos',
      intro: 'No se instala nada en el sitio: VRM Monitor lee lo que tu sistema Victron ya envía a VRM, más datos públicos de clima y sol para la ubicación del sitio.',
      parts: [
        {
          items: [
            { name: 'Lecturas en vivo', tag: 'API de VRM · cada 15 min', when: 'Potencia solar (cada cargador y cualquier inversor tipo Fronius), consumo de la casa, potencia y carga de la batería (SOC), importación y exportación de red, voltaje de red, voltaje y temperatura de batería, estado del inversor y horas del generador.', tech: 'API de estadísticas de VRM, promedios de 15 minutos. Códigos: PVP (cada cargador) más FV acoplada en CA por fase, a1/a2 (consumo CA), bp (potencia de batería), SOC, g1–g3 medidor de red (si no, IP1–IP3 entrada del inversor), IV1/IV2 (voltaje de entrada CA), V y BT (voltaje y temperatura de batería), S (estado del inversor), Gt (contador de horas del generador).'  },
            { name: 'Diagnósticos de equipos', tag: 'API de VRM · cada 15 min', when: 'Un registro por batería, inversor y cargador solar: estado, códigos de error, voltaje y potencia de paneles, producción del día, módulos de batería en línea, banderas de advertencia. Es lo que leen los chequeos de equipos.', tech: 'Endpoint de diagnósticos de VRM, un registro por atributo de equipo, agrupado por instancia. Cargadores: PVV, PVP, ScS (estado), ScERR (error), YT/YY (producción hoy/ayer), ScV. Baterías: módulos en línea y bloqueos del BMS. Inversores: error VE.Bus, cantidad de unidades, banderas de advertencia, SOC mínimo del ESS.'  },
            { name: 'Registro de alarmas de Victron', tag: 'API de VRM', when: 'Cada alarma con su inicio y fin, incluso las cortas que un chequeo cada 15 minutos no vería, como una sobrecarga que apagó el inversor 30 segundos.', tech: 'Endpoint alarm-log de VRM. Se usa para sobrecargas que dispararon (unos 30 s, muy poco para un promedio de 15 minutos) y para advertencias que se repiten.'  },
            { name: 'Totales diarios e historial', tag: 'API de VRM o CSV', when: 'Energía por día (solar, consumo, red, batería). Desde la API de VRM o desde una exportación CSV de VRM que subís; el CSV alcanza para los reportes, mientras que los datos en vivo, las alertas y los chequeos de equipos requieren la conexión por API.', tech: 'Los días se cortan a medianoche en la zona horaria del sitio. Un día con poca cobertura se marca parcial y no se califica como si estuviera completo.'  },
            { name: 'Clima local', tag: 'Open-Meteo · cada hora', when: 'Radiación solar (W/m²), nubosidad, temperatura, probabilidad de lluvia y códigos de tormenta eléctrica para la ubicación del sitio: las últimas dos semanas y los próximos tres días.', tech: 'Open-Meteo por hora: radiación de onda corta, nubosidad, temperatura, precipitación y probabilidad, código de clima (95–99 = tormenta eléctrica), duración del sol, amanecer y atardecer. La copia guardada se renueva cuando tiene más de una hora.'  },
            { name: 'Sol de largo plazo', tag: 'PVGIS', when: 'El sol promedio que recibe la ubicación en cada mes a lo largo de muchos años, para juzgar cuánto deberían rendir los paneles de un sitio.', tech: 'PVGIS (Centro Común de Investigación de la UE): kWh/kWp mensuales promedio para las coordenadas, un promedio de muchos años. Guardado por ubicación.'  },
            { name: 'Tarifas eléctricas', tag: 'ARESEP · o tu tarifa', when: 'Para el ahorro: las tarifas residenciales de Costa Rica de ARESEP, o una tarifa fija que ingresás para sitios en otros países. Sin tarifa, el ahorro no se muestra.', tech: 'Costa Rica: la fórmula escalonada residencial (T-RE) de ARESEP, combinada entre distribuidoras en un ₡/kWh efectivo. Otros países: la tarifa fija y moneda del sitio.'  },
            { name: 'Lo que nos indicás', tag: 'Ajustes del sitio', when: 'Ubicación, tamaño solar instalado (kWp) y la reserva para cortes que querés guardar, cuando VRM no los conoce.' },
          ],
        },
      ],
    },
    {
      id: 'calculated',
      title: 'Qué se calcula',
      intro: 'Se calcula con código simple a partir de los datos de arriba, siempre de la misma forma. Nada se inventa: una lectura que un sitio no publica queda en blanco, nunca se rellena.',
      parts: [
        {
          items: [
            { name: 'Puntaje de sistema', tag: '0–100 · diario', when: 'Un número que dice qué tan sano estuvo el sistema: alarmas, carga y ciclado de la batería, temperatura, voltaje y fallas de equipos, con cada punto descontado explicado.', tech: 'Empieza en 100 y pierde puntos fijos: eventos de alarma (5 c/u, hasta 25), mínimo de batería bajo (8 / 15 / 25 según qué tan bajo; quedarse en la reserva para cortes no se penaliza), ciclado profundo (5 / 10), batería sobre 40 °C (5) o 45 °C (15), batería bajo 46 V (10), nunca llegó a flotación (5). Los límites dependen del tipo de sistema (aislado, respaldo, con red). Cada descuento aparece en la app.'  },
            { name: 'Puntaje de red', tag: '0–100 · diario', when: 'Tiempo sin red, y cuánto de la casa funcionó con la red en vez de solar o batería.', tech: 'Empieza en 100: tiempo y cantidad de cortes (5 a 20, con tope de 20) y la parte del consumo que vino de la red (5 o 10 sobre los límites del tipo de sistema).'  },
            { name: 'Energía e independencia', tag: 'Hoy · 7 · 30 días', when: 'Solar producida, energía consumida, red comprada y vendida, entrada y salida de batería, y la parte del consumo cubierta por tu propia solar y batería.', tech: 'Independencia = 1 − energía de red ÷ energía consumida, con totales diarios.'  },
            { name: 'Flujo de energía en vivo', tag: 'Cada 15 min', when: 'Solar, casa, batería y red en un diagrama, para un sitio o sumado en una propiedad o toda la flota.' },
            { name: 'Tiempo de batería', tag: 'Cada 15 min', when: 'Con el consumo actual, cuántas horas dura la batería, o cuánto falta para que se llene. Una foto del momento que cambia con el sol y el consumo.', tech: 'SOC × capacidad utilizable ÷ potencia de descarga actual; cargando, (100% − SOC) × capacidad utilizable ÷ potencia de carga. Cuenta hasta 0%, no hasta la reserva, y requiere el tamaño utilizable de la batería.'  },
            { name: 'Ahorro', tag: 'Reportes', when: 'La energía de red que no tuviste que comprar, por tu tarifa eléctrica. La energía vendida a la red no se cuenta, porque cómo se paga cambia según la distribuidora.', tech: '(energía consumida − importación de red) × tarifa. La energía exportada se deja fuera.'  },
          ],
        },
        {
          title: 'Chequeos de tendencia (en la app, en «Vale la pena revisar»)',
          items: [
            { name: 'Silencio inesperado', tag: 'Cada 15 min', when: 'La solar marca un cero real, dos veces seguidas, a una hora en que este sitio normalmente produce.', tech: 'Solo cuenta un 0 W real (una lectura faltante no), a una hora en que el sitio ya ha producido antes, en dos chequeos seguidos.'  },
            { name: 'Caída gradual', tag: 'Diario', when: 'La solar va bajando poco a poco respecto a lo normal del propio sitio, considerando la época del año.', tech: 'Últimos 14 días contra los 90 anteriores, cada uno normalizado con la forma mensual de PVGIS. Se marca bajo 75%. Requiere más de 30 días de historial.'  },
            { name: 'Bajo rendimiento', tag: 'Diario', when: 'La solar muy por debajo de lo que el tamaño instalado debería dar con el sol que recibió la ubicación.', tech: 'Índice de rendimiento en 14 días: kWh reales ÷ (kWp instalados × kWh/kWp esperados de PVGIS). Se marca bajo 70%. Requiere el tamaño instalado.'  },
            { name: 'Carga incompleta', tag: 'Diario', when: 'La batería no ha estado llegando a carga completa en la mayoría de los últimos días.', tech: 'SOC máximo por debajo de lleno en 5 o más de los últimos 7 días (se necesitan al menos 5 días completos). Un día que llegó a 98% o más cuenta como lleno.'  },
          ],
        },
      ],
    },
    {
      id: 'forecast',
      title: 'Qué se pronostica',
      intro: 'Estimaciones, marcadas como tales donde se muestran. Requieren la ubicación del sitio.',
      parts: [
        {
          items: [
            { name: 'Solar de mañana', tag: 'Clima + historial', when: 'Cuánta solar esperar mañana, con un rango probable, según el pronóstico del clima y cómo ha venido produciendo este sitio.', tech: 'k = kWh del sitio ÷ sol en kWh/m² para cada uno de los últimos 14 días (se ignoran días bajo 1 kWh/m²; se necesitan al menos 5); mañana = sol pronosticado × mediana de k, con el rango según la dispersión de k. Con poco historial: kWp × 0,75 por kWh/m².'  },
            { name: 'Esta noche', tag: 'Clima + historial', when: 'Dónde debería estar la batería al amanecer después de una noche normal, según el consumo nocturno del propio sitio.', tech: 'Se calcula hora por hora desde ahora hasta el amanecer con el consumo habitual del sitio para cada hora, con la reserva como piso en sitios con red.'  },
            { name: 'Respaldo si cae la red', tag: 'Sitios con red', when: 'Mientras hay red, una batería conectada a la red solo baja hasta su reserva, así que esto es un supuesto: cuánto aguantaría la casa si la red fallara ahora. Las casas aisladas, o una red que está caída ahora, reciben una advertencia real.', tech: 'El mismo cálculo por hora, con el piso en 0 en vez de la reserva, y marcado como supuesto. Un corte de red se conoce por una alerta de corte abierta.'  },
            { name: 'Tormentas', tag: 'Open-Meteo', when: 'Una tormenta eléctrica en el pronóstico, cuándo debería llegar y si la batería estará bien cargada para entonces.', tech: 'Códigos de clima 95, 96 y 99 en el pronóstico por hora. Se menciona cuando se espera la batería bajo 60% a la hora de la tormenta (70% en sitios aislados).'  },
            { name: 'Consejos', tag: 'Clima + historial', when: 'Sugerencias cortas ligadas al pronóstico, por ejemplo un día soleado ideal para las cargas pesadas al mediodía.' },
          ],
        },
      ],
    },
    {
      id: 'ai',
      title: 'Qué escribe la IA',
      intro: 'La IA solo convierte datos en texto fácil de leer. Cada dato y cada número se calcula antes con código simple, y el texto de la IA se compara contra ellos antes de mostrarse.',
      parts: [
        {
          items: [
            { name: 'Resumen diario', tag: 'Sitio y flota', when: 'Una lectura corta del último día completo: qué se produjo y consumió, y qué necesita atención. Si la IA escribe algún número que no está en los datos, se muestra la versión con los datos simples.', tech: 'Todos los hallazgos se calculan antes. El modelo los reescribe como texto; cada número de su respuesta debe estar en los datos, y se revisan forma y largo. Ante cualquier falla, error o demora se muestra el texto de plantilla.'  },
            { name: 'Relato del reporte', tag: 'Diario · semanal · mensual', when: 'El texto en lenguaje simple al inicio de cada reporte PDF, escrito con las mismas cifras verificadas.' },
          ],
        },
      ],
    },
    {
      id: 'alerts',
      title: 'Alertas',
      intro: 'Lo que necesita que alguien actúe, revisado cada 15 minutos aproximadamente, de día y de noche. Planes Growth y Fleet.',
      parts: [
        {
          items: [
            { name: 'Sitio sin conexión', when: 'Un sitio deja de enviar datos por 45 minutos o más.', level: 'alert', tech: 'Sin lecturas nuevas por 45 minutos: tres chequeos, tolerando uno perdido. La misma regla que la etiqueta «En línea» del tablero.'  },
            { name: 'Corte de red', when: 'Se va la energía de la red en un sitio conectado a la red (el sistema queda con su batería). Se resuelve cuando vuelve la red.', level: 'alert', tech: 'Voltaje de entrada CA (IV1/IV2): promedio de 15 minutos bajo 60 V abre; sobre 100 V cierra (fases de 120 V). Solo en sitios que importaron de la red en los últimos 7 días. No la bandera de «entrada activa», que también se abre cuando la solar carga la casa.'  },
            { name: 'Batería baja', when: 'La carga baja a 20% o menos; urgente al 10%. Se resuelve cuando vuelve a superar el 25%.', level: 'alert', tech: 'SOC del monitor de batería. Abre en 20%, urgente en 10%, cierra sobre 25%, para que no parpadee.'  },
            { name: 'Alarma del sistema', when: 'Las alarmas propias del sistema Victron: sobrecarga, rizado DC, falla de temperatura o desbalance de celdas. Una sobrecarga breve se ignora. Una alarma borrada en VRM también se borra aquí, y vuelve a aparecer si regresa.', level: 'alert', tech: 'Códigos de alarma de VRM. La sobrecarga debe verse en dos chequeos seguidos; rizado DC, falla de temperatura y desbalance de celdas se envían de inmediato como urgentes.'  },
            { name: 'Problema de equipo', when: 'Uno de los chequeos de equipos de abajo encuentra una falla. Urgente ante una conexión solar quemada o abierta, una batería en falla, módulos de batería fuera de línea, un error de inversor o una unidad de inversor ausente.', level: 'alert', tech: 'Se genera cuando un chequeo de equipo llega a «mal». Si el problema escala a un tipo urgente, se envía otra vez.'  },
            { name: 'Conexión con VRM', when: 'El enlace con tu cuenta de Victron VRM deja de funcionar, así que ya no llegan datos.', level: 'alert', tech: 'VRM rechaza el token de acceso en una sincronización (por ejemplo, se revocó en VRM). Una vez por cuenta, no por sitio.'  },
            { name: 'Generador en marcha', when: 'Solo sitios aislados de la red: la entrada de CA está activa, así que un generador alimenta el sistema. Desactivada hasta que la actives.', level: 'alert', tech: 'Voltaje de entrada CA sobre 80 V abre (un generador que recién arranca promedia menos que sus ~118 V estables), bajo 60 V cierra.'  },
          ],
        },
      ],
    },
    {
      id: 'equipment',
      title: 'Chequeos de equipos',
      intro: 'Cada batería, inversor y cargador solar de un sitio, uno por uno, cada 15 minutos aproximadamente. Requiere conexión por la API de VRM.',
      parts: [
        {
          title: 'Cargadores solares', icon: 'charger',
          items: [
            {
              name: 'Sin voltaje de paneles con luz de día',
              when: 'Un cargador deja de ver sus paneles con el sol arriba: así se ve un conector FV quemado o derretido, aunque el breaker DC siga arriba. 0 V de noche nunca cuenta. Se detecta en 15 a 30 minutos.',
              level: 'urgent',
              smart: true, tech: 'PVV bajo 10 V, o bajo el 50% de la mediana de sus últimas 30 lecturas diurnas (tomadas produciendo más de 50 W; se necesitan al menos 6). Luz de día = sol local ≥ 200 W/m², u otro cargador produciendo ≥ 100 W, o 10:00–14:00 hora local sin clima. Bajo 10 V: dos chequeos confirman, uno basta cuando el sol y un cargador sano coinciden. Solo más bajo de lo usual: cuatro chequeos seguidos (cerca de una hora), para que una sombra o una nube pasajera no se reporte.' ,
            },
            { name: 'Error del cargador', when: 'El cargador reporta un código de error o estado de falla.', level: 'alert' },
            { name: 'Sin producción', when: 'Casi nada producido en todo el día mientras los demás cargadores del sitio produjeron normal.', level: 'alert', tech: 'Producción bajo 0,1 kWh y pico bajo 50 W, mientras los otros cargadores del sitio hicieron al menos 1 kWh.'  },
            { name: 'Producción baja', when: 'Muy por debajo de lo normal para él mientras sus pares están normales. Un día se ve en la app; dos días seguidos genera una alerta. Un día nublado que baja a todos los cargadores no se marca.', level: 'alert', tech: 'Bajo el 30% de su propio día mediano mientras sus pares están al 70% o más del suyo. Requiere 5 días de historial propio.'  },
            { name: 'No reporta', when: 'Sin lecturas del cargador por 45 minutos o más.', level: 'alert', tech: 'Última lectura con más de 45 minutos.'  },
          ],
        },
        {
          title: 'Baterías', icon: 'battery',
          items: [
            { name: 'Módulos fuera de línea', when: 'Menos módulos de batería en línea de los que el sitio tiene normalmente.', level: 'urgent' },
            { name: 'Falla de batería', when: 'La alarma interna de falla de la propia batería.', level: 'urgent' },
            { name: 'Carga bloqueada', when: 'Los módulos rechazan carga o descarga sin que la batería esté llena.', level: 'app' },
          ],
        },
        {
          title: 'Inversores / cargadores', icon: 'inverter',
          items: [
            { name: 'Error de inversor', when: 'Un error VE.Bus en un MultiPlus o Quattro.', level: 'urgent' },
            { name: 'Unidad ausente', when: 'Menos unidades de inversor de las que el sitio tiene normalmente (por ejemplo una de un par en fase partida).', level: 'urgent' },
            { name: 'Advertencia de inversor', when: 'Una unidad tiene banderas de advertencia activas.', level: 'app' },
            { name: 'Sin reserva para cortes', when: 'Un sitio con batería conectado a la red que no guarda al menos un 30% para un corte de luz.', level: 'app' },
          ],
        },
        {
          title: 'Inversores solares (Fronius y similares)', icon: 'sun',
          items: [
            {
              name: 'Error a pleno sol',
              when: 'El inversor dice Error cuando hay sol de verdad para funcionar. «Error» al amanecer, al atardecer o bajo una tormenta oscura es normal y se ignora.',
              level: 'alert',
              smart: true, tech: 'Estado «Error» con sol local ≥ 300 W/m² (10:00–14:00 hora local sin clima), en 3 chequeos seguidos. Nunca se marca por no reportar, porque de noche se apaga.' ,
            },
          ],
        },
        {
          title: 'Cualquier equipo', icon: 'device',
          items: [{ name: 'Desaparecido', when: 'Un equipo desaparece del sistema por dos chequeos seguidos.', level: 'alert', tech: 'Una instancia de equipo vista antes no aparece en los diagnósticos en 2 chequeos seguidos.'  }],
        },
      ],
    },
    {
      id: 'headsups',
      title: 'Avisos',
      intro: 'Notificaciones opcionales que no son alarmas. Cada una se puede activar o desactivar. Planes Growth y Fleet.',
      parts: [
        {
          items: [
            { name: 'Panorama del día', when: 'Cada mañana: cuánta energía solar esperar, si hay tormenta y cuándo, y el nivel de la batería.', level: 'notice' },
            { name: 'Gran día solar en camino', when: 'La noche antes de un día con claramente más sol de lo habitual: buen día para las cargas pesadas al mediodía.', level: 'notice' },
            { name: 'Tormenta y batería baja', when: 'Una tormenta eléctrica está a pocas horas y la batería está baja, cuando todavía hay tiempo de cargarla.', level: 'notice' },
            { name: 'Consumo alto ahora', when: 'El consumo lleva un rato muy por encima de lo normal para esta hora.', level: 'notice' },
            { name: 'Un día de mucho consumo', when: 'Ayer se usó bastante más que un día habitual.', level: 'notice' },
          ],
        },
      ],
    },
    {
      id: 'limits',
      title: 'Lo que no hace',
      intro: 'Dónde termina el monitoreo, para que sepás en qué confiar y qué sigue necesitando a una persona en el sitio.',
      parts: [
        {
          items: [
            { name: 'Solo lee', when: 'VRM Monitor nunca envía comandos a tu sistema ni cambia un ajuste. No puede apagar nada, ni siquiera en una emergencia.' },
            { name: 'Resolución de 15 minutos', when: 'Las lecturas son promedios de 15 minutos, así que una alerta suele llegar 15 a 30 minutos después del evento. Los eventos muy cortos solo se ven si Victron los registra como alarma.' },
            { name: 'Solo lo que recibe VRM', when: 'Si el GX pierde internet no hay datos, y solo podemos decir que el sitio quedó sin conexión. Los equipos no conectados al GX, o una lectura que un sitio no publica, no se pueden revisar; quedan en blanco, nunca se estiman.' },
            { name: 'El clima es un modelo', when: 'Open-Meteo es un modelo de clima para la zona, no un sensor en tu sitio. Una nube o sombra local que no ve puede hacer menos exacto un chequeo o un pronóstico.' },
            { name: 'Necesita algo de historial', when: 'Los chequeos que comparan un equipo o un sitio con lo normal para él necesitan primero de unos días a unas semanas de datos. La pérdida total del voltaje de paneles se detecta desde el primer día.' },
            { name: 'Las estimaciones son estimaciones', when: 'Los pronósticos, el tiempo de batería y el ahorro se calculan a partir de datos, no se miden. Se marcan como estimaciones donde aparecen.' },
            { name: 'No es un sistema de seguridad', when: 'Puede ver las señales que una falla deja en los datos, como un cargador que pierde sus paneles. No reemplaza breakers, fusibles, detección de humo ni una revisión periódica de un técnico.' },
          ],
        },
      ],
    },
  ],
};

export function checksManual(lang: Lang): ChecksManualText {
  return lang === 'es' ? ES : EN;
}
