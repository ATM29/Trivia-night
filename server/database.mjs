// A real Postgres, in memory, running the same SQL that Supabase runs in production.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';

const migrations = path.join(path.dirname(fileURLToPath(import.meta.url)), '../supabase/migrations');

// The few things Supabase provides that the migrations rely on.
const SUPABASE_BASICS = `
  create role anon nologin;
  create role authenticated nologin;
  create schema realtime;
  create table realtime.messages (
    id bigint generated always as identity primary key,
    topic text, event text, payload jsonb, private boolean
  );
  create function realtime.send(payload jsonb, event text, topic text, private boolean default true)
  returns void language plpgsql as $$
  declare new_id bigint;
  begin
    insert into realtime.messages (topic, event, payload, private)
    values (topic, event, payload, private) returning id into new_id;
    perform pg_notify('realtime', new_id::text);
  end $$;
`;

export async function openDatabase() {
  const db = new PGlite();
  await db.exec(SUPABASE_BASICS);
  for (const file of fs.readdirSync(migrations).sort()) {
    await db.exec(fs.readFileSync(path.join(migrations, file), 'utf8'));
  }
  return db;
}

// Calls a function the way Supabase's API does: by name, as the unprivileged "anon" role.
export async function rpc(db, fn, args = {}) {
  const names = Object.keys(args);
  if (![fn, ...names].every((n) => /^[a-z_]+$/.test(n))) throw new Error('bad_request');
  const params = names.map((n, i) => `${n} => $${i + 1}`).join(', ');
  return db.transaction(async (tx) => {
    await tx.exec('set local role anon');
    const { rows } = await tx.query(`select public.${fn}(${params}) as result`, Object.values(args));
    return rows[0].result;
  });
}

// Runs `onMessage(topic, event, payload)` for everything sent through realtime.send().
export async function onBroadcast(db, onMessage) {
  await db.listen('realtime', async (id) => {
    const { rows } = await db.query('delete from realtime.messages where id = $1 returning *', [id]);
    if (rows[0]) onMessage(rows[0].topic, rows[0].event, rows[0].payload);
  });
}
