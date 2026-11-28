create table flowork_internal.admin_passwords (
  user_id uuid primary key references flowork_internal.admins(user_id) on delete cascade,
  password_hash text not null,
  failed_attempts integer not null default 0,
  retry_after timestamptz
);
create table flowork_internal.admin_unlocks (
  session_id uuid primary key references auth.sessions(id) on delete cascade,
  user_id uuid not null references flowork_internal.admins(user_id) on delete cascade,
  valid_until timestamptz not null
);
create index admin_unlocks_user on flowork_internal.admin_unlocks(user_id);
alter table flowork_internal.admin_passwords enable row level security;
alter table flowork_internal.admin_unlocks enable row level security;
revoke all on flowork_internal.admin_passwords, flowork_internal.admin_unlocks from public, anon, authenticated;

create function flowork_internal.admin_unlock_until() returns timestamptz
language sql stable set search_path = '' as $$
  select u.valid_until from flowork_internal.admin_unlocks u
  where u.user_id=auth.uid() and u.session_id=flowork_internal.session_for_user()
    and u.valid_until>statement_timestamp()
$$;

create function flowork_internal.admin_access(access_password text, new_password text, lock_access boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  who uuid := auth.uid();
  session_key uuid := flowork_internal.session_for_user();
  credentials flowork_internal.admin_passwords;
  checked_at timestamptz;
  deadline timestamptz;
  failures integer;
begin
  if who is null or session_key is null or
    not exists(select from flowork_internal.admins where user_id=who) then
    raise exception using errcode='42501', message='admin_required';
  end if;

  select * into credentials from flowork_internal.admin_passwords where user_id=who for update;
  if not found then return jsonb_build_object('status','unconfigured'); end if;
  if lock_access then
    delete from flowork_internal.admin_unlocks where user_id=who and session_id=session_key;
    return jsonb_build_object('status','locked');
  end if;
  checked_at := clock_timestamp();
  if credentials.retry_after>checked_at then
    return jsonb_build_object('status','throttled','retry_after',credentials.retry_after);
  end if;
  if new_password is not null then
    if flowork_internal.admin_unlock_until() is null then return jsonb_build_object('status','locked'); end if;
    if char_length(new_password)<12 or octet_length(new_password)>72 then
      return jsonb_build_object('status','invalid_new_password');
    end if;
  end if;
  if coalesce(octet_length(access_password),0) not between 1 and 72 or
     extensions.crypt(access_password,credentials.password_hash) is distinct from credentials.password_hash then
    failures := case when credentials.retry_after is not null then 1 else credentials.failed_attempts+1 end;
    deadline := case when failures>=5 then checked_at+interval '15 minutes' end;
    update flowork_internal.admin_passwords set failed_attempts=failures,retry_after=deadline where user_id=who;
    return jsonb_build_object('status',case when deadline is null then 'invalid' else 'throttled' end,'retry_after',deadline);
  end if;

  if new_password is not null then
    delete from flowork_internal.admin_unlocks where user_id=who;
  else
    delete from flowork_internal.admin_unlocks where user_id=who and valid_until<=checked_at;
  end if;
  update flowork_internal.admin_passwords
  set password_hash=case when new_password is null then password_hash else extensions.crypt(new_password,extensions.gen_salt('bf',12)) end,
      failed_attempts=0,retry_after=null where user_id=who;
  deadline := clock_timestamp()+interval '15 minutes';
  insert into flowork_internal.admin_unlocks(session_id,user_id,valid_until) values (session_key,who,deadline)
  on conflict (session_id) do update set valid_until=excluded.valid_until;
  return jsonb_build_object('status','unlocked','unlock_until',deadline);
end;
$$;

alter function flowork_internal.admin_dashboard(text,text,integer) rename to admin_dashboard_data;
alter function flowork_internal.admin_areas(uuid) rename to admin_areas_data;
revoke all on function flowork_internal.admin_dashboard_data(text,text,integer), flowork_internal.admin_areas_data(uuid)
  from public, anon, authenticated;

create function flowork_internal.admin_dashboard(search_text text,list_filter text,page_number integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  deadline timestamptz := flowork_internal.admin_unlock_until();
begin
  if deadline is null then raise exception using errcode='42501',message='admin_password_required'; end if;
  return flowork_internal.admin_dashboard_data(search_text,list_filter,page_number)||jsonb_build_object('unlock_until',deadline);
end;
$$;
create function flowork_internal.admin_areas(account_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if flowork_internal.admin_unlock_until() is null then raise exception using errcode='42501',message='admin_password_required'; end if;
  return flowork_internal.admin_areas_data(account_id);
end;
$$;
-- Rebind the API to the guarded functions, including for plans compiled before this migration.
create or replace function public.flowork_admin_dashboard(search_text text default '',list_filter text default 'all',page_number integer default 1)
returns jsonb language sql set search_path = '' as 'select flowork_internal.admin_dashboard(search_text,list_filter,page_number)';
create or replace function public.flowork_admin_areas(account_id uuid) returns jsonb
language sql set search_path = '' as 'select flowork_internal.admin_areas(account_id)';
create function public.flowork_admin_access(access_password text default null,new_password text default null,lock_access boolean default false)
returns jsonb language sql set search_path = '' as 'select flowork_internal.admin_access(access_password,new_password,lock_access)';

revoke all on function flowork_internal.admin_unlock_until(),flowork_internal.admin_access(text,text,boolean),
  flowork_internal.admin_dashboard(text,text,integer),flowork_internal.admin_areas(uuid),
  public.flowork_admin_access(text,text,boolean),public.flowork_admin_dashboard(text,text,integer),public.flowork_admin_areas(uuid)
  from public, anon, authenticated;
grant execute on function flowork_internal.admin_access(text,text,boolean),flowork_internal.admin_dashboard(text,text,integer),
  flowork_internal.admin_areas(uuid),public.flowork_admin_access(text,text,boolean),public.flowork_admin_dashboard(text,text,integer),
  public.flowork_admin_areas(uuid) to authenticated;
