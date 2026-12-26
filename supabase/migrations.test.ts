import { describe, it, expect, beforeAll } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Runs the real migrations against real Postgres (compiled to WASM) so that a
 * typo, a bad constraint, or a policy that does not do what it reads like
 * cannot reach the production database.
 *
 * Two things are stubbed because they belong to the hosted platform rather
 * than to our schema:
 *
 *   - pg_cron / pg_net, which are Supabase-provided extensions. Their absence
 *     does not affect whether our DDL is correct.
 *   - the `auth` schema. We create a minimal stand-in with the same shape
 *     Supabase exposes, so foreign keys and auth.uid() policies compile and
 *     can actually be exercised.
 *
 * Everything else — every table, constraint, index, trigger and RLS policy —
 * is the genuine article.
 */

const here = dirname(fileURLToPath(import.meta.url));
const migrationsDir = join(here, 'migrations');

/**
 * Stand-ins for the pieces Supabase provides rather than our schema: the auth
 * schema, Vault, pg_cron and pg_net. Same names and signatures, so our DDL
 * compiles and runs against them exactly as written.
 *
 * cron.schedule records its calls in a table, which lets the tests assert that
 * the job is scheduled once with the expected expression — the kind of thing
 * that is otherwise only discovered by receiving four identical notifications.
 */
const PLATFORM_STUB = `
  create schema if not exists auth;

  create table auth.users (
    id uuid primary key default gen_random_uuid(),
    email text unique
  );

  -- Supabase reads the current user from a request-scoped GUC. Same mechanism,
  -- so policies below are exercised exactly as they will be in production.
  create or replace function auth.uid() returns uuid
  language sql stable
  as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;

  -- The whole claim set, as Supabase exposes it. Only client_id is ever set
  -- here: it is what tells a connected app's token from the app's own.
  create or replace function auth.jwt() returns jsonb
  language sql stable
  as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;

  create role authenticated;
  create role anon;
  create role service_role;

  -- As on Supabase, where the API roles can name auth.uid(). A policy never
  -- needed this (its function is stored resolved), but a SECURITY INVOKER
  -- function looks auth.uid() up by name as the caller.
  grant usage on schema auth to anon, authenticated;

  -- Supabase's default privileges, applied BEFORE the migrations as they are
  -- in production: every new table is granted to authenticated, and every new
  -- function is executable by anon and authenticated. Granting after the
  -- migrations (as this harness once did) silently re-granted whatever a
  -- migration had revoked, so a column revoke could never be tested.
  grant usage on schema public to anon, authenticated;
  alter default privileges in schema public
    grant select, insert, update, delete on tables to authenticated;
  alter default privileges in schema public
    grant execute on functions to anon, authenticated;

  -- pgcrypto's random bytes, which the calendar-token function draws on.
  create schema if not exists extensions;
  create function extensions.gen_random_bytes(n int) returns bytea
  language sql volatile as $$
    select decode(string_agg(md5(random()::text), ''), 'hex')
      from generate_series(1, (n + 15) / 16)
  $$;

  -- Vault stores secrets encrypted and exposes them through a decrypting view.
  -- Reproduced here as a table pair with the same names and function
  -- signatures, so setup_dispatch runs against it unmodified.
  create schema if not exists vault;
  create table vault.secrets (
    id uuid primary key default gen_random_uuid(),
    name text unique,
    secret text
  );
  create view vault.decrypted_secrets as
    select id, name, secret as decrypted_secret from vault.secrets;

  create function vault.create_secret(new_secret text, new_name text default null,
                                      new_description text default '')
  returns uuid language plpgsql as $fn$
  declare v_id uuid;
  begin
    insert into vault.secrets (name, secret) values (new_name, new_secret) returning id into v_id;
    return v_id;
  end;
  $fn$;

  create function vault.update_secret(secret_id uuid, new_secret text default null,
                                      new_name text default null, new_description text default null)
  returns void language plpgsql as $fn$
  begin
    update vault.secrets set secret = coalesce(new_secret, secret) where id = secret_id;
  end;
  $fn$;

  create schema if not exists cron;
  create table cron.jobs (jobname text primary key, schedule text, command text);

  -- Parameters are prefixed to avoid shadowing the column names they are
  -- compared against. Real pg_cron is a C function and has no such problem.
  create function cron.schedule(p_jobname text, p_schedule text, p_command text)
  returns bigint language plpgsql as $fn$
  begin
    insert into cron.jobs (jobname, schedule, command)
    values (p_jobname, p_schedule, p_command)
      on conflict (jobname) do update set schedule = excluded.schedule,
                                          command  = excluded.command;
    return 1;
  end;
  $fn$;

  create function cron.unschedule(p_jobname text)
  returns boolean language plpgsql as $fn$
  begin
    if not exists (select 1 from cron.jobs where jobname = p_jobname) then
      raise exception 'could not find valid entry for job %', p_jobname;
    end if;
    delete from cron.jobs where jobname = p_jobname;
    return true;
  end;
  $fn$;

  create schema if not exists net;
  create table net.calls (id bigserial primary key, url text, headers jsonb, body jsonb);

  create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}',
                                headers jsonb default '{}', timeout_milliseconds int default 5000)
  returns bigint language plpgsql as $fn$
  declare v_id bigint;
  begin
    insert into net.calls (url, headers, body) values (url, headers, body) returning id into v_id;
    return v_id;
  end;
  $fn$;
`;

const VECTOR_STUB = `
  create schema if not exists extensions;
  create domain extensions.vector as real[];
  create function extensions.vector_distance_stub(a real[], b real[]) returns float
    language sql immutable as $$ select 0::float $$;
  create operator extensions.<=> (leftarg = real[], rightarg = real[], function = extensions.vector_distance_stub);
`;

/** Strip only the hosted-platform extension declarations; leave our DDL intact. */
function loadMigrations(): { name: string; sql: string }[] {
  return readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort()
    .map((name) => ({
      name,
      sql: readFileSync(join(migrationsDir, name), 'utf8')
        .replace(
          /create extension if not exists (pg_cron|pg_net);/g,
          '-- (extension stubbed in test)',
        )
        .replace(
          /create extension if not exists supabase_vault with schema vault;/g,
          '-- (extension stubbed in test)',
        )
        // pgvector has no PGlite build here. The type is stubbed as real[] with
        // a <=> that always answers 0, which is enough to exercise the table,
        // its policies and the functions' shape; similarity itself is
        // Postgres's job and is not what these tests are for.
        .replace(/create extension if not exists vector with schema extensions;/g, () => VECTOR_STUB)
        .replace(/extensions\.vector\(\d+\)/g, 'extensions.vector'),
    }));
}

let db: PGlite;
const USER_A = '11111111-1111-1111-1111-111111111111';
const USER_B = '22222222-2222-2222-2222-222222222222';

/**
 * Run a statement as a given authenticated user, with RLS enforced.
 *
 * Each call is its own transaction, rolled back unconditionally. PGlite runs on
 * a single connection, so one statement rejected by a policy would otherwise
 * poison every test that followed it.
 *
 * Pass an empty uid to act as an unauthenticated caller.
 */
async function asUser<T>(uid: string, fn: () => Promise<T>): Promise<T> {
  await db.exec('begin');
  try {
    await db.exec(`set local role authenticated;`);
    await db.exec(`select set_config('request.jwt.claim.sub', '${uid}', true);`);
    return await fn();
  } finally {
    await db.exec('rollback');
  }
}

/** As asUser, but holding a token issued to a connected app (it carries client_id). */
async function asApp<T>(uid: string, fn: () => Promise<T>): Promise<T> {
  return asUser(uid, async () => {
    await db.exec(`select set_config('request.jwt.claims', '{"sub":"${uid}","client_id":"claude-test"}', true);`);
    return fn();
  });
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(PLATFORM_STUB);

  for (const { name, sql } of loadMigrations()) {
    try {
      await db.exec(sql);
    } catch (e) {
      throw new Error(`migration ${name} failed:\n${(e as Error).message}`);
    }
  }

  // Table privileges for `authenticated` come from the default privileges in
  // PLATFORM_STUB, so RLS — rather than a missing GRANT — is what denies, and
  // a privilege a migration revokes stays revoked.

  await db.exec(`
    insert into auth.users (id, email) values
      ('${USER_A}', 'a@example.com'),
      ('${USER_B}', 'b@example.com');
  `);
}, 60_000);

describe('migrations apply', () => {
  it('creates every table across every phase so far', async () => {
    const res = await db.query<{ tablename: string }>(
      `select tablename from pg_tables where schemaname = 'public' order by tablename`,
    );
    expect(res.rows.map((r) => r.tablename)).toEqual([
      'ai_usage',
      'app_settings',
      'assignment_files',
      'assignment_series',
      'assignments',
      'calendar_feeds',
      'chat_messages',
      'checklist_completions',
      'checklist_items',
      'class_series',
      'connector_changes',
      'course_pages',
      'courses',
      'daily_summaries',
      'deferrals',
      'delivery_log',
      'events',
      'gmail_links',
      'goals',
      'imessage_bridges',
      'imessage_links',
      'imessage_outbox',
      'inbox_items',
      'memory_facts',
      'notification_channels',
      'planned_blocks',
      'push_subscriptions',
      'subtasks',
      'telegram_inbox',
      'telegram_link_codes',
    ]);
  });

  it('stores no streak or missed-day counters anywhere', async () => {
    // A structural guard on rule 3. CLAUDE.md records that no-streak-shaming
    // "has been violated by well-meaning refactors before", and the cheapest
    // way for that to happen is a column quietly appearing to cache a count.
    // Missed days are the absence of a row, never a number.
    // Anchored to word boundaries: an unanchored 'missed' also matches
    // `dismissed_at`, which is a legitimate inbox column.
    const res = await db.query<{ table_name: string; column_name: string }>(
      `select table_name, column_name from information_schema.columns
        where table_schema = 'public'
          and (column_name ~ '(^|_)streak(_|$)'
               or column_name ~ '(^|_)missed(_|$)'
               or column_name ~ '(^|_)consecutive(_|$)'
               or column_name ~ '(^|_)(days|times)_in_a_row(_|$)'
               or column_name ~ '_count$')`,
    );
    expect(res.rows.map((r) => `${r.table_name}.${r.column_name}`)).toEqual([]);
  });
});

describe('capture friction — almost everything is optional on purpose', () => {
  it('captures an inbox item from nothing but text', async () => {
    await db.exec(
      `insert into public.inbox_items (user_id, body) values ('${USER_A}', 'chem lab report??')`,
    );
    const res = await db.query<{ body: string; source: string }>(
      `select body, source from public.inbox_items where user_id = '${USER_A}'`,
    );
    expect(res.rows[0]).toMatchObject({ body: 'chem lab report??', source: 'app' });
  });

  it('rejects an empty capture, which would be a row that means nothing', async () => {
    await expect(
      db.exec(`insert into public.inbox_items (user_id, body) values ('${USER_A}', '   ')`),
    ).rejects.toThrow(/check constraint/i);
  });

  it('creates an assignment with only a title — no course, no due date', async () => {
    await db.exec(`insert into public.assignments (user_id, title) values ('${USER_A}', 'email prof')`);
    const res = await db.query<{ title: string; status: string; due_at: string | null }>(
      `select title, status, due_at from public.assignments where title = 'email prof'`,
    );
    expect(res.rows[0]).toMatchObject({ status: 'todo', due_at: null });
  });

  it('keeps an assignment when its course is deleted, rather than deleting the work', async () => {
    await db.exec(`insert into public.courses (id, user_id, name)
      values ('aaaaaaaa-0000-0000-0000-000000000001', '${USER_A}', 'Chem 101')`);
    await db.exec(`insert into public.assignments (id, user_id, course_id, title)
      values ('bbbbbbbb-0000-0000-0000-000000000001', '${USER_A}',
              'aaaaaaaa-0000-0000-0000-000000000001', 'Lab report')`);

    await db.exec(`delete from public.courses where id = 'aaaaaaaa-0000-0000-0000-000000000001'`);

    const res = await db.query<{ course_id: string | null }>(
      `select course_id from public.assignments where id = 'bbbbbbbb-0000-0000-0000-000000000001'`,
    );
    expect(res.rows).toHaveLength(1);
    expect(res.rows[0].course_id).toBeNull();
  });
});

describe('checklist recurrence', () => {
  it('accepts a plain daily item', async () => {
    await db.exec(
      `insert into public.checklist_items (user_id, title) values ('${USER_A}', 'Creatine')`,
    );
    const res = await db.query(`select 1 from public.checklist_items where title = 'Creatine'`);
    expect(res.rows).toHaveLength(1);
  });

  it('rejects a weekdays item with no weekdays, which would never appear', async () => {
    await expect(
      db.exec(`insert into public.checklist_items (user_id, title, recurrence)
               values ('${USER_A}', 'Gym', 'weekdays')`),
    ).rejects.toThrow(/recurrence_is_complete/i);
  });

  it('rejects an interval item with no interval', async () => {
    await expect(
      db.exec(`insert into public.checklist_items (user_id, title, recurrence)
               values ('${USER_A}', 'Sheets', 'interval')`),
    ).rejects.toThrow(/recurrence_is_complete/i);
  });

  it('accepts a fully specified interval item', async () => {
    await db.exec(`insert into public.checklist_items
      (user_id, title, recurrence, interval_days, anchor_day)
      values ('${USER_A}', 'Change sheets', 'interval', 14, '2026-08-17')`);
    const res = await db.query(`select 1 from public.checklist_items where title = 'Change sheets'`);
    expect(res.rows).toHaveLength(1);
  });
});

describe('medication dose counting — the number it is worst to get wrong', () => {
  const MED = 'cccccccc-0000-0000-0000-000000000001';

  beforeAll(async () => {
    await db.exec(`insert into public.checklist_items
      (id, user_id, title, tracks_doses, doses_remaining, doses_per_completion)
      values ('${MED}', '${USER_A}', 'Medication', true, 30, 1)`);
  });

  const doses = async () => {
    const r = await db.query<{ doses_remaining: number }>(
      `select doses_remaining from public.checklist_items where id = '${MED}'`,
    );
    return r.rows[0].doses_remaining;
  };

  it('counts down when the box is checked', async () => {
    await db.exec(`insert into public.checklist_completions (user_id, item_id, local_day)
                   values ('${USER_A}', '${MED}', '2026-08-17')`);
    expect(await doses()).toBe(29);
  });

  it('gives the dose back when the box is unchecked', async () => {
    // Undo is a tap in the same place, so it happens by accident constantly.
    // Losing a dose each time would make the counter useless within a week.
    await db.exec(
      `delete from public.checklist_completions where item_id = '${MED}' and local_day = '2026-08-17'`,
    );
    expect(await doses()).toBe(30);
  });

  it('counts down by the configured dose size, not by one', async () => {
    await db.exec(
      `update public.checklist_items set doses_per_completion = 2 where id = '${MED}'`,
    );
    await db.exec(`insert into public.checklist_completions (user_id, item_id, local_day)
                   values ('${USER_A}', '${MED}', '2026-08-18')`);
    expect(await doses()).toBe(28);
  });

  it('never goes negative', async () => {
    await db.exec(`update public.checklist_items set doses_remaining = 1 where id = '${MED}'`);
    await db.exec(`insert into public.checklist_completions (user_id, item_id, local_day)
                   values ('${USER_A}', '${MED}', '2026-08-19')`);
    expect(await doses()).toBe(0);
  });

  it('does not invent a dose when checked and unchecked at zero', async () => {
    // The state on 17 Aug 2026: none left, refill tomorrow. Tapping the row by
    // accident and untapping it must not conjure a pill that does not exist —
    // undo has to return exactly what was taken, which at zero is nothing.
    await db.exec(`update public.checklist_items set doses_remaining = 0 where id = '${MED}'`);

    await db.exec(`insert into public.checklist_completions (user_id, item_id, local_day)
                   values ('${USER_A}', '${MED}', '2026-08-20')`);
    expect(await doses()).toBe(0);

    await db.exec(
      `delete from public.checklist_completions where item_id = '${MED}' and local_day = '2026-08-20'`,
    );
    expect(await doses()).toBe(0);
  });

  it('returns only the partial amount actually deducted', async () => {
    // One dose left, two taken per completion: the deduction is capped at one,
    // so undo must return one, not two.
    await db.exec(
      `update public.checklist_items set doses_remaining = 1, doses_per_completion = 2 where id = '${MED}'`,
    );

    await db.exec(`insert into public.checklist_completions (user_id, item_id, local_day)
                   values ('${USER_A}', '${MED}', '2026-08-21')`);
    expect(await doses()).toBe(0);

    await db.exec(
      `delete from public.checklist_completions where item_id = '${MED}' and local_day = '2026-08-21'`,
    );
    expect(await doses()).toBe(1);
  });

  it('leaves non-medication items alone', async () => {
    await db.exec(`insert into public.checklist_items
      (id, user_id, title) values ('dddddddd-0000-0000-0000-000000000001', '${USER_A}', 'Walk')`);
    await db.exec(`insert into public.checklist_completions (user_id, item_id, local_day)
      values ('${USER_A}', 'dddddddd-0000-0000-0000-000000000001', '2026-08-17')`);

    const r = await db.query<{ doses_remaining: number | null }>(
      `select doses_remaining from public.checklist_items
        where id = 'dddddddd-0000-0000-0000-000000000001'`,
    );
    expect(r.rows[0].doses_remaining).toBeNull();
  });
});

describe('checklist completions are per local day', () => {
  const ITEM = 'eeeeeeee-0000-0000-0000-000000000001';

  beforeAll(async () => {
    await db.exec(`insert into public.checklist_items (id, user_id, title)
                   values ('${ITEM}', '${USER_A}', 'Read')`);
  });

  it('allows one completion per item per day', async () => {
    await db.exec(`insert into public.checklist_completions (user_id, item_id, local_day)
                   values ('${USER_A}', '${ITEM}', '2026-08-17')`);
    await expect(
      db.exec(`insert into public.checklist_completions (user_id, item_id, local_day)
               values ('${USER_A}', '${ITEM}', '2026-08-17')`),
    ).rejects.toThrow(/duplicate key/i);
  });

  it('back-fills an earlier day as an ordinary insert', async () => {
    // Missed days must be trivially recoverable. This is the whole mechanism:
    // a different string, no special case, no penalty.
    await db.exec(`insert into public.checklist_completions
      (user_id, item_id, local_day, backfilled)
      values ('${USER_A}', '${ITEM}', '2026-08-14', true)`);

    const r = await db.query<{ local_day: string }>(
      `select local_day from public.checklist_completions
        where item_id = '${ITEM}' order by local_day`,
    );
    expect(r.rows.map((x) => x.local_day)).toEqual(['2026-08-14', '2026-08-17']);
  });

  it('refuses a malformed day key', async () => {
    await expect(
      db.exec(`insert into public.checklist_completions (user_id, item_id, local_day)
               values ('${USER_A}', '${ITEM}', 'yesterday')`),
    ).rejects.toThrow(/check constraint/i);
  });
});

describe('Phase 1 tables are private too', () => {
  it('enables RLS on every content table', async () => {
    for (const t of [
      'courses',
      'inbox_items',
      'assignments',
      'subtasks',
      'events',
      'checklist_items',
      'checklist_completions',
    ]) {
      const r = await db.query<{ relrowsecurity: boolean }>(
        `select relrowsecurity from pg_class where relname = '${t}'`,
      );
      expect(r.rows[0].relrowsecurity, `${t} has RLS disabled`).toBe(true);
    }
  });

  it('does not show one user another user’s assignments', async () => {
    await db.exec(
      `insert into public.assignments (user_id, title) values ('${USER_B}', 'B private essay')`,
    );

    const res = await asUser(USER_A, () =>
      db.query<{ title: string }>(`select title from public.assignments`),
    );
    expect(res.rows.map((r) => r.title)).not.toContain('B private essay');
  });

  it('does not show one user another user’s captured thoughts', async () => {
    await db.exec(
      `insert into public.inbox_items (user_id, body) values ('${USER_B}', 'B private thought')`,
    );

    const res = await asUser(USER_A, () =>
      db.query<{ body: string }>(`select body from public.inbox_items`),
    );
    expect(res.rows.map((r) => r.body)).not.toContain('B private thought');
  });

  it('keeps one account’s connector changes from another, and from forging them', async () => {
    await db.exec(
      `insert into public.connector_changes (user_id, tool, target_table, target_id, summary)
       values ('${USER_B}', 'add_work', 'assignments', gen_random_uuid(), 'B secret change')`,
    );
    const res = await asUser(USER_A, () => db.query<{ summary: string }>(`select summary from public.connector_changes`));
    expect(res.rows.map((r) => r.summary)).not.toContain('B secret change');
    await expect(
      asUser(USER_A, () =>
        db.query(
          `insert into public.connector_changes (user_id, tool, target_table, target_id, summary)
           values ('${USER_B}', 'add_work', 'assignments', gen_random_uuid(), 'forged')`,
        ),
      ),
    ).rejects.toThrow();
  });
});

describe('the scheduled job', () => {
  it('schedules the digest once, every 15 minutes', async () => {
    const res = await db.query<{ jobname: string; schedule: string; command: string }>(
      `select jobname, schedule, command from cron.jobs where jobname = 'life-planner-dispatch'`,
    );
    expect(res.rows).toHaveLength(1);
    expect(res.rows[0].schedule).toBe('*/15 * * * *');
    expect(res.rows[0].command).toContain('dispatch_tick');
  });

  it('schedules the calendar sync once, every 5 minutes', async () => {
    const res = await db.query<{ jobname: string; schedule: string; command: string }>(
      `select jobname, schedule, command from cron.jobs where jobname = 'life-planner-feeds'`,
    );
    expect(res.rows).toHaveLength(1);
    expect(res.rows[0].schedule).toBe('*/5 * * * *');
    expect(res.rows[0].command).toContain('feeds_tick');
  });

  it('has exactly those three jobs, and keeps three when migrations are applied again', async () => {
    // Re-running migrations must not accumulate duplicate schedules. Four
    // identical 07:00 notifications is a bug you only discover on a phone,
    // and four overlapping calendar syncs would fight over the same feeds.
    for (const { sql } of loadMigrations().filter(
      (m) => m.name.startsWith('0002') || m.name.startsWith('0027') || m.name.startsWith('0032'),
    )) {
      await db.exec(sql);
    }
    const res = await db.query<{ jobname: string }>(`select jobname from cron.jobs order by jobname`);
    expect(res.rows.map((r) => r.jobname)).toEqual(['life-planner-checkin', 'life-planner-dispatch', 'life-planner-feeds']);
  });

  it('does nothing quietly when the secrets are not configured yet', async () => {
    // This is the real state between running migrations and running setup.
    // It must no-op rather than raise every 15 minutes forever.
    await db.exec(`delete from vault.secrets`);
    await db.exec(`delete from net.calls`);

    await expect(db.exec(`select private.dispatch_tick()`)).resolves.toBeTruthy();

    const res = await db.query(`select * from net.calls`);
    expect(res.rows).toHaveLength(0);
  });

  it('posts to the dispatch URL with the cron secret once configured', async () => {
    await db.exec(
      `select public.setup_dispatch('https://ref.supabase.co/functions/v1/dispatch', 'super-secret-value')`,
    );
    await db.exec(`delete from net.calls`);

    await db.exec(`select private.dispatch_tick()`);

    const res = await db.query<{ url: string; headers: Record<string, string> }>(
      `select url, headers from net.calls`,
    );
    expect(res.rows).toHaveLength(1);
    expect(res.rows[0].url).toBe('https://ref.supabase.co/functions/v1/dispatch');
    expect(res.rows[0].headers['x-cron-secret']).toBe('super-secret-value');
  });

  it('is safe to reconfigure — setup can be re-run without duplicating secrets', async () => {
    await db.exec(`select public.setup_dispatch('https://ref.supabase.co/x', 'rotated-secret')`);
    const res = await db.query<{ n: number }>(
      `select count(*)::int as n from vault.secrets where name = 'cron_secret'`,
    );
    expect(res.rows[0].n).toBe(1);

    const secret = await db.query<{ decrypted_secret: string }>(
      `select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret'`,
    );
    expect(secret.rows[0].decrypted_secret).toBe('rotated-secret');
  });

  it('points the calendar sync at the feeds function, with the same secret', async () => {
    // Derived from the dispatch URL rather than configured separately, so an
    // install that already sends a digest gets live calendars with no new
    // setup step.
    await db.exec(
      `select public.setup_dispatch('https://ref.supabase.co/functions/v1/dispatch', 'super-secret-value')`,
    );
    await db.exec(`delete from net.calls`);

    await db.exec(`select private.feeds_tick()`);

    const res = await db.query<{ url: string; headers: Record<string, string> }>(
      `select url, headers from net.calls`,
    );
    expect(res.rows).toHaveLength(1);
    expect(res.rows[0].url).toBe('https://ref.supabase.co/functions/v1/feeds');
    expect(res.rows[0].headers['x-cron-secret']).toBe('super-secret-value');
  });

  it('keeps the calendar tick quiet until configured, like the digest', async () => {
    await db.exec(`delete from vault.secrets`);
    await db.exec(`delete from net.calls`);
    await expect(db.exec(`select private.feeds_tick()`)).resolves.toBeTruthy();
    const res = await db.query(`select * from net.calls`);
    expect(res.rows).toHaveLength(0);
  });

  it('does not expose the tick function to the client roles', async () => {
    for (const role of ['authenticated', 'anon']) {
      const res = await db.query<{ ok: boolean }>(
        `select has_function_privilege('${role}', 'private.dispatch_tick()', 'execute') as ok`,
      );
      expect(res.rows[0].ok, `${role} can execute dispatch_tick`).toBe(false);
    }
  });

  it('does not let the browser rewrite where the scheduler posts', async () => {
    // setup_dispatch is service_role only. If authenticated could call it, the
    // client could redirect every future digest to an endpoint it controls.
    for (const role of ['authenticated', 'anon']) {
      const res = await db.query<{ ok: boolean }>(
        `select has_function_privilege('${role}', 'public.setup_dispatch(text,text)', 'execute') as ok`,
      );
      expect(res.rows[0].ok, `${role} can execute setup_dispatch`).toBe(false);
    }

    const svc = await db.query<{ ok: boolean }>(
      `select has_function_privilege('service_role', 'public.setup_dispatch(text,text)', 'execute') as ok`,
    );
    expect(svc.rows[0].ok).toBe(true);
  });
});

describe('row level security', () => {
  it('is enabled on every table without exception', async () => {
    const res = await db.query<{ relname: string; relrowsecurity: boolean }>(
      `select c.relname, c.relrowsecurity
         from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r'
        order by c.relname`,
    );
    expect(res.rows.length).toBeGreaterThan(0);
    for (const row of res.rows) {
      expect(row.relrowsecurity, `${row.relname} has RLS disabled`).toBe(true);
    }
  });

  it('gives every table at least one policy', async () => {
    const res = await db.query<{ tablename: string; n: number }>(
      `select tablename, count(*)::int as n from pg_policies
        where schemaname = 'public' group by tablename`,
    );
    const byTable = Object.fromEntries(res.rows.map((r) => [r.tablename, r.n]));
    for (const t of ['app_settings', 'notification_channels', 'push_subscriptions', 'delivery_log']) {
      expect(byTable[t], `${t} has no RLS policy`).toBeGreaterThan(0);
    }
  });
});

describe('data is not readable across users', () => {
  beforeAll(async () => {
    // Written as the table owner, bypassing RLS, to set up cross-user fixtures.
    await db.exec(`
      insert into public.notification_channels (user_id, kind, config, priority)
      values ('${USER_A}', 'telegram', '{"chat_id":"aaa"}', 10),
             ('${USER_B}', 'telegram', '{"chat_id":"bbb"}', 10);

      insert into public.delivery_log (user_id, kind, channel, local_day, status)
      values ('${USER_A}', 'digest', 'telegram', '2026-08-15', 'sent'),
             ('${USER_B}', 'digest', 'telegram', '2026-08-15', 'sent');
    `);
  });

  it('shows a user only their own channels', async () => {
    const res = await asUser(USER_A, () =>
      db.query<{ config: { chat_id: string } }>(`select config from public.notification_channels`),
    );
    expect(res.rows).toHaveLength(1);
    expect(res.rows[0].config.chat_id).toBe('aaa');
  });

  it('shows a user only their own delivery log', async () => {
    const res = await asUser(USER_B, () =>
      db.query<{ user_id: string }>(`select user_id from public.delivery_log`),
    );
    expect(res.rows).toHaveLength(1);
    expect(res.rows[0].user_id).toBe(USER_B);
  });

  it('returns nothing at all to an unauthenticated caller', async () => {
    const res = await asUser('', () => db.query(`select * from public.notification_channels`));
    expect(res.rows).toHaveLength(0);
  });

  it('refuses to let a user write a row owned by someone else', async () => {
    await expect(
      asUser(USER_A, () =>
        db.query(
          // Channels are no longer client-writable at all (0067), so this
          // uses a table the app does write.
          `insert into public.assignments (user_id, title) values ('${USER_B}', 'not mine')`,
        ),
      ),
    ).rejects.toThrow(/row-level security/i);
  });

  it('does not let the client forge a delivery log entry', async () => {
    // Only SELECT is granted by policy. Writes come from the edge function
    // under the service role, so notification history cannot be fabricated
    // from the app — which is what makes it trustworthy as a health signal.
    await expect(
      asUser(USER_A, () =>
        db.query(
          `insert into public.delivery_log (user_id, kind, local_day, status)
           values ('${USER_A}', 'digest', '2026-08-16', 'sent')`,
        ),
      ),
    ).rejects.toThrow(/row-level security/i);
  });
});

describe('digest idempotency — the scheduler is allowed to be dumb', () => {
  it('permits only one sent digest per local day', async () => {
    await db.exec(`
      insert into public.delivery_log (user_id, kind, channel, local_day, status)
      values ('${USER_A}', 'digest', 'telegram', '2026-09-01', 'sent');
    `);

    // The scheduler fires every 15 minutes and will re-enter the window. The
    // unique index is what stops that becoming four identical 07:00 pushes.
    await expect(
      db.exec(`
        insert into public.delivery_log (user_id, kind, channel, local_day, status)
        values ('${USER_A}', 'digest', 'telegram', '2026-09-01', 'sent');
      `),
    ).rejects.toThrow(/duplicate key/i);
  });

  it('still records repeated failures, so a broken pipeline is visible', async () => {
    // Failures must NOT be deduplicated — four failed attempts is the signal.
    await db.exec(`
      insert into public.delivery_log (user_id, kind, channel, local_day, status, error)
      values ('${USER_A}', 'digest', 'telegram', '2026-09-02', 'failed', 'network');
    `);
    await db.exec(`
      insert into public.delivery_log (user_id, kind, channel, local_day, status, error)
      values ('${USER_A}', 'digest', 'telegram', '2026-09-02', 'failed', 'network');
    `);

    const res = await db.query<{ n: number }>(
      `select count(*)::int as n from public.delivery_log
        where local_day = '2026-09-02' and status = 'failed'`,
    );
    expect(res.rows[0].n).toBe(2);
  });

  it('allows a test send on a day that already has a digest', async () => {
    // "Send test digest now" must work even after the morning digest landed.
    await db.exec(`
      insert into public.delivery_log (user_id, kind, channel, local_day, status)
      values ('${USER_A}', 'test', 'telegram', '2026-09-01', 'sent');
    `);
    const res = await db.query<{ n: number }>(
      `select count(*)::int as n from public.delivery_log where local_day = '2026-09-01'`,
    );
    expect(res.rows[0].n).toBe(2);
  });
});

describe('settings bootstrap and constraints', () => {
  it('creates a settings row automatically when a user signs up', async () => {
    const res = await db.query<{ n: number }>(
      `select count(*)::int as n from public.app_settings where user_id = '${USER_A}'`,
    );
    expect(res.rows[0].n).toBe(1);
  });

  it('treats an account with data as already set up', async () => {
    // 0020 added onboarded_at as null for everyone, which is right for new
    // accounts and wrong for every account that existed before it — they would
    // be shown a first run for a term they had already entered. The backfill
    // works from evidence rather than a date, because evidence survives a
    // restore, a reseed, or migrations applied in a different order.
    await db.exec(
      `insert into public.courses (user_id, name, colour_index)
       values ('${USER_B}', 'Backfill probe', 8)`,
    );
    await db.exec(
      `update public.app_settings s set onboarded_at = coalesce(s.onboarded_at, now())
        where s.onboarded_at is null
          and exists (select 1 from public.courses c where c.user_id = s.user_id)`,
    );

    const res = await db.query<{ onboarded_at: string | null }>(
      `select onboarded_at from public.app_settings where user_id = '${USER_B}'`,
    );
    expect(res.rows[0].onboarded_at).not.toBeNull();

    // Left behind, this row changed the count a later test asserts on. These
    // tests share one database, so a fixture that is not removed is a failure
    // reported somewhere else entirely.
    await db.exec(`delete from public.courses where user_id = '${USER_B}' and name = 'Backfill probe'`);
    await db.exec(`update public.app_settings set onboarded_at = null where user_id = '${USER_B}'`);
  });

  it('seeds the digest at 07:00 with no timezone assumed', async () => {
    const res = await db.query<{
      timezone: string | null;
      digest_hour: number;
      digest_minute: number;
      assignment_window_days: number;
      event_window_days: number;
    }>(`select timezone, digest_hour, digest_minute, assignment_window_days, event_window_days
          from public.app_settings where user_id = '${USER_A}'`);

    expect(res.rows[0]).toMatchObject({
      digest_hour: 7,
      digest_minute: 0,
      assignment_window_days: 7,
      event_window_days: 14,
    });

    // Null, not a city. This column used to default to America/Toronto, which
    // was correct for one account and silently placed every later signup in
    // the wrong zone — and because the value was never empty, the client's
    // "detect the browser's zone" branch could never run. Nullable is what
    // makes "nobody has chosen yet" something the schema can say.
    expect(res.rows[0].timezone).toBeNull();
  });

  it('rejects an impossible digest hour', async () => {
    await expect(
      db.exec(`update public.app_settings set digest_hour = 24 where user_id = '${USER_A}'`),
    ).rejects.toThrow(/check constraint/i);
  });

  it('cascades cleanly when a user is deleted, so export-and-leave really works', async () => {
    await db.exec(`insert into auth.users (id, email) values
      ('33333333-3333-3333-3333-333333333333', 'c@example.com')`);
    await db.exec(`insert into public.notification_channels (user_id, kind)
      values ('33333333-3333-3333-3333-333333333333', 'telegram')`);

    await db.exec(`delete from auth.users where id = '33333333-3333-3333-3333-333333333333'`);

    const res = await db.query<{ n: number }>(
      `select count(*)::int as n from public.notification_channels
        where user_id = '33333333-3333-3333-3333-333333333333'`,
    );
    expect(res.rows[0].n).toBe(0);
  });
});

describe('courses cannot be duplicated', () => {
  const U = '44444444-4444-4444-4444-000000000001';

  beforeAll(async () => {
    await db.exec(`insert into auth.users (id, email) values ('${U}', 'courses@example.com')`);
    await db.exec(
      `insert into public.courses (user_id, name, code) values ('${U}', 'Organic Chemistry', 'CHEM 233')`,
    );
  });

  it('rejects the same code twice', async () => {
    // A double-tapped "Add course" used to produce two, and from then on every
    // filter chip and syllabus match silently referred to whichever was found
    // first.
    await expect(
      db.exec(
        `insert into public.courses (user_id, name, code) values ('${U}', 'Orgo', 'CHEM 233')`,
      ),
    ).rejects.toThrow(/duplicate key/i);
  });

  it('treats codes case-insensitively', async () => {
    // "chem 233" and "CHEM 233" are the same course, and being told otherwise
    // by your own planner is absurd.
    await expect(
      db.exec(
        `insert into public.courses (user_id, name, code) values ('${U}', 'Orgo', 'chem 233')`,
      ),
    ).rejects.toThrow(/duplicate key/i);
  });

  it('ignores surrounding whitespace', async () => {
    await expect(
      db.exec(
        `insert into public.courses (user_id, name, code) values ('${U}', 'Orgo', '  CHEM 233 ')`,
      ),
    ).rejects.toThrow(/duplicate key/i);
  });

  it('rejects the same name twice, even without a code', async () => {
    await expect(
      db.exec(`insert into public.courses (user_id, name) values ('${U}', 'organic chemistry')`),
    ).rejects.toThrow(/duplicate key/i);
  });

  it('allows a different course', async () => {
    await db.exec(
      `insert into public.courses (user_id, name, code) values ('${U}', 'Linear Algebra', 'MATH 133')`,
    );
    const r = await db.query<{ n: number }>(
      `select count(*)::int as n from public.courses where user_id = '${U}'`,
    );
    expect(r.rows[0].n).toBe(2);
  });

  it('allows two courses that both have no code', async () => {
    await db.exec(`insert into public.courses (user_id, name) values ('${U}', 'Yoga')`);
    await db.exec(`insert into public.courses (user_id, name) values ('${U}', 'Reading group')`);
    const r = await db.query<{ n: number }>(
      `select count(*)::int as n from public.courses where user_id = '${U}' and code is null`,
    );
    expect(r.rows[0].n).toBe(2);
  });

  it('lets an archived course free its code for a retake', async () => {
    await db.exec(`update public.courses set archived = true where user_id = '${U}'`);
    await db.exec(
      `insert into public.courses (user_id, name, code) values ('${U}', 'Organic Chemistry', 'CHEM 233')`,
    );
    const r = await db.query<{ n: number }>(
      `select count(*)::int as n from public.courses
        where user_id = '${U}' and code = 'CHEM 233'`,
    );
    expect(r.rows[0].n).toBe(2);
  });

  it('does not collide across users', async () => {
    await db.exec(
      `insert into public.courses (user_id, name, code) values ('${USER_B}', 'Organic Chemistry', 'CHEM 233')`,
    );
    const r = await db.query<{ n: number }>(
      `select count(*)::int as n from public.courses where user_id = '${USER_B}'`,
    );
    expect(r.rows[0].n).toBe(1);
  });
});

describe('back-filling a past day does not spend a dose', () => {
  const MED = 'ffffffff-0000-0000-0000-000000000001';
  const U = '55555555-5555-5555-5555-000000000001';

  beforeAll(async () => {
    await db.exec(`insert into auth.users (id, email) values ('${U}', 'bf@example.com')`);
    await db.exec(`insert into public.checklist_items
      (id, user_id, title, tracks_doses, doses_remaining, doses_per_completion)
      values ('${MED}', '${U}', 'Adderall XR 20mg', true, 30, 1)`);
  });

  const doses = async () => {
    const r = await db.query<{ doses_remaining: number }>(
      `select doses_remaining from public.checklist_items where id = '${MED}'`,
    );
    return r.rows[0].doses_remaining;
  };

  it('spends one for today', async () => {
    await db.exec(`insert into public.checklist_completions (user_id, item_id, local_day, backfilled)
                   values ('${U}', '${MED}', '2026-08-18', false)`);
    expect(await doses()).toBe(29);
  });

  it('spends nothing for an earlier day', async () => {
    // The pill left the bottle weeks ago and is already absent from the count.
    // Deducting again would make back-filling a rough week destroy the number.
    await db.exec(`insert into public.checklist_completions (user_id, item_id, local_day, backfilled)
                   values ('${U}', '${MED}', '2026-07-29', true)`);
    expect(await doses()).toBe(29);
  });

  it('survives back-filling a whole rough week', async () => {
    for (const d of ['2026-08-05', '2026-08-06', '2026-08-07', '2026-08-08', '2026-08-09']) {
      await db.exec(`insert into public.checklist_completions (user_id, item_id, local_day, backfilled)
                     values ('${U}', '${MED}', '${d}', true)`);
    }
    expect(await doses()).toBe(29);
  });

  it('undoes a back-fill without inventing a dose', async () => {
    await db.exec(
      `delete from public.checklist_completions where item_id = '${MED}' and local_day = '2026-07-29'`,
    );
    expect(await doses()).toBe(29);
  });

  it('still returns the dose when today is unticked', async () => {
    await db.exec(
      `delete from public.checklist_completions where item_id = '${MED}' and local_day = '2026-08-18'`,
    );
    expect(await doses()).toBe(30);
  });
});

describe('the diet tracker is gone', () => {
  it('leaves no food, target, meal or weight table behind', async () => {
    // Dropped in 0033 rather than abandoned: a table nothing reads still holds
    // personal data and still reads as a feature in every review of the schema.
    const res = await db.query<{ n: number }>(
      `select count(*)::int as n from pg_tables
        where schemaname = 'public'
          and tablename in ('food_entries', 'food_items', 'saved_meals', 'macro_targets', 'bodyweight')`,
    );
    expect(res.rows[0].n).toBe(0);
  });

  it('drops the food_source type with them', async () => {
    const res = await db.query<{ n: number }>(
      `select count(*)::int as n from pg_type t join pg_namespace n on n.oid = t.typnamespace
        where n.nspname = 'public' and t.typname = 'food_source'`,
    );
    expect(res.rows[0].n).toBe(0);
  });
});

describe('subscribed calendars', () => {
  const FEED_A = 'aaaaaaaa-0000-0000-0000-00000000000a';
  const FEED_B = 'bbbbbbbb-0000-0000-0000-00000000000b';

  beforeAll(async () => {
    await db.exec(`
      insert into public.calendar_feeds (id, user_id, label, url) values
        ('${FEED_A}', '${USER_A}', 'A', 'https://calendar.google.com/calendar/ical/a/private-x/basic.ics'),
        ('${FEED_B}', '${USER_B}', 'B', 'https://calendar.google.com/calendar/ical/b/private-y/basic.ics');
    `);
  });

  it('refuses an http address, because the server fetches it', async () => {
    await expect(
      db.exec(`insert into public.calendar_feeds (user_id, label, url)
        values ('${USER_A}', 'plain', 'http://example.com/cal.ics')`),
    ).rejects.toThrow(/check constraint/i);
  });

  it('refuses the same calendar twice for one account', async () => {
    await expect(
      db.exec(`insert into public.calendar_feeds (user_id, label, url)
        values ('${USER_A}', 'again', 'https://calendar.google.com/calendar/ical/a/private-x/basic.ics')`),
    ).rejects.toThrow(/unique|duplicate/i);
  });

  it('will not let an event claim a feed that belongs to another account', async () => {
    // The cross-account case. The sync runs as the service role; if this row
    // could exist, B's next sync would read it as a stale mirror of B's feed
    // and delete it — one account's scheduled job deleting another's data.
    await expect(
      db.exec(`insert into public.events (user_id, title, starts_at, feed_id, feed_uid)
        values ('${USER_A}', 'forged', now(), '${FEED_B}', 'x')`),
    ).rejects.toThrow(/foreign key/i);
  });

  it('removes a feed\'s events with the feed, and nothing else', async () => {
    await db.exec(`
      insert into public.events (user_id, title, starts_at, feed_id, feed_uid)
        values ('${USER_A}', 'mirrored', '2026-09-15 14:00+00', '${FEED_A}', 'm1');
      insert into public.events (user_id, title, starts_at)
        values ('${USER_A}', 'hand-added', '2026-09-15 15:00+00');
    `);

    await db.exec(`delete from public.calendar_feeds where id = '${FEED_A}'`);

    const res = await db.query<{ title: string }>(
      `select title from public.events where user_id = '${USER_A}' and title in ('mirrored', 'hand-added')`,
    );
    // Unsubscribing that left the mirror behind would leave it going quietly
    // out of date; unsubscribing that took hand-added events would be worse.
    expect(res.rows.map((r) => r.title)).toEqual(['hand-added']);
  });

  it('keeps two copies of one recurring occurrence from existing', async () => {
    await db.exec(`insert into public.events (user_id, title, starts_at, feed_id, feed_uid)
      values ('${USER_B}', 'weekly', '2026-09-15 14:00+00', '${FEED_B}', 'series')`);
    await expect(
      db.exec(`insert into public.events (user_id, title, starts_at, feed_id, feed_uid)
        values ('${USER_B}', 'weekly', '2026-09-15 14:00+00', '${FEED_B}', 'series')`),
    ).rejects.toThrow(/unique|duplicate/i);
  });

  it('caps an account at ten calendars', async () => {
    // Every feed is fetched every five minutes from a shared free tier. The
    // table is writable through RLS, so the cap lives here, not in the app.
    for (let i = 0; i < 9; i++) {
      await db.exec(`insert into public.calendar_feeds (user_id, label, url)
        values ('${USER_B}', 'f${i}', 'https://example.com/feed-${i}.ics')`);
    }
    await expect(
      db.exec(`insert into public.calendar_feeds (user_id, label, url)
        values ('${USER_B}', 'eleventh', 'https://example.com/feed-x.ics')`),
    ).rejects.toThrow(/Ten calendars is the limit/);
  });
});

describe('Abood memory and the Telegram link', () => {
  it('lets an account read and forget its own facts, and nobody else\'s', async () => {
    await db.exec(`
      insert into public.memory_facts (user_id, fact) values
        ('${USER_A}', 'Works at the library on Saturday mornings.'),
        ('${USER_B}', 'Prefers studying late at night.');
    `);

    const mine = await asUser(USER_A, () => db.query<{ fact: string }>('select fact from public.memory_facts'));
    expect(mine.rows.map((r) => r.fact)).toEqual(['Works at the library on Saturday mornings.']);

    const forgotten = await asUser(USER_B, async () => {
      await db.exec(`delete from public.memory_facts where user_id = '${USER_A}'`);
      return db.query<{ n: number }>(`select count(*)::int as n from public.memory_facts`);
    });
    // B saw only its own row, so A's fact could not have been deleted by B.
    expect(forgotten.rows[0].n).toBe(1);
    const stillThere = await db.query<{ n: number }>(`select count(*)::int as n from public.memory_facts where user_id = '${USER_A}'`);
    expect(stillThere.rows[0].n).toBe(1);

    await db.exec(`delete from public.memory_facts`);
  });

  it('refuses facts written directly: memory arrives only through the chatbot', async () => {
    await expect(
      asUser(USER_A, () =>
        db.exec(`insert into public.memory_facts (user_id, fact) values ('${USER_A}', 'Planted by hand, not learned.')`),
      ),
    ).rejects.toThrow();
  });

  it('remembers a fact once, however it is cased', async () => {
    const first = await db.query<{ r: boolean }>(`select public.remember_fact('${USER_A}', 'Commutes by metro.', null, 'app') as r`);
    const again = await db.query<{ r: boolean }>(`select public.remember_fact('${USER_A}', 'commutes BY metro.', null, 'telegram') as r`);
    expect(first.rows[0].r).toBe(true);
    expect(again.rows[0].r).toBe(false);
    await db.exec(`delete from public.memory_facts`);
  });

  it('lets an account make a link code for itself only, and read none', async () => {
    await expect(
      asUser(USER_A, () =>
        db.exec(`insert into public.telegram_link_codes (code, user_id) values ('aaaaaaaaaaaaaaaaaaaa', '${USER_B}')`),
      ),
    ).rejects.toThrow();

    const seen = await asUser(USER_A, async () => {
      await db.exec(`insert into public.telegram_link_codes (code, user_id) values ('bbbbbbbbbbbbbbbbbbbb', '${USER_A}')`);
      return db.query('select * from public.telegram_link_codes');
    });
    // Codes are redeemed by the webhook alone; not even their maker reads them back.
    expect(seen.rows).toHaveLength(0);
  });
});


describe('privileged functions', () => {
  it('lets nobody run a SECURITY DEFINER function without signing in', async () => {
    // The class behind the audit's C4: Supabase grants EXECUTE on every new
    // public function to anon, and a definer function runs with the owner's
    // rights. Each one must be revoked from anon explicitly.
    const res = await db.query<{ proname: string }>(
      `select p.proname from pg_proc p
        where p.pronamespace = 'public'::regnamespace
          and p.prosecdef
          and has_function_privilege('anon', p.oid, 'execute')`,
    );
    expect(res.rows.map((r) => r.proname)).toEqual([]);
  });

  it('never lets a signed-in caller name the account a definer function acts on', async () => {
    // A definer function the app can call must take its account from
    // auth.uid(). One that accepts a uuid lets any account act on any other.
    const res = await db.query<{ proname: string }>(
      `select p.proname from pg_proc p
        where p.pronamespace = 'public'::regnamespace
          and p.prosecdef
          and has_function_privilege('authenticated', p.oid, 'execute')
          and 'uuid'::regtype = any (p.proargtypes::regtype[])`,
    );
    expect(res.rows.map((r) => r.proname)).toEqual([]);
  });

  it('issues a calendar token for the caller and nobody else', async () => {
    const tokenA = await asUser(USER_A, async () => {
      const r = await db.query<{ t: string }>(`select public.ensure_ics_token() as t`);
      return r.rows[0].t;
    });
    expect(tokenA.length).toBeGreaterThan(20);
    await db.exec(`update public.app_settings set ics_token = '${tokenA}' where user_id = '${USER_A}'`);

    const res = await db.query<{ user_id: string; ics_token: string | null }>(
      `select user_id, ics_token from public.app_settings order by user_id`,
    );
    const byUser = Object.fromEntries(res.rows.map((r) => [r.user_id, r.ics_token]));
    expect(byUser[USER_A]).toBe(tokenA);
    expect(byUser[USER_B] ?? null).toBeNull();
  });

  it('refuses a calendar token to an unauthenticated caller', async () => {
    await expect(asUser('', () => db.query(`select public.ensure_ics_token()`))).rejects.toThrow(/not authenticated/);
  });
});

describe('API keys are write-only', () => {
  it('hides the key columns from the account while every other column stays readable', async () => {
    await db.exec(`update public.app_settings set gemini_api_key = 'AIza-secret' where user_id = '${USER_A}'`);

    await expect(
      asUser(USER_A, () => db.query(`select gemini_api_key from public.app_settings`)),
    ).rejects.toThrow(/permission denied/);
    await expect(
      asUser(USER_A, () => db.query(`select groq_api_key from public.app_settings`)),
    ).rejects.toThrow(/permission denied/);

    // Every other column must still be selectable, or a new column added
    // without a grant would break the app quietly. This is that check.
    const cols = await db.query<{ column_name: string }>(
      `select column_name from information_schema.columns
        where table_schema = 'public' and table_name = 'app_settings'
          and column_name not in ('gemini_api_key', 'groq_api_key')`,
    );
    const list = cols.rows.map((c) => c.column_name).join(', ');
    const rows = await asUser(USER_A, () => db.query(`select ${list} from public.app_settings`));
    expect(rows.rows).toHaveLength(1);
  });

  it('still lets the account set and clear its own key', async () => {
    await asUser(USER_A, async () => {
      await db.exec(`update public.app_settings set groq_api_key = 'gsk_new' where user_id = '${USER_A}'`);
      const r = await db.query<{ gemini: boolean; groq: boolean }>(`select * from public.own_key_status()`);
      expect(r.rows[0]).toEqual({ gemini: true, groq: true });
    });
  });
});

describe('the iMessage bridge belongs to one account', () => {
  it('issues a bridge key and stores only its hash', async () => {
    // asUser rolls back, so the check runs inside the same transaction, as
    // the table owner, after the key was issued as the account.
    const result = await asUser(USER_A, async () => {
      const r = await db.query<{ t: string }>(`select public.issue_bridge_token() as t`);
      const token = r.rows[0].t;
      await db.exec('reset role');
      const stored = await db.query<{ ok: boolean }>(
        `select token_hash = encode(sha256(convert_to('${token}', 'UTF8')), 'hex') as ok
           from public.imessage_bridges where user_id = '${USER_A}'`,
      );
      return { token, ok: stored.rows[0]?.ok };
    });
    expect(result.token).toMatch(/^[0-9a-f]{64}$/);
    expect(result.ok).toBe(true);
  });

  it('shows a bridge to its owner alone, and never its hash', async () => {
    await db.exec(
      `insert into public.imessage_bridges (user_id, token_hash, address)
       values ('${USER_A}', 'hash-a', 'abood@example.com')`,
    );

    const seenByB = await asUser(USER_B, () => db.query(`select address from public.imessage_bridges`));
    expect(seenByB.rows).toHaveLength(0);

    const seenByA = await asUser(USER_A, () =>
      db.query<{ address: string }>(`select address from public.imessage_bridges`),
    );
    expect(seenByA.rows[0].address).toBe('abood@example.com');

    await expect(
      asUser(USER_A, () => db.query(`select token_hash from public.imessage_bridges`)),
    ).rejects.toThrow(/permission denied/);
  });

  it('does not let an account write a bridge row directly', async () => {
    await expect(
      asUser(USER_B, () =>
        db.exec(`insert into public.imessage_bridges (user_id, address) values ('${USER_B}', 'x@example.com')`),
      ),
    ).rejects.toThrow(/permission denied/);
  });
});

describe('exam weights', () => {
  it('lets an exam carry a weight and a mark, within the same rules as work', async () => {
    await db.exec(
      `insert into public.events (user_id, title, kind, starts_at, weight_percent, grade_percent)
       values ('${USER_A}', 'Midterm', 'exam', now(), 25, 0)`,
    );
    await expect(
      db.exec(`insert into public.events (user_id, title, kind, starts_at, weight_percent)
               values ('${USER_A}', 'Bad', 'exam', now(), 0)`),
    ).rejects.toThrow(/events_weight_percent_range/);
    await expect(
      db.exec(`insert into public.events (user_id, title, kind, starts_at, grade_percent)
               values ('${USER_A}', 'Bad', 'exam', now(), 101)`),
    ).rejects.toThrow(/events_grade_percent_range/);
    await db.exec(`delete from public.events where title = 'Midterm'`);
  });
});

describe('classes typed by hand', () => {
  const CLASS_A = 'cccccccc-0000-0000-0000-00000000000a';
  /** A Tue/Thu lecture as the app sends it. */
  const lecture = (over: Record<string, unknown> = {}) => ({
    id: CLASS_A,
    course_id: null,
    title: 'COEN 231 Lecture',
    weekdays: [2, 4],
    start_time: '10:15',
    end_time: '11:30',
    location: 'H-937',
    first_day: '2026-10-27',
    last_day: '2026-11-05',
    skip_days: [],
    ...over,
  });
  // 27 and 29 Oct in EDT, 3 and 5 Nov in EST: the same 10:15 across the change.
  const sessions = [
    { starts_at: '2026-10-27T14:15:00Z', ends_at: '2026-10-27T15:30:00Z' },
    { starts_at: '2026-10-29T14:15:00Z', ends_at: '2026-10-29T15:30:00Z' },
    { starts_at: '2026-11-03T15:15:00Z', ends_at: '2026-11-03T16:30:00Z' },
    { starts_at: '2026-11-05T15:15:00Z', ends_at: '2026-11-05T16:30:00Z' },
  ];
  const save = (cls: object, insert: object[], update: object[] = [], remove: string[] = []) =>
    db.query<{ n: number }>(`select public.save_class($1::jsonb, $2::jsonb, $3::jsonb, $4::uuid[]) as n`, [
      JSON.stringify(cls),
      JSON.stringify(insert),
      JSON.stringify(update),
      remove,
    ]);
  const ids = async () =>
    (await db.query<{ id: string; starts_at: string }>(
      `select id, starts_at from public.events where series_id = '${CLASS_A}' order by starts_at`,
    )).rows;

  it('accepts class as a kind of event', async () => {
    await db.exec(`insert into public.events (user_id, title, kind, starts_at) values ('${USER_A}', 'Typed', 'class', now())`);
    await db.exec(`delete from public.events where title = 'Typed'`);
  });

  it('writes a class and its sessions in one call, as the caller', async () => {
    await asUser(USER_A, async () => {
      expect((await save(lecture(), sessions)).rows[0].n).toBe(4);
      const rows = await db.query<{ kind: string; title: string; location: string; user_id: string }>(
        `select kind, title, location, user_id from public.events where series_id = '${CLASS_A}'`,
      );
      expect(rows.rows).toHaveLength(4);
      // Title and room come from the class, so a session cannot disagree with it.
      expect(rows.rows.every((r) => r.kind === 'class' && r.title === 'COEN 231 Lecture' && r.location === 'H-937' && r.user_id === USER_A)).toBe(true);
    });
  });

  it('moves, removes and renames in place, or does nothing at all', async () => {
    await asUser(USER_A, async () => {
      await save(lecture(), sessions);
      const before = await ids();

      // Later sessions to 10:30 and a new room; the last one removed.
      const moved = before.slice(2, 3).map((r) => ({ id: r.id, starts_at: '2026-11-03T15:30:00Z', ends_at: '2026-11-03T16:45:00Z' }));
      expect((await save(lecture({ location: 'MB 2.130' }), [], moved, [before[3].id])).rows[0].n).toBe(2);
      const after = await db.query<{ id: string; location: string; starts_at: Date }>(
        `select id, location, starts_at from public.events where series_id = '${CLASS_A}' order by starts_at`,
      );
      expect(after.rows).toHaveLength(3);
      expect(after.rows[2].id).toBe(before[2].id);
      expect(new Date(after.rows[2].starts_at).toISOString()).toBe('2026-11-03T15:30:00.000Z');
      expect(after.rows[2].location).toBe('MB 2.130');

      // A plan made before another device removed a session is refused whole.
      await db.exec('savepoint stale');
      await expect(
        save(lecture({ title: 'Renamed' }), sessions.slice(0, 1), [], [before[3].id]),
      ).rejects.toThrow(/changed somewhere else/);
      await db.exec('rollback to savepoint stale');
      const still = await db.query<{ title: string }>(`select title from public.class_series where id = '${CLASS_A}'`);
      expect(still.rows[0].title).toBe('COEN 231 Lecture');
      expect(await ids()).toHaveLength(3);
    });
  });

  it('refuses a class whose end is not after its start, or with no days', async () => {
    await asUser(USER_A, async () => {
      await db.exec('savepoint a');
      await expect(save(lecture({ end_time: '10:00' }), [])).rejects.toThrow(/class_series_order/);
      await db.exec('rollback to savepoint a');
      await expect(save(lecture({ weekdays: [] }), [])).rejects.toThrow(/check constraint/);
    });
    await asUser(USER_A, async () => {
      await expect(save(lecture({ weekdays: [8] }), [])).rejects.toThrow(/check constraint/);
    });
  });

  it('keeps one account out of another\'s class', async () => {
    await db.exec(`
      insert into public.class_series (id, user_id, title, weekdays, start_time, end_time, first_day, last_day)
      values ('${CLASS_A}', '${USER_A}', 'COEN 231 Lecture', '{2,4}', '10:15', '11:30', '2026-10-27', '2026-11-05')`);
    try {
      // B cannot see it, cannot overwrite it through save_class, and cannot
      // attach an event of its own to it.
      await asUser(USER_B, async () => {
        expect((await db.query(`select 1 from public.class_series`)).rows).toHaveLength(0);
        await db.exec('savepoint b');
        await expect(save(lecture({ title: 'Hijacked' }), [])).rejects.toThrow(/row-level security/);
        await db.exec('rollback to savepoint b');
        await expect(
          db.exec(`insert into public.events (user_id, title, starts_at, series_id) values ('${USER_B}', 'forged', now(), '${CLASS_A}')`),
        ).rejects.toThrow(/foreign key/);
      });
    } finally {
      await db.exec(`delete from public.class_series where id = '${CLASS_A}'`);
    }
  });

  it('deletes the class and the sessions asked for, and keeps the rest unlinked', async () => {
    await asUser(USER_A, async () => {
      await save(lecture(), sessions);
      const rows = await ids();
      // The two still to come are removed; the two that happened stay.
      expect((await db.query<{ n: number }>(`select public.delete_class($1, $2::uuid[]) as n`, [CLASS_A, rows.slice(2).map((r) => r.id)])).rows[0].n).toBe(2);
      expect((await db.query(`select 1 from public.class_series where id = '${CLASS_A}'`)).rows).toHaveLength(0);
      const kept = await db.query<{ series_id: string | null }>(
        `select series_id from public.events where id = any($1::uuid[])`,
        [rows.slice(0, 2).map((r) => r.id)],
      );
      expect(kept.rows).toEqual([{ series_id: null }, { series_id: null }]);
    });
  });

  it('is not offered to anyone signed out', async () => {
    const res = await db.query<{ save: boolean; del: boolean }>(
      `select has_function_privilege('anon', 'public.save_class(jsonb, jsonb, jsonb, uuid[])', 'execute') as save,
              has_function_privilege('anon', 'public.delete_class(uuid, uuid[])', 'execute') as del`,
    );
    expect(res.rows[0]).toEqual({ save: false, del: false });
  });

  it('keeps a session from claiming both a feed and a class', async () => {
    const r = await db.query<{ def: string }>(
      `select pg_get_constraintdef(oid) as def from pg_constraint where conname = 'events_one_origin'`,
    );
    expect(r.rows[0].def).toMatch(/series_id IS NULL\) OR \(feed_id IS NULL/);
  });
});

describe('the AI budget reserves a slot in one step (0045)', () => {
  const U1 = '77777777-7777-7777-7777-000000000001';
  const U2 = '77777777-7777-7777-7777-000000000002';
  const day = '2026-10-23';

  beforeAll(async () => {
    await db.exec(`insert into auth.users (id, email) values ('${U1}', 'ai1@example.com'), ('${U2}', 'ai2@example.com')`);
  });

  const reserve = async (u: string, kind: string, limit: number, global: number | null = null) =>
    (await db.query<{ n: number }>(`select public.reserve_ai_use($1, $2, $3, $4, $5) as n`, [u, day, kind, limit, global])).rows[0].n;

  it('hands out exactly the limit and then refuses, however many ask', async () => {
    const results: number[] = [];
    for (let i = 0; i < 8; i++) results.push(await reserve(U1, 'chat', 5));
    expect(results).toEqual([1, 2, 3, 4, 5, -1, -1, -1]);
    const stored = await db.query<{ count: number }>(`select count from public.ai_usage where user_id = '${U1}' and kind = 'chat'`);
    // Refusals are not counted: hitting the wall costs nothing.
    expect(stored.rows[0].count).toBe(5);
  });

  it('gives a slot back and never goes below zero', async () => {
    await db.exec(`select public.release_ai_use('${U1}', '${day}', 'chat')`);
    expect(await reserve(U1, 'chat', 5)).toBe(5);
    for (let i = 0; i < 8; i++) await db.exec(`select public.release_ai_use('${U1}', '${day}', 'summary')`);
    const none = await db.query(`select 1 from public.ai_usage where user_id = '${U1}' and kind = 'summary' and count < 0`);
    expect(none.rows).toHaveLength(0);
  });

  it('refuses outright when the limit is zero', async () => {
    expect(await reserve(U2, 'embed', 0)).toBe(-1);
  });

  it('stops everyone at the shared ceiling and says so differently', async () => {
    // One account has used 3 of a shared ceiling of 4 today.
    for (let i = 0; i < 3; i++) await reserve(U1, 'guide', 10, 4);
    expect(await reserve(U2, 'guide', 10, 4)).toBe(1);
    // The ceiling is now reached: the next account is refused with -2, not -1.
    expect(await reserve(U1, 'guide', 10, 4)).toBe(-2);
    expect(await reserve(U2, 'guide', 10, 4)).toBe(-2);
  });

  it('is not callable by a signed-in user or by anyone signed out', async () => {
    const r = await db.query<{ a: boolean; b: boolean; c: boolean }>(
      `select has_function_privilege('authenticated', 'public.reserve_ai_use(uuid, text, text, integer, integer, integer, text[])', 'execute') as a,
              has_function_privilege('anon', 'public.reserve_ai_use(uuid, text, text, integer, integer, integer, text[])', 'execute') as b,
              has_function_privilege('authenticated', 'public.release_ai_use(uuid, text, text)', 'execute') as c`,
    );
    expect(r.rows[0]).toEqual({ a: false, b: false, c: false });
  });
});

describe('an account has one daily total across kinds (0063)', () => {
  const U = '77777777-7777-7777-7777-000000000003';
  const OTHER = '77777777-7777-7777-7777-000000000004';
  const day = '2026-12-17';
  const KINDS = ['chat', 'summary', 'lesson'];

  beforeAll(async () => {
    await db.exec(`insert into auth.users (id, email) values ('${U}', 'total@example.com'), ('${OTHER}', 'total2@example.com')`);
  });

  const reserve = async (u: string, kind: string, total: number | null) =>
    (
      await db.query<{ n: number }>(
        `select public.reserve_ai_use($1, $2, $3, 10, null, $4::integer, array[${KINDS.map((k) => `'${k}'`).join(', ')}]) as n`,
        [u, day, kind, total],
      )
    ).rows[0].n;

  it('stops at the total even when each kind is under its own limit', async () => {
    const got = [await reserve(U, 'chat', 4), await reserve(U, 'summary', 4), await reserve(U, 'lesson', 4), await reserve(U, 'chat', 4)];
    expect(got).toEqual([1, 1, 1, 2]);
    // Four calls of three kinds have spent a total of four: the next is -3, not -1.
    expect(await reserve(U, 'summary', 4)).toBe(-3);
    const stored = await db.query<{ n: number }>(`select sum(count)::int as n from public.ai_usage where user_id = '${U}' and local_day = '${day}'`);
    expect(stored.rows[0].n).toBe(4);
  });

  it('leaves kinds outside the total alone, and other accounts too', async () => {
    expect(await reserve(U, 'embed', 4)).toBe(1);
    expect(await reserve(OTHER, 'chat', 4)).toBe(1);
  });

  it('works as before when no total is given', async () => {
    expect(await reserve(U, 'chat', null)).toBe(3);
  });
});

describe('attached files are held to their owner (0046)', () => {
  const U = '88888888-8888-8888-8888-000000000001';
  const W = '88888888-8888-8888-8888-0000000000a1';
  const OTHER = '99999999-9999-9999-9999-000000000001';

  beforeAll(async () => {
    await db.exec(`insert into auth.users (id, email) values ('${U}', 'files@example.com')`);
    await db.exec(`insert into public.assignments (id, user_id, title) values ('${W}', '${U}', 'Lab')`);
  });

  const add = (path: string) =>
    db.exec(`insert into public.assignment_files (user_id, assignment_id, name, path, size_bytes) values ('${U}', '${W}', 'Brief', '${path}', 100)`);

  it('refuses a path that is not the owner’s own folder', async () => {
    // Another account's object, which the guide function would otherwise read
    // with the service role and summarise for this one.
    await expect(add(`${OTHER}/${W}/stolen.pdf`)).rejects.toThrow(/assignment_files_path_owned/);
    await expect(add(`${U}/${OTHER}/elsewhere.pdf`)).rejects.toThrow(/assignment_files_path_owned/);
  });

  it('accepts the path the app writes, and holds the limit of three', async () => {
    await add(`${U}/${W}/one.pdf`);
    await add(`${U}/${W}/two.pdf`);
    await add(`${U}/${W}/three.pdf`);
    await expect(add(`${U}/${W}/four.pdf`)).rejects.toThrow(/three files/i);
  });
});

describe('sharing Abood with a connected app (0054)', () => {
  it('refuses memory and texts while the switch is off, and takes them once it is on', async () => {
    await expect(asUser(USER_A, () => db.query(`select public.connector_remember('Ran a first 10k on Sunday.')`))).rejects.toThrow(/off/);
    await expect(asUser(USER_A, () => db.query(`select public.connector_text_me(array['yo'], 'telegram')`))).rejects.toThrow(/off/);
    await asUser(USER_A, async () => {
      await db.exec(`update public.app_settings set share_abood = true where user_id = '${USER_A}'`);
      const r = await db.query<{ kept: boolean }>(`select public.connector_remember('Ran a first 10k on Sunday.') as kept`);
      expect(r.rows[0].kept).toBe(true);
      await db.exec(`select public.connector_text_me(array['yo', 'it worked'], 'telegram')`);
      const f = await db.query<{ source: string }>(`select source from public.memory_facts where user_id = '${USER_A}' and fact like 'Ran a first 10k%'`);
      expect(f.rows[0].source).toBe('claude');
      const m = await db.query<{ content: string }>(`select content from public.chat_messages where user_id = '${USER_A}' and via = 'telegram' order by created_at desc limit 1`);
      expect(m.rows[0].content).toBe('yo\n\nit worked');
    });
  });
});

describe('a Telegram chat is linked only by a code (0067)', () => {
  it('does not let an account write its own Telegram routing', async () => {
    await expect(
      asUser(USER_A, () =>
        db.query(
          `insert into public.notification_channels (user_id, kind, config)
           values ('${USER_A}', 'telegram', '{"chat_id":"555"}')`,
        ),
      ),
    ).rejects.toThrow();
  });

  it('does not let an account repoint a channel it already has', async () => {
    await db.exec(
      `insert into public.notification_channels (user_id, kind, config) values ('${USER_A}', 'telegram', '{"chat_id":"601"}')`,
    );
    await expect(
      asUser(USER_A, () =>
        db.query(`update public.notification_channels set config = '{"chat_id":"602"}' where user_id = '${USER_A}'`),
      ),
    ).rejects.toThrow();
    await db.exec(`delete from public.notification_channels where user_id = '${USER_A}'`);
  });

  it('still lets an account read and remove its own channel', async () => {
    await db.exec(
      `insert into public.notification_channels (user_id, kind, config) values ('${USER_A}', 'telegram', '{"chat_id":"701"}')`,
    );
    const read = await asUser(USER_A, () => db.query(`select 1 from public.notification_channels where user_id = '${USER_A}'`));
    expect(read.rows.length).toBe(1);
    const gone = await asUser(USER_A, async () => {
      await db.query(`delete from public.notification_channels where user_id = '${USER_A}'`);
      return db.query(`select 1 from public.notification_channels where user_id = '${USER_A}'`);
    });
    expect(gone.rows.length).toBe(0);
    await db.exec(`delete from public.notification_channels where user_id = '${USER_A}'`);
  });

  it('links one chat to one account at most', async () => {
    await db.exec(
      `insert into public.notification_channels (user_id, kind, config) values ('${USER_A}', 'telegram', '{"chat_id":"801"}')`,
    );
    await expect(
      db.query(
        `insert into public.notification_channels (user_id, kind, config) values ('${USER_B}', 'telegram', '{"chat_id":"801"}')`,
      ),
    ).rejects.toThrow(/duplicate key|unique/);
    await db.exec(`delete from public.notification_channels where config->>'chat_id' = '801'`);
  });
});

describe('turning push on opens a channel to deliver to (0068)', () => {
  const channels = async (user: string) =>
    (
      await db.query<{ priority: number; enabled: boolean; failed_at: string | null }>(
        `select priority, enabled, failed_at from public.notification_channels where user_id = '${user}' and kind = 'webpush'`,
      )
    ).rows;
  const device = (user: string, n: number) =>
    `insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values ('${user}', 'https://push.test/${n}', 'k', 'a')
     on conflict (user_id, endpoint) do update set auth = excluded.auth`;
  const clear = () =>
    db.exec(`delete from public.push_subscriptions; delete from public.notification_channels where kind = 'webpush'`);

  it('gives a signed-in account one channel, however many devices it adds', async () => {
    await asUser(USER_A, async () => {
      await db.query(device(USER_A, 1));
      await db.query(device(USER_A, 1));
      await db.query(device(USER_A, 2));
      expect(await channels(USER_A)).toEqual([{ priority: 10, enabled: true, failed_at: null }]);
    });
  });

  it('cannot be used to open a channel for someone else', async () => {
    await expect(asUser(USER_A, () => db.query(device(USER_B, 3)))).rejects.toThrow(/row-level security/);
    expect(await channels(USER_B)).toHaveLength(0);
  });

  it('revives a channel retired when every device had expired', async () => {
    try {
      await db.exec(device(USER_A, 4));
      await db.exec(`
        delete from public.push_subscriptions where user_id = '${USER_A}';
        update public.notification_channels set failed_at = now(), failure_reason = 'gone' where user_id = '${USER_A}' and kind = 'webpush';
      `);
      await db.exec(device(USER_A, 5));
      expect(await channels(USER_A)).toEqual([{ priority: 10, enabled: true, failed_at: null }]);
    } finally {
      await clear();
    }
  });

  it('fills in the channel for an account that turned push on before this', async () => {
    try {
      await db.exec(device(USER_A, 6));
      await db.exec(`delete from public.notification_channels where kind = 'webpush'`);
      await db.exec(readFileSync(join(migrationsDir, '0068_push_creates_its_channel.sql'), 'utf8'));
      expect(await channels(USER_A)).toHaveLength(1);
      expect(await channels(USER_B)).toHaveLength(0);
    } finally {
      await clear();
    }
  });
});

describe('a connected app\'s token is held to the consent page (0061)', () => {
  it('cannot delete the account, though the app itself can', async () => {
    await expect(asApp(USER_A, () => db.query(`select public.delete_own_account()`))).rejects.toThrow(/connected app/);
    // Rolled back by asUser, so the account is still there for later tests.
    await asUser(USER_A, async () => {
      await db.query(`select public.delete_own_account()`);
      expect((await db.query(`select 1 from public.app_settings`)).rows).toHaveLength(0);
    });
  });

  it('reads Abood\'s memory and conversation only while sharing is on', async () => {
    await db.exec(`
      insert into public.memory_facts (user_id, fact, source) values ('${USER_A}', 'Has a cat called Miso.', 'app');
      insert into public.chat_messages (user_id, role, content) values ('${USER_A}', 'user', 'hey');
    `);
    try {
      await asApp(USER_A, async () => {
        expect((await db.query(`select 1 from public.memory_facts`)).rows).toHaveLength(0);
        expect((await db.query(`select 1 from public.chat_messages`)).rows).toHaveLength(0);
      });
      await asUser(USER_A, async () => {
        expect((await db.query(`select 1 from public.memory_facts`)).rows.length).toBeGreaterThan(0);
        expect((await db.query(`select 1 from public.chat_messages`)).rows.length).toBeGreaterThan(0);
      });
      await db.exec(`update public.app_settings set share_abood = true where user_id = '${USER_A}'`);
      await asApp(USER_A, async () => {
        expect((await db.query(`select 1 from public.memory_facts`)).rows.length).toBeGreaterThan(0);
        expect((await db.query(`select 1 from public.chat_messages`)).rows.length).toBeGreaterThan(0);
      });
    } finally {
      await db.exec(`
        update public.app_settings set share_abood = false where user_id = '${USER_A}';
        delete from public.memory_facts where user_id = '${USER_A}';
        delete from public.chat_messages where user_id = '${USER_A}';
      `);
    }
  });

  it('cannot switch sharing on, or touch keys, but can still change the plan', async () => {
    await expect(asApp(USER_A, () => db.query(`update public.app_settings set share_abood = true where user_id = '${USER_A}'`))).rejects.toThrow(/cannot change/);
    await expect(asApp(USER_A, () => db.query(`update public.app_settings set gemini_api_key = 'x' where user_id = '${USER_A}'`))).rejects.toThrow(/cannot change/);
    await asApp(USER_A, () => db.query(`update public.app_settings set digest_hour = 7 where user_id = '${USER_A}'`));
    await asUser(USER_A, () => db.query(`update public.app_settings set share_abood = true where user_id = '${USER_A}'`));
  });

  it('cannot write a chat row, or forget a memory', async () => {
    await expect(asApp(USER_A, () => db.query(`insert into public.chat_messages (user_id, role, content) values ('${USER_A}', 'assistant', 'yes?')`))).rejects.toThrow(/row-level security/);
    await db.exec(`insert into public.memory_facts (user_id, fact, source) values ('${USER_A}', 'Plays the cello badly.', 'app')`);
    try {
      await db.exec(`update public.app_settings set share_abood = true where user_id = '${USER_A}'`);
      await asApp(USER_A, async () => {
        await db.query(`delete from public.memory_facts where user_id = '${USER_A}'`);
        expect((await db.query(`select 1 from public.memory_facts`)).rows).toHaveLength(1);
      });
    } finally {
      await db.exec(`
        update public.app_settings set share_abood = false where user_id = '${USER_A}';
        delete from public.memory_facts where user_id = '${USER_A}';
      `);
    }
  });

  it('cannot open a new door to Abood or a new place for the digest', async () => {
    await expect(asApp(USER_A, () => db.query(`insert into public.telegram_link_codes (code, user_id) values ('abcdefghijklmnopqrst', '${USER_A}')`))).rejects.toThrow(/row-level security/);
    // Refused to every client since 0067, connected app or not.
    await expect(asApp(USER_A, () => db.query(`insert into public.notification_channels (user_id, kind, config) values ('${USER_A}', 'telegram', '{"chat_id":"1"}')`))).rejects.toThrow(/row-level security|permission denied/);
    await expect(asApp(USER_A, () => db.query(`select public.issue_bridge_token()`))).rejects.toThrow(/connected app/);
    await expect(asApp(USER_A, () => db.query(`select public.issue_share_token()`))).rejects.toThrow(/connected app/);
    // The app's own session still makes each of them.
    await asUser(USER_A, async () => {
      await db.query(`insert into public.telegram_link_codes (code, user_id) values ('abcdefghijklmnopqrst', '${USER_A}')`);
      await db.query(`select public.issue_bridge_token()`);
    });
  });
});

describe('a connected app cannot delete planner items or write its own undo log (0064)', () => {
  const WORK = 'aaaaaaaa-0064-4000-8000-000000000001';
  const ITEM = 'aaaaaaaa-0064-4000-8000-000000000002';

  it('cannot delete work, events, courses or the checklist, though the app itself can', async () => {
    await db.exec(`
      insert into public.assignments (id, user_id, title) values ('${WORK}', '${USER_A}', 'Lab 6 report');
      insert into public.events (user_id, title, kind, starts_at) values ('${USER_A}', 'Midterm', 'exam', now());
      insert into public.courses (user_id, name) values ('${USER_A}', 'Circuits');
      insert into public.checklist_items (id, user_id, title) values ('${ITEM}', '${USER_A}', 'Pack calculator');
      insert into public.goals (user_id, title, target) values ('${USER_A}', 'Finish the term', 4);
    `);
    try {
      await asApp(USER_A, async () => {
        for (const t of ['assignments', 'events', 'courses', 'checklist_items', 'goals']) {
          await db.query(`delete from public.${t} where user_id = '${USER_A}'`);
          expect((await db.query(`select 1 from public.${t}`)).rows.length, t).toBeGreaterThan(0);
        }
        // Writes other than deletes are untouched: the consent page offers them.
        await db.query(`update public.assignments set title = 'Lab 6' where id = '${WORK}'`);
        await db.query(`insert into public.assignments (user_id, title) values ('${USER_A}', 'From an app')`);
      });
      await asUser(USER_A, async () => {
        await db.query(`delete from public.assignments where id = '${WORK}'`);
        expect((await db.query(`select 1 from public.assignments where id = '${WORK}'`)).rows).toHaveLength(0);
      });
    } finally {
      await db.exec(`
        delete from public.assignments where user_id = '${USER_A}';
        delete from public.events where user_id = '${USER_A}';
        delete from public.courses where user_id = '${USER_A}';
        delete from public.checklist_items where user_id = '${USER_A}';
        delete from public.goals where user_id = '${USER_A}';
      `);
    }
  });

  it('can still untick the checklist', async () => {
    await db.exec(`
      insert into public.checklist_items (id, user_id, title) values ('${ITEM}', '${USER_A}', 'Pack calculator');
      insert into public.checklist_completions (user_id, item_id, local_day) values ('${USER_A}', '${ITEM}', '2026-12-22');
    `);
    try {
      await asApp(USER_A, async () => {
        await db.query(`delete from public.checklist_completions where item_id = '${ITEM}'`);
        expect((await db.query(`select 1 from public.checklist_completions where item_id = '${ITEM}'`)).rows).toHaveLength(0);
      });
    } finally {
      await db.exec(`delete from public.checklist_items where id = '${ITEM}'`);
    }
  });

  it('cannot write or rewrite connector_changes, so it cannot forge an undo', async () => {
    const forge = `insert into public.connector_changes (user_id, tool, target_table, target_id, summary)
                   values ('${USER_A}', 'add_work', 'assignments', '${WORK}', 'Added “Lab 6 report”')`;
    await expect(asApp(USER_A, () => db.query(forge))).rejects.toThrow(/row-level security/);
    await db.exec(`insert into public.connector_changes (id, user_id, client_id, tool, target_table, target_id, summary)
                   values ('aaaaaaaa-0064-4000-8000-000000000003', '${USER_A}', 'claude-test', 'set_work_done', 'assignments', '${WORK}', 'Finished it')`);
    try {
      await asApp(USER_A, async () => {
        await db.query(`update public.connector_changes set target_id = gen_random_uuid() where user_id = '${USER_A}'`);
        const { rows } = await db.query<{ target_id: string }>(`select target_id from public.connector_changes where user_id = '${USER_A}'`);
        expect(rows).toEqual([{ target_id: WORK }]);
      });
      // The app's own session still records and undoes.
      await asUser(USER_A, async () => {
        await db.query(forge);
        await db.query(`update public.connector_changes set undone_at = now() where user_id = '${USER_A}'`);
      });
    } finally {
      await db.exec(`delete from public.connector_changes where user_id = '${USER_A}'`);
    }
  });
});

describe('the security advisor\'s findings (0065)', () => {
  it('pins the search path of every trigger function it flagged', async () => {
    const { rows } = await db.query<{ proname: string; config: string | null }>(`
      select proname, array_to_string(proconfig, ',') as config from pg_proc
       where pronamespace = 'public'::regnamespace
         and proname in ('touch_updated_at', 'return_doses', 'take_doses', 'limit_assignment_files')
       order by proname`);
    expect(rows).toEqual([
      { proname: 'limit_assignment_files', config: 'search_path=public' },
      { proname: 'return_doses', config: 'search_path=public' },
      { proname: 'take_doses', config: 'search_path=public' },
      { proname: 'touch_updated_at', config: 'search_path=public' },
    ]);
  });

  it('keeps the touched triggers working', async () => {
    await db.exec(`insert into public.assignments (user_id, title) values ('${USER_A}', 'advisor check')`);
    await db.exec(`update public.assignments set title = 'advisor check 2' where user_id = '${USER_A}'`);
    await db.exec(`delete from public.assignments where user_id = '${USER_A}'`);
  });
});

describe('one study block per piece of work per start time (0066)', () => {
  it('skips a second copy of the same block, as a replan racing another does', async () => {
    const WORK = 'aaaaaaaa-0066-4000-8000-000000000001';
    await db.exec(`insert into public.assignments (id, user_id, title) values ('${WORK}', '${USER_A}', 'Lab 7 report')`);
    try {
      const add = `insert into public.planned_blocks (user_id, assignment_id, starts_at, minutes)
                   values ('${USER_A}', '${WORK}', '2026-12-23T15:00:00Z', 60)
                   on conflict (user_id, assignment_id, starts_at) do nothing`;
      await db.exec(add);
      await db.exec(add);
      expect((await db.query(`select 1 from public.planned_blocks where assignment_id = '${WORK}'`)).rows).toHaveLength(1);
      await expect(
        db.exec(`insert into public.planned_blocks (user_id, assignment_id, starts_at, minutes) values ('${USER_A}', '${WORK}', '2026-12-23T15:00:00Z', 30)`),
      ).rejects.toThrow(/planned_blocks_once/);
    } finally {
      await db.exec(`delete from public.assignments where id = '${WORK}'`);
    }
  });
});
