import type { Lang } from '@/lib/i18n/strings';

// The "Under the hood" manual: what is read from VRM and other sources, what is calculated, forecast and written by AI,
// and every alert, equipment check and heads-up the subscription includes, in plain words.
// One source for the public page (/under-the-hood, /es/under-the-hood) and the app's Alerts → "Under the hood" tab.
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
  /** A check worth pointing at (shown with a "Smart check" tag). */
  smart?: boolean;
};

export type CheckGroup = {
  id: 'sources' | 'calculated' | 'forecast' | 'ai' | 'alerts' | 'equipment' | 'headsups';
  title: string;
  intro: string;
  /** Sub-lists (equipment is split by device); a group without sub-lists has one, untitled. */
  parts: { title?: string; items: CheckItem[] }[];
};

export type ChecksManualText = {
  title: string;
  lede: string;
  /** Labels for the two halves of the page, shown above their groups. */
  halves: { data: string; checks: string };
  levels: Record<CheckLevel, string>;
  levelsNote: string;
  smartTag: string;
  groups: CheckGroup[];
};

const EN: ChecksManualText = {
  title: 'Under the hood',
  lede: 'Everything a subscription includes, in plain words: what is read from Victron VRM and other sources, what is calculated, forecast and written by AI, and every alert and check, with how you hear about it.',
  halves: { data: 'Data & insights', checks: 'Alerts & checks' },
  levels: { urgent: 'Urgent alert', alert: 'Alert', notice: 'Heads-up', app: 'Shown in the app' },
  levelsNote:
    'Alerts arrive by phone push, email or both (you choose, per type) and again when things are back to normal. An urgent alert is sent at once and again if a problem gets worse. "Shown in the app" means it appears on the site\'s Equipment table without a notification.',
  smartTag: 'Smart check',
  groups: [
    {
      id: 'sources',
      title: 'Where the data comes from',
      intro: 'Nothing is installed at the site: VRM Monitor reads what your Victron system already sends to VRM, plus public weather and solar data for the site\'s location.',
      parts: [
        {
          items: [
            { name: 'Live readings', tag: 'VRM API · every 15 min', when: 'Solar power (every charger and any Fronius-type inverter), home use, battery power and charge (SOC), grid import and export, grid voltage, battery voltage and temperature, inverter state and generator run time.' },
            { name: 'Device diagnostics', tag: 'VRM API · every 15 min', when: 'One record per battery, inverter and solar charger: status, error codes, panel voltage and power, daily yield, battery modules online, warning flags. This is what the equipment checks read.' },
            { name: "Victron's alarm log", tag: 'VRM API', when: 'Every alarm with when it started and cleared, including short ones a 15-minute check would miss, such as an overload that tripped the inverter for 30 seconds.' },
            { name: 'Daily totals and history', tag: 'VRM API or CSV', when: 'Energy per day (solar, use, grid, battery). From the VRM API, or from a VRM CSV export you upload; CSV is enough for reports, while live data, alerts and equipment checks need the API link.' },
            { name: 'Local weather', tag: 'Open-Meteo · hourly', when: "Sunlight (W/m²), cloud, temperature, rain chance and thunderstorm codes for the site's location: the last two weeks and the next three days." },
            { name: 'Long-term sunlight', tag: 'PVGIS', when: "The average sunlight the location gets in each month over many years, used to judge what a site's panels should deliver." },
            { name: 'Electricity rates', tag: 'ARESEP · or your rate', when: 'For savings: Costa Rica residential tariffs from ARESEP, or a flat rate you enter for sites elsewhere. Without a rate, savings are not shown.' },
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
            { name: 'System score', tag: '0–100 · daily', when: 'One number for how healthy the system was: alarms, battery charge and cycling, temperature, voltage and equipment faults, with every point it lost spelled out.' },
            { name: 'Grid score', tag: '0–100 · daily', when: 'Outage time, and how much of the home ran on the grid instead of solar or battery.' },
            { name: 'Energy and independence', tag: 'Today · 7 · 30 days', when: 'Solar produced, energy used, grid bought and sold, battery in and out, and the share of use covered by your own solar and battery.' },
            { name: 'Live energy flow', tag: 'Every 15 min', when: 'Solar, home, battery and grid on one diagram, for a site or added up across a property or the fleet.' },
            { name: 'Battery time', tag: 'Every 15 min', when: 'At the current load, how many hours the battery lasts, or how long until it is full. A snapshot that moves with the sun and the load.' },
            { name: 'Savings', tag: 'Reports', when: 'Grid energy you did not have to buy, times your electricity rate. Energy sold to the grid is not counted, since how it is paid varies by utility.' },
          ],
        },
        {
          title: 'Trend checks (shown in the app, under "Worth a look")',
          items: [
            { name: 'Unexpected silence', tag: 'Every 15 min', when: 'Solar reads a real zero, twice in a row, at an hour this site normally produces.' },
            { name: 'Quiet drift', tag: 'Daily', when: 'The last two weeks of solar are below 75% of the site\'s own three-month baseline, after allowing for the season.' },
            { name: 'Underperformance', tag: 'Daily', when: 'Over two weeks, solar is under 70% of what the installed size should deliver for the sunlight the location got.' },
            { name: 'Incomplete charging', tag: 'Daily', when: 'The battery did not reach full charge on 5 or more of the last 7 days.' },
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
            { name: 'Solar tomorrow', tag: 'Weather + history', when: "From the last two weeks we measure how much this site makes per unit of sunlight (which folds in panel size, tilt, shade and dirt) and apply it to tomorrow's forecast sunlight, with a likely range." },
            { name: 'Tonight', tag: 'Weather + history', when: 'Where the battery should be at sunrise after a usual night, based on the site\'s own night-time use.' },
            { name: 'Backup if the grid fails', tag: 'Grid-tied sites', when: 'While the grid is up, a grid-tied battery only gives down to its reserve, so this is a what-if: how long the battery would carry the home if the grid failed now. Off-grid homes, or a grid that is out right now, get a real warning instead.' },
            { name: 'Storms', tag: 'Open-Meteo', when: 'A thunderstorm in the forecast, when it should arrive, and whether the battery will be well charged by then.' },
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
            { name: 'Daily summary', tag: 'Site and fleet', when: "A short read of the last full day: what was produced and used, and what needs attention. If the AI writes any number that isn't in the facts, the plain-facts version is shown instead." },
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
            { name: 'Site offline', when: 'A site stops sending data for 45 minutes or more.', level: 'alert' },
            { name: 'Grid outage', when: 'Utility power drops out at a grid-connected site (the system is then on its battery). Clears when the grid is back.', level: 'alert' },
            { name: 'Low battery', when: 'Battery charge falls to 20% or less; urgent at 10%. Clears once it is back above 25%.', level: 'alert' },
            { name: 'System alarm', when: "The Victron system's own alarms: overload, DC ripple, a temperature fault or cell imbalance. A short overload blip is ignored.", level: 'alert' },
            { name: 'Equipment problem', when: 'One of the equipment checks below finds a fault. Urgent for a burnt or open solar connection, a failed battery, offline battery modules, an inverter error or a missing inverter unit.', level: 'alert' },
            { name: 'VRM connection', when: 'The link to your Victron VRM account stops working, so data is no longer arriving.', level: 'alert' },
            { name: 'Generator running', when: 'Off-grid sites only: the AC input is live, so a generator is feeding the system. Off until you switch it on.', level: 'alert' },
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
          title: 'Solar chargers',
          items: [
            {
              name: 'Panel voltage lost in daylight',
              when: 'A charger stops seeing its panels (under 10 V, or under half its usual daytime voltage) while the sun is up — what a burnt or melted PV connector looks like, even with the DC breaker still on. Daylight is confirmed by local weather or by another charger at the site still producing, so 0 V at night never counts. Caught within 15–30 minutes.',
              level: 'urgent',
              smart: true,
            },
            { name: 'Charger error', when: 'The charger reports an error code or a Fault state.', level: 'alert' },
            { name: 'No output', when: 'Almost nothing produced all day while the other chargers at the site produced normally.', level: 'alert' },
            { name: 'Low output', when: "Far below its own normal while its siblings are normal. One day shows in the app; two days in a row raises an alert. A cloudy day that lowers every charger isn't flagged.", level: 'alert' },
            { name: 'Not reporting', when: 'No reading from the charger for 45 minutes or more.', level: 'alert' },
          ],
        },
        {
          title: 'Batteries',
          items: [
            { name: 'Modules offline', when: 'Fewer battery modules online than the site normally has.', level: 'urgent' },
            { name: 'Battery failure', when: "The battery's own internal failure alarm.", level: 'urgent' },
            { name: 'Charging blocked', when: 'Modules are refusing charge or discharge while the battery is not full.', level: 'app' },
          ],
        },
        {
          title: 'Inverter / chargers',
          items: [
            { name: 'Inverter error', when: 'A VE.Bus error on a MultiPlus or Quattro.', level: 'urgent' },
            { name: 'Unit missing', when: 'Fewer inverter units than the site normally has (for example one of a split-phase pair).', level: 'urgent' },
            { name: 'Inverter warning', when: "A unit's warning flags are set.", level: 'app' },
            { name: 'No outage reserve', when: 'A grid-connected battery site that does not keep at least 30% back for a power cut.', level: 'app' },
          ],
        },
        {
          title: 'Solar inverters (Fronius and similar)',
          items: [
            {
              name: 'Error in full sun',
              when: 'The inverter says Error while local weather shows strong sun, for about 45 minutes. "Error" at dawn, dusk or under a dark storm is normal and ignored.',
              level: 'alert',
              smart: true,
            },
          ],
        },
        {
          title: 'Any device',
          items: [{ name: 'Gone missing', when: 'A device disappears from the system for two checks in a row.', level: 'alert' }],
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
  ],
};

const ES: ChecksManualText = {
  title: 'Por dentro',
  lede: 'Todo lo que incluye la suscripción, en palabras simples: qué se lee de Victron VRM y otras fuentes, qué se calcula, pronostica y escribe con IA, y cada alerta y chequeo, con cómo te enterás.',
  halves: { data: 'Datos y análisis', checks: 'Alertas y chequeos' },
  levels: { urgent: 'Alerta urgente', alert: 'Alerta', notice: 'Aviso', app: 'Se ve en la app' },
  levelsNote:
    'Las alertas llegan por notificación al teléfono, correo o ambos (vos elegís, por tipo) y otra vez cuando todo vuelve a la normalidad. Una alerta urgente se envía de inmediato y otra vez si el problema empeora. «Se ve en la app» significa que aparece en la tabla de Equipos del sitio, sin notificación.',
  smartTag: 'Chequeo inteligente',
  groups: [
    {
      id: 'sources',
      title: 'De dónde vienen los datos',
      intro: 'No se instala nada en el sitio: VRM Monitor lee lo que tu sistema Victron ya envía a VRM, más datos públicos de clima y sol para la ubicación del sitio.',
      parts: [
        {
          items: [
            { name: 'Lecturas en vivo', tag: 'API de VRM · cada 15 min', when: 'Potencia solar (cada cargador y cualquier inversor tipo Fronius), consumo de la casa, potencia y carga de la batería (SOC), importación y exportación de red, voltaje de red, voltaje y temperatura de batería, estado del inversor y horas del generador.' },
            { name: 'Diagnósticos de equipos', tag: 'API de VRM · cada 15 min', when: 'Un registro por batería, inversor y cargador solar: estado, códigos de error, voltaje y potencia de paneles, producción del día, módulos de batería en línea, banderas de advertencia. Es lo que leen los chequeos de equipos.' },
            { name: 'Registro de alarmas de Victron', tag: 'API de VRM', when: 'Cada alarma con su inicio y fin, incluso las cortas que un chequeo cada 15 minutos no vería, como una sobrecarga que apagó el inversor 30 segundos.' },
            { name: 'Totales diarios e historial', tag: 'API de VRM o CSV', when: 'Energía por día (solar, consumo, red, batería). Desde la API de VRM o desde una exportación CSV de VRM que subís; el CSV alcanza para los reportes, mientras que los datos en vivo, las alertas y los chequeos de equipos requieren la conexión por API.' },
            { name: 'Clima local', tag: 'Open-Meteo · cada hora', when: 'Radiación solar (W/m²), nubosidad, temperatura, probabilidad de lluvia y códigos de tormenta eléctrica para la ubicación del sitio: las últimas dos semanas y los próximos tres días.' },
            { name: 'Sol de largo plazo', tag: 'PVGIS', when: 'El sol promedio que recibe la ubicación en cada mes a lo largo de muchos años, para juzgar cuánto deberían rendir los paneles de un sitio.' },
            { name: 'Tarifas eléctricas', tag: 'ARESEP · o tu tarifa', when: 'Para el ahorro: las tarifas residenciales de Costa Rica de ARESEP, o una tarifa fija que ingresás para sitios en otros países. Sin tarifa, el ahorro no se muestra.' },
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
            { name: 'Puntaje de sistema', tag: '0–100 · diario', when: 'Un número que dice qué tan sano estuvo el sistema: alarmas, carga y ciclado de la batería, temperatura, voltaje y fallas de equipos, con cada punto descontado explicado.' },
            { name: 'Puntaje de red', tag: '0–100 · diario', when: 'Tiempo sin red, y cuánto de la casa funcionó con la red en vez de solar o batería.' },
            { name: 'Energía e independencia', tag: 'Hoy · 7 · 30 días', when: 'Solar producida, energía consumida, red comprada y vendida, entrada y salida de batería, y la parte del consumo cubierta por tu propia solar y batería.' },
            { name: 'Flujo de energía en vivo', tag: 'Cada 15 min', when: 'Solar, casa, batería y red en un diagrama, para un sitio o sumado en una propiedad o toda la flota.' },
            { name: 'Tiempo de batería', tag: 'Cada 15 min', when: 'Con el consumo actual, cuántas horas dura la batería, o cuánto falta para que se llene. Una foto del momento que cambia con el sol y el consumo.' },
            { name: 'Ahorro', tag: 'Reportes', when: 'La energía de red que no tuviste que comprar, por tu tarifa eléctrica. La energía vendida a la red no se cuenta, porque cómo se paga cambia según la distribuidora.' },
          ],
        },
        {
          title: 'Chequeos de tendencia (en la app, en «Vale la pena revisar»)',
          items: [
            { name: 'Silencio inesperado', tag: 'Cada 15 min', when: 'La solar marca un cero real, dos veces seguidas, a una hora en que este sitio normalmente produce.' },
            { name: 'Caída gradual', tag: 'Diario', when: 'Las últimas dos semanas de solar están por debajo del 75% de la referencia de tres meses del propio sitio, considerando la época del año.' },
            { name: 'Bajo rendimiento', tag: 'Diario', when: 'En dos semanas, la solar está por debajo del 70% de lo que el tamaño instalado debería dar con el sol que recibió la ubicación.' },
            { name: 'Carga incompleta', tag: 'Diario', when: 'La batería no llegó a carga completa en 5 o más de los últimos 7 días.' },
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
            { name: 'Solar de mañana', tag: 'Clima + historial', when: 'Con las últimas dos semanas medimos cuánto produce este sitio por unidad de sol (lo que ya incluye tamaño, inclinación, sombra y suciedad de los paneles) y lo aplicamos al sol pronosticado para mañana, con un rango probable.' },
            { name: 'Esta noche', tag: 'Clima + historial', when: 'Dónde debería estar la batería al amanecer después de una noche normal, según el consumo nocturno del propio sitio.' },
            { name: 'Respaldo si cae la red', tag: 'Sitios con red', when: 'Mientras hay red, una batería conectada a la red solo baja hasta su reserva, así que esto es un supuesto: cuánto aguantaría la casa si la red fallara ahora. Las casas aisladas, o una red que está caída ahora, reciben una advertencia real.' },
            { name: 'Tormentas', tag: 'Open-Meteo', when: 'Una tormenta eléctrica en el pronóstico, cuándo debería llegar y si la batería estará bien cargada para entonces.' },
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
            { name: 'Resumen diario', tag: 'Sitio y flota', when: 'Una lectura corta del último día completo: qué se produjo y consumió, y qué necesita atención. Si la IA escribe algún número que no está en los datos, se muestra la versión con los datos simples.' },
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
            { name: 'Sitio sin conexión', when: 'Un sitio deja de enviar datos por 45 minutos o más.', level: 'alert' },
            { name: 'Corte de red', when: 'Se va la energía de la red en un sitio conectado a la red (el sistema queda con su batería). Se resuelve cuando vuelve la red.', level: 'alert' },
            { name: 'Batería baja', when: 'La carga baja a 20% o menos; urgente al 10%. Se resuelve cuando vuelve a superar el 25%.', level: 'alert' },
            { name: 'Alarma del sistema', when: 'Las alarmas propias del sistema Victron: sobrecarga, rizado DC, falla de temperatura o desbalance de celdas. Una sobrecarga breve se ignora.', level: 'alert' },
            { name: 'Problema de equipo', when: 'Uno de los chequeos de equipos de abajo encuentra una falla. Urgente ante una conexión solar quemada o abierta, una batería en falla, módulos de batería fuera de línea, un error de inversor o una unidad de inversor ausente.', level: 'alert' },
            { name: 'Conexión con VRM', when: 'El enlace con tu cuenta de Victron VRM deja de funcionar, así que ya no llegan datos.', level: 'alert' },
            { name: 'Generador en marcha', when: 'Solo sitios aislados de la red: la entrada de CA está activa, así que un generador alimenta el sistema. Desactivada hasta que la actives.', level: 'alert' },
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
          title: 'Cargadores solares',
          items: [
            {
              name: 'Sin voltaje de paneles con luz de día',
              when: 'Un cargador deja de ver sus paneles (menos de 10 V, o menos de la mitad de su voltaje diurno habitual) con el sol arriba: así se ve un conector FV quemado o derretido, aunque el breaker DC siga arriba. La luz de día se confirma con el clima local o con otro cargador del sitio que sigue produciendo, así que 0 V de noche nunca cuenta. Se detecta en 15 a 30 minutos.',
              level: 'urgent',
              smart: true,
            },
            { name: 'Error del cargador', when: 'El cargador reporta un código de error o estado de falla.', level: 'alert' },
            { name: 'Sin producción', when: 'Casi nada producido en todo el día mientras los demás cargadores del sitio produjeron normal.', level: 'alert' },
            { name: 'Producción baja', when: 'Muy por debajo de lo normal para él mientras sus pares están normales. Un día se ve en la app; dos días seguidos genera una alerta. Un día nublado que baja a todos los cargadores no se marca.', level: 'alert' },
            { name: 'No reporta', when: 'Sin lecturas del cargador por 45 minutos o más.', level: 'alert' },
          ],
        },
        {
          title: 'Baterías',
          items: [
            { name: 'Módulos fuera de línea', when: 'Menos módulos de batería en línea de los que el sitio tiene normalmente.', level: 'urgent' },
            { name: 'Falla de batería', when: 'La alarma interna de falla de la propia batería.', level: 'urgent' },
            { name: 'Carga bloqueada', when: 'Los módulos rechazan carga o descarga sin que la batería esté llena.', level: 'app' },
          ],
        },
        {
          title: 'Inversores / cargadores',
          items: [
            { name: 'Error de inversor', when: 'Un error VE.Bus en un MultiPlus o Quattro.', level: 'urgent' },
            { name: 'Unidad ausente', when: 'Menos unidades de inversor de las que el sitio tiene normalmente (por ejemplo una de un par en fase partida).', level: 'urgent' },
            { name: 'Advertencia de inversor', when: 'Una unidad tiene banderas de advertencia activas.', level: 'app' },
            { name: 'Sin reserva para cortes', when: 'Un sitio con batería conectado a la red que no guarda al menos un 30% para un corte de luz.', level: 'app' },
          ],
        },
        {
          title: 'Inversores solares (Fronius y similares)',
          items: [
            {
              name: 'Error a pleno sol',
              when: 'El inversor dice Error mientras el clima local muestra sol fuerte, por unos 45 minutos. «Error» al amanecer, al atardecer o bajo una tormenta oscura es normal y se ignora.',
              level: 'alert',
              smart: true,
            },
          ],
        },
        {
          title: 'Cualquier equipo',
          items: [{ name: 'Desaparecido', when: 'Un equipo desaparece del sistema por dos chequeos seguidos.', level: 'alert' }],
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
  ],
};

export function checksManual(lang: Lang): ChecksManualText {
  return lang === 'es' ? ES : EN;
}
