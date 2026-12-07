begin;
-- Apply to the website's Supabase database BEFORE deploying dependent routes.
-- No client access: only the service role can call this atomic quota function.
create table if not exists public.website_rate_limits (
  key text primary key check (key ~ '^[a-f0-9]{64}$'),
  count integer not null,
  expires_at timestamptz not null
);
alter table public.website_rate_limits enable row level security;
revoke all on public.website_rate_limits from public, anon, authenticated;
create index if not exists website_rate_limits_expiry on public.website_rate_limits (expires_at);

create or replace function public.take_website_rate_limit(p_key text, p_limit integer, p_window_seconds integer)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_now timestamptz := clock_timestamp();
  v_count integer;
  v_expires timestamptz;
begin
  if p_key is null or p_key !~ '^[a-f0-9]{64}$' or p_limit is null or p_limit < 1 or p_limit > 1000 or p_window_seconds is null or p_window_seconds < 1 or p_window_seconds > 86400 then
    raise exception 'Invalid quota';
  end if;
  insert into public.website_rate_limits as existing (key, count, expires_at)
  values (p_key, 1, v_now + make_interval(secs => p_window_seconds))
  on conflict (key) do update set
    count = case when existing.expires_at <= v_now then 1 else least(existing.count + 1, p_limit + 1) end,
    expires_at = case when existing.expires_at <= v_now then v_now + make_interval(secs => p_window_seconds) else existing.expires_at end
  returning count, expires_at into v_count, v_expires;
  -- Bounded expiry cleanup; no external scheduler or retention of raw IPs.
  delete from public.website_rate_limits where key in (
    select key from public.website_rate_limits where expires_at < v_now - interval '1 day'
    order by expires_at limit 100 for update skip locked
  );
  return jsonb_build_object('allowed', v_count <= p_limit, 'retry_after', greatest(1, ceil(extract(epoch from (v_expires - v_now)))::integer));
end;
$$;
revoke all on function public.take_website_rate_limit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.take_website_rate_limit(text, integer, integer) to service_role;

commit;
