/** Run the real credit functions, RLS policies and views in disposable PostgreSQL.
 * Only the surrounding Supabase auth/storage infrastructure is emulated. */
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'

const db = new PGlite()
const run = async path => db.exec(await readFile(new URL('../supabase/' + path, import.meta.url), 'utf8'))
const uid = 'ca21edee-1613-4f4f-a2ca-7bb079b41250'
const second = 'c192b079-d9c8-411e-9097-b391a6b492f1'
async function checkBalance(balance, reserved) {
  await db.exec('set role authenticated')
  const { rows } = await db.query('select user_id, balance, reserved, available from public.credit_balance')
  assert.deepEqual(rows, [{ user_id: uid, balance, reserved, available: balance - reserved }])
  await db.exec('reset role')
}

try {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$
      select current_setting('request.jwt.claim.sub', true)::uuid
    $$;
    grant usage on schema auth to authenticated;
    create schema storage;
    create table storage.buckets(id text, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects(bucket_id text, name text);
    create function storage.foldername(text) returns text[] language sql as $$ select string_to_array($1, '/') $$;
    create publication supabase_realtime;
  `)
  for (const migration of ['202611220001_atelier', '202611220003_job_recovery', '202611220005_wall_proposals', '202612120001_available_credits']) {
    await run('migrations/' + migration + '.sql')
  }
  await run('tests/credit_privacy.sql')
  await db.query('insert into auth.users values ($1), ($2)', [uid, second])
  await db.query("insert into credit_ledger(user_id,delta,reason,ref_id) values ($1,8,'grant','one'),($2,60,'grant','two')", [uid, second])
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [uid])
  const reserve = (job, kind, quality) => db.query(
    'select reserve_atelier_job($1,$2,$3,$4,false)', [uid,job,kind,JSON.stringify({quality, designId: 'demo'})])
  await checkBalance(8, 0)
  const render = crypto.randomUUID(), walls = crypto.randomUUID(), hd = crypto.randomUUID()
  await reserve(render, 'floor-render', 'hd')
  await reserve(walls, 'detect-walls', 'standard')
  await reserve(hd, 'redesign', 'hd')
  await checkBalance(8, 7)
  await assert.rejects(reserve(crypto.randomUUID(), 'floor-render', 'standard'), /Guthaben/)
  await db.query("select finish_atelier_job($1,'image.jpg',null)", [render])
  await checkBalance(5, 4)
  await db.query("select finish_atelier_walls($1,'[[0,0,1,1]]')", [walls])
  await checkBalance(3, 2)
  await db.query("update ai_jobs set created_at=now()-interval '11 minutes' where id=$1", [hd])
  await db.exec('select expire_atelier_jobs()')
  await db.query("select finish_atelier_job($1,'late.jpg',null)", [hd])
  await checkBalance(3, 0)
  console.log('Credits · PostgreSQL isolation, reservations, debits, retries, expiry and late results passed.')
} finally { await db.close() }
