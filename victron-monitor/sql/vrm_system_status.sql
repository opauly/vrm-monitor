-- System status page (/admin/status): the one number the web app cannot read on its own.
-- Run once in the Supabase SQL editor, after vrm_watchdog.sql. Safe to run again.

-- How much of the database plan is used. db_limit_mb is the plan's size: 500 on Free, change it when the plan changes
-- (Pro includes 8 GB: update vrm.watchdog_settings set db_limit_mb = 8192;).
alter table vrm.watchdog_settings add column if not exists db_limit_mb integer not null default 500;

create or replace function vrm.system_db_size()
returns bigint
language sql
stable
security definer
set search_path = ''
as $$ select pg_catalog.pg_database_size(pg_catalog.current_database()) $$;

revoke execute on function vrm.system_db_size() from public, anon, authenticated;
grant execute on function vrm.system_db_size() to service_role;
