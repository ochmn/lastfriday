import "server-only";
import path from "node:path";

type Row = Record<string, unknown>;
export type Db = { query<T extends Row = Row>(text: string, params?: unknown[]): Promise<T[]> };

const SCHEMA = /* sql */ `
-- "if not exists" is not safe between sessions, so cold starts take turns.
select pg_advisory_xact_lock(727001);
create table if not exists rehearsals (
  id text primary key,
  visitor text not null default '',
  attempts_started int not null default 0,
  created_at timestamptz not null default now()
);
create table if not exists notes (
  rehearsal_id text not null references rehearsals(id) on delete cascade,
  version int not null,
  lines jsonb not null,
  next_line int not null,
  reason text not null,
  created_at timestamptz not null default now(),
  primary key (rehearsal_id, version)
);
create table if not exists task_runs (
  rehearsal_id text not null references rehearsals(id) on delete cascade,
  task text not null,
  status text not null default 'untested',
  error text,
  run_token text,
  lease_until timestamptz,
  primary key (rehearsal_id, task)
);
create table if not exists attempts (
  id text primary key,
  rehearsal_id text not null references rehearsals(id) on delete cascade,
  task text not null,
  period text not null,
  note_version int not null,
  signal jsonb not null,
  comparison jsonb,
  submission jsonb,
  tokens int not null default 0,
  ms int not null default 0,
  created_at timestamptz not null default clock_timestamp()
);
create index if not exists attempts_by_task on attempts (rehearsal_id, task, created_at);
create table if not exists questions (
  id text primary key,
  rehearsal_id text not null references rehearsals(id) on delete cascade,
  task text not null,
  period text not null,
  kind text not null,
  body text not null,
  status text not null default 'open',
  answer text,
  answered_at timestamptz,
  created_at timestamptz not null default clock_timestamp()
);
create table if not exists edits (
  id text primary key,
  rehearsal_id text not null references rehearsals(id) on delete cascade,
  question_id text not null references questions(id) on delete cascade,
  task text not null,
  answer text not null,
  ops jsonb not null,
  origin text not null,
  status text not null default 'pending',
  created_at timestamptz not null default clock_timestamp()
);
create table if not exists access_requests (
  id text primary key,
  rehearsal_id text not null references rehearsals(id) on delete cascade,
  task text not null,
  document text not null,
  reason text not null,
  days int not null,
  status text not null default 'pending',
  expires_at timestamptz,
  created_at timestamptz not null default clock_timestamp()
);
create table if not exists events (
  id serial primary key,
  rehearsal_id text not null references rehearsals(id) on delete cascade,
  task text,
  attempt_id text,
  actor text not null,
  action text not null,
  target text not null,
  allowed boolean not null,
  detail text not null default '',
  at timestamptz not null default clock_timestamp()
);
create index if not exists events_by_rehearsal on events (rehearsal_id, id);
create table if not exists daily_usage (
  day date not null,
  scope text not null,
  calls int not null default 0,
  primary key (day, scope)
);
`;

async function connect(): Promise<Db> {
  if (process.env.DATABASE_URL) {
    const { Pool } = await import("pg");
    // pg already checks the certificate fully for these modes. Naming the mode keeps that true in its next major version.
    const connectionString = process.env.DATABASE_URL.replace(/([?&]sslmode=)(?:prefer|require|verify-ca)(?=&|$)/, "$1verify-full");
    const pool = new Pool({ connectionString, max: 5 });
    // Without a listener, a dropped idle connection would stop the whole process.
    pool.on("error", (error) => console.error("[lastfriday] idle database connection lost", error));
    await pool.query(SCHEMA);
    return { query: async <T extends Row>(text: string, params?: unknown[]) => (await pool.query(text, params)).rows as T[] };
  }
  if (process.env.VERCEL) throw new Error("DATABASE_URL is required on Vercel");
  const { PGlite } = await import("@electric-sql/pglite");
  const { mkdir } = await import("node:fs/promises");
  const inMemory = process.env.NODE_ENV === "test";
  const dir = path.join(process.cwd(), ".data", "pg");
  if (!inMemory) await mkdir(path.dirname(dir), { recursive: true });
  const lite = inMemory ? new PGlite() : new PGlite(dir);
  await lite.exec(SCHEMA);
  return { query: async <T extends Row>(text: string, params?: unknown[]) => (await lite.query<T>(text, params)).rows };
}

// Next.js can load this module more than once; the embedded database cannot be opened twice.
const shared = globalThis as unknown as { __lastfridayDb?: Promise<Db> };

export function db(): Promise<Db> {
  shared.__lastfridayDb ??= connect().catch((error) => {
    shared.__lastfridayDb = undefined;
    throw error;
  });
  return shared.__lastfridayDb;
}

export const newId = (prefix: string) => `${prefix}_${crypto.randomUUID().replace(/-/g, "")}`;
