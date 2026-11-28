import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

const A = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const B = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const M1 = '11111111-1111-1111-1111-111111111111';
const M2 = '22222222-2222-2222-2222-222222222222';
const M3 = '33333333-3333-3333-3333-333333333333';
const version = '2026-11-26.1';
const emptyWorkspace = Object.fromEntries(['tasks','events','crm','idv','social','content','study','docs','categories','finance','maps','templates','clients','folders'].map(key => [key, []]));
const data = doc => ({ ...emptyWorkspace, profile: {name:'Conta A'}, docs: doc?[{name:doc}]:[] });
const migration = new URL('../supabase/migrations/202611260001_flowork_accounts.sql',import.meta.url);
const adminMigration = new URL('../supabase/migrations/202611280001_flowork_admin.sql',import.meta.url);
const passwordMigration = new URL('../supabase/migrations/202611280002_flowork_admin_password.sql',import.meta.url);

test('PostgreSQL preserves an account and isolates its records and files', async t => {
  const pg = new PGlite({extensions:{pgcrypto}});
  t.after(() => pg.close());
  await pg.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    create schema storage;
    create schema extensions;
    create extension pgcrypto with schema extensions;
    create table auth.users (id uuid primary key, email text, email_confirmed_at timestamptz, created_at timestamptz default now(),
      last_sign_in_at timestamptz, deleted_at timestamptz, raw_user_meta_data jsonb, is_anonymous boolean);
    create table auth.sessions(id uuid primary key,user_id uuid,created_at timestamptz default now(),not_after timestamptz);
    create function auth.jwt() returns jsonb language sql stable as
      'select nullif(current_setting(''request.jwt.claims'', true),'''')::jsonb';
    create function auth.uid() returns uuid language sql stable as
      'select nullif(current_setting(''request.jwt.claim.sub'', true),'''')::uuid';
    grant usage on schema auth,storage to anon, authenticated;
    grant execute on function auth.uid() to anon, authenticated;
    create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint);
    create table storage.objects (bucket_id text, name text, owner_id text default auth.uid()::text);
    alter table storage.objects enable row level security;
    grant select, insert, update, delete on storage.objects to authenticated;
    create function storage.foldername(name text) returns text[] language sql immutable
      as 'select (string_to_array(name,''/''))[1:cardinality(string_to_array(name,''/''))-1]';
    create function storage.filename(name text) returns text language sql immutable
      as 'select reverse(split_part(reverse(name),''/'',1))';
  `);
  await pg.query('insert into auth.users values ($1),($2)',[A,B]);
  await pg.exec(await readFile(migration,'utf8'));

  const as = async (role, id = '') => {
    await pg.exec('reset role');
    await pg.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);
    if (role) await pg.exec('set role '+role);
  };
  const accept = (terms=version,privacy=version) => pg.query('select public.flowork_accept_terms($1,$2)',[terms,privacy]);
  const save = (rev,payload,mutation) => pg.query('select * from public.flowork_save_workspace($1,$2::jsonb,$3)',[rev,JSON.stringify(payload),mutation]);
  const read = () => pg.query('select * from public.flowork_workspaces');
  const upload = (path) => pg.query("insert into storage.objects (bucket_id,name) values ('flowork-private',$1)",[path]);

  await as('anon');
  await assert.rejects(read,/permission denied/);
  await assert.rejects(accept,/permission denied/);

  await as('authenticated',A);
  await assert.rejects(save(0,data(),M1),/legal_acceptance_required/);
  await assert.rejects(upload(A+'/'+M1),/row-level security/);
  await assert.rejects(accept('old',version),/legal_version_changed/);
  await accept();
  await accept();
  assert.equal((await pg.query('select * from public.flowork_legal_acceptances')).rows.length,1);
  assert.equal(Number((await save(0,data('Briefing privado'),M1)).rows[0].revision),1);
  assert.equal(Number((await save(0,data('Briefing privado'),M1)).rows[0].revision),1);
  await assert.rejects(save(0,data('Sobrescrever'),M2),/workspace_revision_conflict/);
  await assert.rejects(save(1,{},M2),/check constraint/);
  await assert.rejects(pg.query("update public.flowork_workspaces set data='{}'"),/permission denied/);
  await upload(A+'/'+M1);
  await assert.rejects(upload(B+'/'+M1),/row-level security/);

  await as('authenticated',B);
  assert.equal((await read()).rows.length,0);
  assert.equal((await pg.query('select * from storage.objects')).rows.length,0);
  assert.equal((await pg.query('select * from public.flowork_legal_acceptances')).rows.length,0);
  await accept();
  await save(0,{...data('Registros B'),profile:{name:'Conta B'}},M2);
  await assert.rejects(upload(A+'/'+M2),/row-level security/);

  await as('anon');
  await assert.rejects(read,/permission denied/);

  await as('authenticated',A);
  assert.equal((await read()).rows[0].data.docs[0].name,'Briefing privado');
  assert.equal((await pg.query('select * from storage.objects')).rows.length,1);
  assert.equal(Number((await save(1,data('Briefing revisado'),M3)).rows[0].revision),2);
  await assert.rejects(save(1,data('Guia atrasada'),M2),/workspace_revision_conflict/);

  const request = () => pg.query("select public.flowork_request_privacy('deletion') as id");
  const protocol=(await request()).rows[0].id;
  assert.equal((await request()).rows[0].id,protocol);
  assert.equal((await read()).rows[0].data.docs[0].name,'Briefing revisado');
  await as('authenticated',B);
  assert.equal((await pg.query('select * from public.flowork_privacy_requests')).rows.length,0);

  await as('');
  await pg.exec(await readFile(adminMigration,'utf8'));
  await pg.query('insert into flowork_internal.admins values ($1)',[A]);
  await pg.query("update auth.users set email='tester@example.test', email_confirmed_at=now(), raw_user_meta_data=\'{\"name\":\"Teste B\"}\' where id=$1",[B]);
  await pg.query('insert into auth.sessions(id,user_id) values ($1,$2),($3,$4)',[M1,A,M2,B]);
  const claims=async id=>pg.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({session_id:id})]);
  const prefs=(analytics,marketing)=>pg.query('select public.flowork_usage_preferences($1,$2) as data',[analytics,marketing]).then(r=>r.rows[0].data);
  const visit=area=>pg.query('select public.flowork_record_visit($1)',[area]);
  const dashboard=(filter='all')=>pg.query('select public.flowork_admin_dashboard($1,$2,1) as data',['',filter]).then(r=>r.rows[0].data);
  const areas=()=>pg.query('select public.flowork_admin_areas($1) as data',[B]).then(r=>r.rows[0].data);
  await as('anon');
  await assert.rejects(()=>dashboard(),/permission denied/);
  await as('authenticated',B);
  await claims(M1);
  await assert.rejects(()=>visit('finance'),/session_required/);
  await claims(M2);
  assert.deepEqual(await prefs(null,null),{admin:false,configured:false,analytics:false,marketing:false});
  await visit('finance');
  await assert.rejects(()=>dashboard(),/admin_required/);
  await assert.rejects(areas,/admin_required/);
  await assert.rejects(pg.query('select * from flowork_internal.daily_usage'),/permission denied/);
  await prefs(true,true);
  await visit('projects');
  await visit('projects');
  await visit('content');
  await visit('nome privado de projeto');

  await as('authenticated',A);
  await claims(M1);
  assert.equal((await prefs(null,null)).admin,true);
  const overview=await dashboard();
  assert.equal(overview.registered,2);
  assert.equal(overview.active,2);
  assert.equal(overview.saved,2);
  assert.equal(overview.logins,1);
  assert.equal(overview.users.find(x=>x.id===B).email,'tester@example.test');
  assert.doesNotMatch(JSON.stringify(overview),/Registros B|Briefing revisado/);
  assert.deepEqual((await areas()).map(x=>[x.area,x.days]),[['content',1],['projects',1]]);
  assert.equal((await dashboard('marketing')).users.length,1);
  await as('authenticated',B);
  await claims(M2);
  await prefs(false,false);
  await visit('finance');
  await as('authenticated',A);
  await claims(M1);
  assert.deepEqual(await areas(),[]);
  assert.equal((await dashboard('marketing')).total,0);
  await as('');
  await pg.query('delete from auth.sessions where id=$1',[M1]);
  await as('authenticated',A);
  await assert.rejects(()=>dashboard(),/admin_required/);

  await as('');
  await pg.exec(await readFile(passwordMigration,'utf8'));
  await pg.query('insert into auth.sessions(id,user_id) values ($1,$2),($3,$2)',[M1,A,M3]);
  const initial='fixture-password-one', replacement='fixture-password-two';
  const access=(current=null,next=null,lock=false)=>pg.query('select public.flowork_admin_access($1,$2,$3) as data',
    [current,next,lock]).then(r=>r.rows[0].data.status);
  await as('anon');
  await assert.rejects(()=>access(initial),/permission denied/);
  await as('authenticated',A);
  await claims(M1);
  assert.equal(await access(initial),'unconfigured');
  await assert.rejects(()=>dashboard(),/admin_password_required/);
  await assert.rejects(areas,/admin_password_required/);
  await assert.rejects(pg.query("select flowork_internal.admin_dashboard_data('','all',1)"),/permission denied/);
  await assert.rejects(pg.query('select * from flowork_internal.admin_passwords'),/permission denied/);
  await as('');
  await pg.query("insert into flowork_internal.admin_passwords(user_id,password_hash) values ($1,extensions.crypt($2,extensions.gen_salt('bf',12)))",[A,initial]);
  await as('authenticated',B);
  await claims(M2);
  await assert.rejects(()=>access(initial),/admin_required/);
  await assert.rejects(()=>dashboard(),/admin_password_required/);
  await as('authenticated',A);
  await claims(M1);
  for(let attempt=1;attempt<=5;attempt++)assert.equal(await access('incorrect'),attempt===5?'throttled':'invalid');
  assert.equal(await access(initial),'throttled');
  await as('');
  await pg.exec("update flowork_internal.admin_passwords set retry_after=now()-interval '1 minute'");
  await as('authenticated',A);
  assert.equal(await access(initial),'unlocked');
  assert.ok(Date.parse((await dashboard()).unlock_until)>Date.now());
  assert.deepEqual(await areas(),[]);
  await claims(M3);
  await assert.rejects(()=>dashboard(),/admin_password_required/);
  assert.equal(await access(initial,replacement),'locked');
  assert.equal(await access(initial),'unlocked');
  await claims(M1);
  assert.equal(await access(initial,'short'),'invalid_new_password');
  assert.equal(await access(initial,replacement),'unlocked');
  await claims(M3);
  await assert.rejects(()=>dashboard(),/admin_password_required/);
  assert.equal(await access(initial),'invalid');
  assert.equal(await access(replacement),'unlocked');
  assert.equal(await access(null,null,true),'locked');
  await assert.rejects(areas,/admin_password_required/);
  await as('');
  await pg.exec("update flowork_internal.admin_unlocks set valid_until=now()-interval '1 minute'");
  await as('authenticated',A);
  await claims(M1);
  await assert.rejects(()=>dashboard(),/admin_password_required/);
  assert.equal((await read()).rows[0].data.docs[0].name,'Briefing revisado');
});
