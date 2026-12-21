-- ────────────────────────────────────────────────────────────
-- vrm watchdog — tells the admin, first, when data stops arriving
-- ────────────────────────────────────────────────────────────
-- Runs INSIDE Supabase (pg_cron every 5 minutes, pg_net for HTTP), on purpose: the Dec 2026 outage was Render failing to
-- wake the free instance, and anything running on Render would have gone down with it. Supabase is independent of Render,
-- Vercel and cron-job.org, so it can watch all of them and send the email itself (Resend's API, called from here).
--
-- Checks (each a row in vrm.watchdog_checks, which the admin "System status" tab will read):
--   data      the live sweep's newest write to vrm.site_snapshots. Fails after 35 min without one: this is the one that
--             matters, it catches Render down, the scheduler off, the sweep crashing and Victron refusing every site alike.
--   render    GET {api_url}/health. Fails after two misses in a row (10 min); a slow answer (>10 s, a free instance waking)
--             is a warning, not an alert.
--   cronjob   cron-job.org's API (every 20 min, its free API allows ~100 calls a day): fails when a job is switched off
--             (cron-job.org does that by itself after repeated failures), warns when a job's last run failed.
--   resend    Resend's API (hourly): fails when the key is refused or the sending domain is not verified. A send-only key
--             cannot list domains; that is reported as fine.
--
-- An alert email goes out when a check turns to fail, once, and a "back to normal" email when it recovers; vrm.watchdog_incidents
-- keeps the history. Warnings never email.
--
-- HTTP checks are asynchronous (pg_net): each run reads the answer to the previous run's request, then sends a new one, so their
-- status lags by one run (5 min).
--
-- Setup, once, in the Supabase SQL editor after running this file:
--   select vault.create_secret('<Resend API key, same as RESEND_API_KEY on Render>', 'watchdog_resend_api_key');
--   select vault.create_secret('<cron-job.org API key>', 'watchdog_cronjob_api_key');
--   update vrm.watchdog_settings set alert_emails = array['you@example.com'], from_email = '<PORTAL_FROM_EMAIL on Render>';
--   select vrm.watchdog_test_email();   -- should arrive within a minute
-- Without the cron-job.org key that check simply stays "unknown".

CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;

CREATE TABLE IF NOT EXISTS vrm.watchdog_settings (
  id            boolean     PRIMARY KEY DEFAULT true CHECK (id),
  enabled       boolean     NOT NULL DEFAULT true,
  alert_emails  text[]      NOT NULL DEFAULT '{}',
  from_email    text,
  api_url       text        NOT NULL DEFAULT 'https://dimensionador-fv.onrender.com',
  stale_after   interval    NOT NULL DEFAULT '35 minutes'
);
INSERT INTO vrm.watchdog_settings (id) VALUES (true) ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS vrm.watchdog_checks (
  check_key     text        PRIMARY KEY,
  label         text        NOT NULL,
  status        text        NOT NULL DEFAULT 'unknown' CHECK (status IN ('ok', 'warn', 'fail', 'unknown')),
  detail        text,
  fail_streak   int         NOT NULL DEFAULT 0,
  alerted       boolean     NOT NULL DEFAULT false,   -- a "down" email went out and its "back to normal" has not yet
  status_since  timestamptz NOT NULL DEFAULT now(),
  checked_at    timestamptz
);

CREATE TABLE IF NOT EXISTS vrm.watchdog_incidents (
  id           bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  check_key    text        NOT NULL,
  opened_at    timestamptz NOT NULL DEFAULT now(),
  resolved_at  timestamptz,
  detail       text
);
CREATE INDEX IF NOT EXISTS watchdog_incidents_open ON vrm.watchdog_incidents (check_key) WHERE resolved_at IS NULL;

-- The pg_net request each HTTP check is waiting on.
CREATE TABLE IF NOT EXISTS vrm.watchdog_requests (
  check_key   text        PRIMARY KEY,
  request_id  bigint      NOT NULL,
  sent_at     timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE vrm.watchdog_settings  ENABLE ROW LEVEL SECURITY;
ALTER TABLE vrm.watchdog_checks    ENABLE ROW LEVEL SECURITY;
ALTER TABLE vrm.watchdog_incidents ENABLE ROW LEVEL SECURITY;
ALTER TABLE vrm.watchdog_requests  ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION vrm.watchdog_secret(p_name text) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = p_name LIMIT 1
$$;

CREATE OR REPLACE FUNCTION vrm.watchdog_fmt(p_ts timestamptz) RETURNS text
LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT to_char(p_ts AT TIME ZONE 'America/Costa_Rica', 'DD/MM HH24:MI')
$$;

-- Sends one email to every alert address through Resend. Fire and forget: a failed send shows up in the resend check.
CREATE OR REPLACE FUNCTION vrm.watchdog_send(p_subject text, p_html text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  s   vrm.watchdog_settings;
  key text := vrm.watchdog_secret('watchdog_resend_api_key');
BEGIN
  SELECT * INTO s FROM vrm.watchdog_settings WHERE id;
  IF key IS NULL OR s.from_email IS NULL OR cardinality(s.alert_emails) = 0 THEN
    RAISE WARNING 'vrm watchdog: email not configured (Resend key, from_email or alert_emails missing)';
    RETURN;
  END IF;
  PERFORM net.http_post(
    url := 'https://api.resend.com/emails',
    headers := jsonb_build_object('Authorization', 'Bearer ' || key, 'Content-Type', 'application/json'),
    body := jsonb_build_object('from', s.from_email, 'to', to_jsonb(s.alert_emails), 'subject', p_subject,
      'html', '<div style="font-family:system-ui,sans-serif;font-size:15px;line-height:1.5">' || p_html
        || '<p style="color:#6f93a6;font-size:13px">VRM Monitor · vigilante del sistema</p></div>'),
    timeout_milliseconds := 15000
  );
END $$;

-- Stores one check's result; emails on the change to fail (after p_confirm fails in a row) and on the recovery.
CREATE OR REPLACE FUNCTION vrm.watchdog_record(p_key text, p_label text, p_status text, p_detail text, p_confirm int DEFAULT 1)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  c vrm.watchdog_checks;
BEGIN
  INSERT INTO vrm.watchdog_checks (check_key, label) VALUES (p_key, p_label) ON CONFLICT (check_key) DO NOTHING;
  SELECT * INTO c FROM vrm.watchdog_checks WHERE check_key = p_key FOR UPDATE;

  UPDATE vrm.watchdog_checks SET
    label        = p_label,
    status       = p_status,
    detail       = p_detail,
    fail_streak  = CASE WHEN p_status = 'fail' THEN c.fail_streak + 1 ELSE 0 END,
    status_since = CASE WHEN p_status = c.status THEN c.status_since ELSE now() END,
    checked_at   = now()
  WHERE check_key = p_key;

  IF p_status = 'fail' AND NOT c.alerted AND c.fail_streak + 1 >= p_confirm THEN
    INSERT INTO vrm.watchdog_incidents (check_key, detail) VALUES (p_key, p_detail);
    UPDATE vrm.watchdog_checks SET alerted = true WHERE check_key = p_key;
    PERFORM vrm.watchdog_send('🔴 VRM Monitor: ' || p_label || ' con problemas',
      '<p><b>' || p_label || '</b> está fallando.</p><p>' || coalesce(p_detail, '') || '</p>'
      || '<p>Detectado: ' || vrm.watchdog_fmt(now()) || ' (hora de Costa Rica). Te aviso de nuevo cuando se normalice.</p>');
  ELSIF p_status IN ('ok', 'warn') AND c.alerted THEN
    UPDATE vrm.watchdog_incidents SET resolved_at = now() WHERE check_key = p_key AND resolved_at IS NULL;
    UPDATE vrm.watchdog_checks SET alerted = false WHERE check_key = p_key;
    PERFORM vrm.watchdog_send('🟢 VRM Monitor: ' || p_label || ' normal otra vez',
      '<p><b>' || p_label || '</b> volvió a la normalidad.</p><p>' || coalesce(p_detail, '') || '</p>'
      || '<p>' || vrm.watchdog_fmt(now()) || ' (hora de Costa Rica).</p>');
  END IF;
END $$;

-- Reads the answer to an HTTP check's pending request. got = false while pg_net has not answered yet.
CREATE OR REPLACE FUNCTION vrm.watchdog_response(p_key text, OUT got boolean, OUT sent_at timestamptz,
  OUT status_code int, OUT content text, OUT timed_out boolean, OUT error_msg text, OUT seconds numeric)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  req vrm.watchdog_requests;
BEGIN
  got := false;
  SELECT * INTO req FROM vrm.watchdog_requests WHERE check_key = p_key;
  IF NOT FOUND THEN RETURN; END IF;
  sent_at := req.sent_at;
  SELECT true, r.status_code, r.content, r.timed_out, r.error_msg, round(extract(epoch FROM r.created - req.sent_at)::numeric, 1)
    INTO got, status_code, content, timed_out, error_msg, seconds
    FROM net._http_response r WHERE r.id = req.request_id;
  got := coalesce(got, false);
END $$;

CREATE OR REPLACE FUNCTION vrm.watchdog_run() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  s          vrm.watchdog_settings;
  last_write timestamptz;
  fresh      int;
  recent     int;
  r          record;
  key        text;
  jobs       jsonb;
  off_jobs   text;
  bad_jobs   text;
  domains    text;
BEGIN
  SELECT * INTO s FROM vrm.watchdog_settings WHERE id;
  IF NOT coalesce(s.enabled, false) THEN RETURN; END IF;

  -- ── data: is the live sweep still writing? ──
  SELECT max(updated_at) INTO last_write FROM vrm.site_snapshots;
  SELECT count(*) FILTER (WHERE updated_at > last_write - interval '10 minutes'),
         count(*) FILTER (WHERE updated_at > now() - interval '24 hours')
    INTO fresh, recent FROM vrm.site_snapshots;
  IF last_write IS NULL OR now() - last_write > s.stale_after THEN
    PERFORM vrm.watchdog_record('data', 'Datos de VRM', 'fail',
      'No entran datos nuevos desde ' || coalesce(vrm.watchdog_fmt(last_write), 'nunca')
      || ' (hace ' || coalesce(floor(extract(epoch FROM now() - last_write) / 60)::text, '?') || ' min). '
      || 'Revisá Render y que el trabajo de cron-job.org esté activo.');
  ELSIF recent > 0 AND fresh < recent * 0.5 THEN
    PERFORM vrm.watchdog_record('data', 'Datos de VRM', 'warn',
      'El último barrido (' || vrm.watchdog_fmt(last_write) || ') actualizó solo ' || fresh || ' de ' || recent || ' sitios activos hoy.');
  ELSE
    PERFORM vrm.watchdog_record('data', 'Datos de VRM', 'ok',
      'Último barrido ' || vrm.watchdog_fmt(last_write) || ': ' || fresh || ' sitios actualizados.');
  END IF;

  -- ── render: /health ──
  SELECT * INTO r FROM vrm.watchdog_response('render');
  IF r.sent_at IS NOT NULL THEN
    IF NOT r.got THEN
      IF now() - r.sent_at > interval '2 minutes' THEN
        PERFORM vrm.watchdog_record('render', 'Render (API)', 'fail', 'Sin respuesta de ' || s.api_url || '/health.', 2);
      END IF;
    ELSIF r.status_code = 200 AND r.seconds > 10 THEN
      PERFORM vrm.watchdog_record('render', 'Render (API)', 'warn', 'Responde, pero tardó ' || r.seconds || ' s (estaba dormido).');
    ELSIF r.status_code = 200 THEN
      PERFORM vrm.watchdog_record('render', 'Render (API)', 'ok', 'Responde en ' || r.seconds || ' s.');
    ELSE
      PERFORM vrm.watchdog_record('render', 'Render (API)', 'fail',
        CASE WHEN r.timed_out THEN 'No respondió en 30 s.'
             WHEN r.status_code IS NULL THEN 'Error de conexión: ' || coalesce(r.error_msg, '?')
             ELSE 'Respondió HTTP ' || r.status_code || '.' END, 2);
    END IF;
  END IF;
  INSERT INTO vrm.watchdog_requests (check_key, request_id, sent_at)
    VALUES ('render', net.http_get(url := s.api_url || '/health', timeout_milliseconds := 30000), now())
    ON CONFLICT (check_key) DO UPDATE SET request_id = excluded.request_id, sent_at = excluded.sent_at;

  -- ── cronjob: every job switched on, last runs fine ──
  key := vrm.watchdog_secret('watchdog_cronjob_api_key');
  IF key IS NOT NULL THEN
    SELECT * INTO r FROM vrm.watchdog_response('cronjob');
    BEGIN
    IF r.got THEN
      IF r.status_code = 200 THEN
        jobs := (r.content::jsonb) -> 'jobs';
        SELECT string_agg(j ->> 'title', ', ') FILTER (WHERE NOT (j ->> 'enabled')::boolean),
               string_agg(j ->> 'title', ', ') FILTER (WHERE (j ->> 'enabled')::boolean AND (j ->> 'lastStatus')::int > 1)
          INTO off_jobs, bad_jobs FROM jsonb_array_elements(coalesce(jobs, '[]')) j;
        IF jsonb_array_length(coalesce(jobs, '[]')) = 0 THEN
          PERFORM vrm.watchdog_record('cronjob', 'cron-job.org', 'fail', 'No hay ningún trabajo programado.');
        ELSIF off_jobs IS NOT NULL THEN
          PERFORM vrm.watchdog_record('cronjob', 'cron-job.org', 'fail', 'Trabajo apagado: ' || off_jobs || '. Reactivalo en cron-job.org.');
        ELSIF bad_jobs IS NOT NULL THEN
          PERFORM vrm.watchdog_record('cronjob', 'cron-job.org', 'warn', 'La última ejecución falló: ' || bad_jobs || '.');
        ELSE
          PERFORM vrm.watchdog_record('cronjob', 'cron-job.org', 'ok', jsonb_array_length(jobs) || ' trabajos activos, última ejecución bien.');
        END IF;
      ELSIF r.status_code IN (401, 403) THEN
        PERFORM vrm.watchdog_record('cronjob', 'cron-job.org', 'warn', 'cron-job.org rechazó la clave de API.');
      ELSIF r.status_code = 429 THEN
        NULL;  -- over its daily API limit: keep the last result
      ELSE
        PERFORM vrm.watchdog_record('cronjob', 'cron-job.org', 'warn',
          'No se pudo consultar cron-job.org (' || coalesce(r.status_code::text, r.error_msg, '?') || ').');
      END IF;
    END IF;
    EXCEPTION WHEN others THEN
      PERFORM vrm.watchdog_record('cronjob', 'cron-job.org', 'warn', 'Respuesta de cron-job.org ilegible: ' || SQLERRM);
    END;
    IF r.sent_at IS NULL OR now() - r.sent_at > interval '19 minutes' THEN
      INSERT INTO vrm.watchdog_requests (check_key, request_id, sent_at)
        VALUES ('cronjob', net.http_get(url := 'https://api.cron-job.org/jobs',
          headers := jsonb_build_object('Authorization', 'Bearer ' || key), timeout_milliseconds := 15000), now())
        ON CONFLICT (check_key) DO UPDATE SET request_id = excluded.request_id, sent_at = excluded.sent_at;
    END IF;
  END IF;

  -- ── resend: key accepted, sending domain verified ──
  key := vrm.watchdog_secret('watchdog_resend_api_key');
  IF key IS NOT NULL THEN
    SELECT * INTO r FROM vrm.watchdog_response('resend');
    BEGIN
    IF r.got THEN
      IF r.status_code = 200 THEN
        SELECT string_agg(d ->> 'name', ', ') FILTER (WHERE d ->> 'status' <> 'verified')
          INTO domains FROM jsonb_array_elements(coalesce((r.content::jsonb) -> 'data', '[]')) d;
        IF domains IS NOT NULL THEN
          PERFORM vrm.watchdog_record('resend', 'Resend (correo)', 'fail', 'Dominio sin verificar: ' || domains || '. Los correos pueden no salir.');
        ELSE
          PERFORM vrm.watchdog_record('resend', 'Resend (correo)', 'ok', 'Cuenta y dominio verificados.');
        END IF;
      ELSIF r.content ILIKE '%restricted%' THEN
        PERFORM vrm.watchdog_record('resend', 'Resend (correo)', 'ok', 'La clave funciona (solo envío).');
      ELSIF r.status_code IN (401, 403) THEN
        PERFORM vrm.watchdog_record('resend', 'Resend (correo)', 'fail', 'Resend rechazó la clave: los correos no están saliendo.');
      ELSE
        PERFORM vrm.watchdog_record('resend', 'Resend (correo)', 'warn',
          'No se pudo consultar Resend (' || coalesce(r.status_code::text, r.error_msg, '?') || ').');
      END IF;
    END IF;
    EXCEPTION WHEN others THEN
      PERFORM vrm.watchdog_record('resend', 'Resend (correo)', 'warn', 'Respuesta de Resend ilegible: ' || SQLERRM);
    END;
    IF r.sent_at IS NULL OR now() - r.sent_at > interval '59 minutes' THEN
      INSERT INTO vrm.watchdog_requests (check_key, request_id, sent_at)
        VALUES ('resend', net.http_get(url := 'https://api.resend.com/domains',
          headers := jsonb_build_object('Authorization', 'Bearer ' || key), timeout_milliseconds := 15000), now())
        ON CONFLICT (check_key) DO UPDATE SET request_id = excluded.request_id, sent_at = excluded.sent_at;
    END IF;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION vrm.watchdog_test_email() RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM vrm.watchdog_send('✅ VRM Monitor: prueba del vigilante',
    '<p>Si te llegó este correo, el vigilante puede avisarte. Revisa el sistema cada 5 minutos.</p>');
  RETURN 'Sent (check your inbox; if nothing arrives, see: select * from net._http_response order by id desc limit 1)';
END $$;

REVOKE ALL ON FUNCTION vrm.watchdog_secret(text), vrm.watchdog_send(text, text),
  vrm.watchdog_record(text, text, text, text, int), vrm.watchdog_response(text), vrm.watchdog_run(),
  vrm.watchdog_test_email() FROM PUBLIC, anon, authenticated;

SELECT cron.schedule('vrm-watchdog', '*/5 * * * *', 'select vrm.watchdog_run()');
