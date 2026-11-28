create schema flowork_internal;
revoke all on schema flowork_internal from public, anon, authenticated;
grant usage on schema flowork_internal to authenticated;

create table flowork_internal.admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);
create table flowork_internal.usage_choices (
  user_id uuid primary key references auth.users(id) on delete cascade,
  analytics_at timestamptz,
  marketing_at timestamptz
);
create table flowork_internal.workspace_sessions (
  session_id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  signed_in_at timestamptz not null
);
create table flowork_internal.daily_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  area text not null,
  primary key (user_id, day, area)
);
create index workspace_sessions_date on flowork_internal.workspace_sessions(signed_in_at);
create index workspace_sessions_user on flowork_internal.workspace_sessions(user_id);
create index daily_usage_date on flowork_internal.daily_usage(day);
alter table flowork_internal.admins enable row level security;
alter table flowork_internal.usage_choices enable row level security;
alter table flowork_internal.workspace_sessions enable row level security;
alter table flowork_internal.daily_usage enable row level security;
revoke all on all tables in schema flowork_internal from public, anon, authenticated;

create function flowork_internal.session_for_user() returns uuid
language sql stable set search_path = '' as $$
  select s.id from auth.sessions s
  where s.user_id = auth.uid()
    and s.id = case when auth.jwt()->>'session_id' ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
      then (auth.jwt()->>'session_id')::uuid end
    and (s.not_after is null or s.not_after > statement_timestamp())
$$;

create function flowork_internal.usage_preferences(next_analytics boolean, next_marketing boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  who uuid := auth.uid();
  choices flowork_internal.usage_choices;
begin
  if who is null or flowork_internal.session_for_user() is null then
    raise exception using errcode = '42501', message = 'session_required';
  end if;
  if next_analytics is not null and next_marketing is not null then
    insert into flowork_internal.usage_choices as existing (user_id, analytics_at, marketing_at)
    values (who, case when next_analytics then statement_timestamp() end,
      case when next_marketing then statement_timestamp() end)
    on conflict (user_id) do update set
      analytics_at = case when next_analytics then coalesce(existing.analytics_at, excluded.analytics_at) end,
      marketing_at = case when next_marketing then coalesce(existing.marketing_at, excluded.marketing_at) end;
    if not next_analytics then
      delete from flowork_internal.daily_usage where user_id = who and area <> 'workspace';
    end if;
  end if;
  select * into choices from flowork_internal.usage_choices where user_id = who;
  return jsonb_build_object(
    'admin', exists(select from flowork_internal.admins where user_id = who),
    'configured', choices.user_id is not null, 'analytics', choices.analytics_at is not null,
    'marketing', choices.marketing_at is not null);
end;
$$;

create function flowork_internal.record_visit(module_key text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  who uuid := auth.uid();
  session_key uuid := flowork_internal.session_for_user();
  local_day date := (statement_timestamp() at time zone 'America/Sao_Paulo')::date;
  started_at timestamptz;
  allowed_at timestamptz;
begin
  if who is null or session_key is null then
    raise exception using errcode = '42501', message = 'session_required';
  end if;
  select s.created_at into started_at from auth.sessions s where s.id = session_key and s.user_id = who;
  if started_at >= statement_timestamp() - interval '90 days' then
    insert into flowork_internal.workspace_sessions (session_id, user_id, signed_in_at)
    values (session_key, who, started_at) on conflict do nothing;
  end if;
  insert into flowork_internal.daily_usage values (who, local_day, 'workspace') on conflict do nothing;
  if module_key in ('home','crm','clients','projects','idv','social','services','content','tasks',
      'agenda','goals','study','files','maps','finance','settings') then
    select analytics_at into allowed_at from flowork_internal.usage_choices where user_id=who for share;
    if allowed_at is not null then
      insert into flowork_internal.daily_usage values (who, local_day, module_key) on conflict do nothing;
    end if;
  end if;
end;
$$;

create function flowork_internal.admin_dashboard(search_text text, list_filter text, page_number integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  who uuid := auth.uid();
  local_day date := (statement_timestamp() at time zone 'America/Sao_Paulo')::date;
  cutoff timestamptz := (local_day-29)::timestamp at time zone 'America/Sao_Paulo';
  result jsonb;
begin
  if who is null or flowork_internal.session_for_user() is null or
    not exists(select from flowork_internal.admins where user_id=who) then
    raise exception using errcode = '42501', message = 'admin_required';
  end if;
  delete from flowork_internal.daily_usage where day < local_day-89;
  delete from flowork_internal.workspace_sessions where signed_in_at < statement_timestamp() - interval '90 days';
  with last_seen as (
    select user_id, max(day) as activity_day, count(*) filter(where day >= local_day-29) as days_active
    from flowork_internal.daily_usage where area='workspace' group by user_id
  ), logins as (
    select user_id, count(*) as count from flowork_internal.workspace_sessions where signed_in_at >= cutoff group by user_id
  ), accounts as (
    select u.id, coalesce(nullif(btrim(left(u.raw_user_meta_data->>'full_name',100)), ''),
      nullif(btrim(left(u.raw_user_meta_data->>'name',100)), '')) as name,
      u.email, u.created_at, u.last_sign_in_at as last_login, w.updated_at as last_save,
      greatest(s.activity_day, (u.last_sign_in_at at time zone 'America/Sao_Paulo')::date,
        (w.updated_at at time zone 'America/Sao_Paulo')::date) as last_activity,
      coalesce(s.days_active,0) as days_active,
      coalesce(l.count,0) as logins,
      c.analytics_at is not null as analytics,
      c.marketing_at is not null and u.email_confirmed_at is not null as marketing
    from auth.users u
    left join last_seen s on s.user_id=u.id
    left join logins l on l.user_id=u.id
    left join flowork_internal.usage_choices c on c.user_id=u.id
    left join public.flowork_workspaces w on w.owner_id=u.id
    where u.deleted_at is null and not coalesce(u.is_anonymous,false)
  ), filtered as (
    select * from accounts a
    where (position(lower(left(coalesce(search_text,''),100)) in lower(coalesce(a.name,'')||' '||coalesce(a.email,''))) > 0)
      and case list_filter
        when 'active' then coalesce(a.last_activity>=local_day-29,false)
        when 'inactive' then a.last_activity is null or a.last_activity<local_day-29
        when 'marketing' then a.marketing
        when 'saved' then coalesce(a.last_save>=cutoff,false)
        else true end
  ), page as (
    select * from filtered order by last_activity desc nulls last, created_at desc, id
    limit 25 offset greatest(0,least(coalesce(page_number,1),100000)-1)*25
  )
  select jsonb_build_object(
    'day',local_day,
    'registered',(select count(*) from accounts),
    'active',(select count(*) from accounts where last_activity>=local_day-29),
    'saved',(select count(*) from accounts where last_save>=cutoff),
    'logins',(select coalesce(sum(logins),0) from accounts),
    'marketing',(select count(*) from accounts where marketing),
    'total',(select count(*) from filtered),
    'users',coalesce((select jsonb_agg(to_jsonb(p) order by p.last_activity desc nulls last,p.created_at desc,p.id) from page p),'[]'::jsonb)
  ) into result;
  return result;
end;
$$;

create function flowork_internal.admin_areas(account_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  who uuid := auth.uid();
  local_day date := (statement_timestamp() at time zone 'America/Sao_Paulo')::date;
begin
  if who is null or flowork_internal.session_for_user() is null or
    not exists(select from flowork_internal.admins where user_id=who) then
    raise exception using errcode = '42501', message = 'admin_required';
  end if;
  return coalesce((
    select jsonb_agg(to_jsonb(x) order by x.days desc, x.last_used desc, x.area)
    from (
      select d.area, count(*) as days, max(d.day) as last_used
      from flowork_internal.daily_usage d join flowork_internal.usage_choices c on c.user_id=d.user_id
      where d.user_id=account_id and c.analytics_at is not null and d.area<>'workspace' and d.day>=local_day-29
      group by d.area
    ) x
  ), '[]'::jsonb);
end;
$$;

create function public.flowork_usage_preferences(next_analytics boolean default null, next_marketing boolean default null) returns jsonb
language sql set search_path = '' as 'select flowork_internal.usage_preferences(next_analytics,next_marketing)';
create function public.flowork_record_visit(module_key text default null) returns void
language sql set search_path = '' as 'select flowork_internal.record_visit(module_key)';
create function public.flowork_admin_dashboard(search_text text default '', list_filter text default 'all', page_number integer default 1) returns jsonb
language sql set search_path = '' as 'select flowork_internal.admin_dashboard(search_text,list_filter,page_number)';
create function public.flowork_admin_areas(account_id uuid) returns jsonb
language sql set search_path = '' as 'select flowork_internal.admin_areas(account_id)';
revoke all on all functions in schema flowork_internal from public, anon, authenticated;
grant execute on function flowork_internal.usage_preferences(boolean,boolean), flowork_internal.record_visit(text),
  flowork_internal.admin_dashboard(text,text,integer), flowork_internal.admin_areas(uuid) to authenticated;
revoke all on function public.flowork_usage_preferences(boolean,boolean), public.flowork_record_visit(text),
  public.flowork_admin_dashboard(text,text,integer), public.flowork_admin_areas(uuid) from public, anon, authenticated;
grant execute on function public.flowork_usage_preferences(boolean,boolean), public.flowork_record_visit(text),
  public.flowork_admin_dashboard(text,text,integer), public.flowork_admin_areas(uuid) to authenticated;
