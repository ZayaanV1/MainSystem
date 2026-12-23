-- =============================================================================
-- 0065_advisor_fixes.sql — what Supabase's security advisor flagged on the
-- live project on 22 Dec 2026, where a migration can fix it.
--
-- 1. Four trigger functions run with whatever search_path the caller has. A
--    caller who could create objects in a schema earlier on that path could
--    make the trigger resolve a name to their object. Pinned to public, where
--    every name they use lives, so nothing they do changes.
--
-- 2. notch_add_friend(code) was callable by anon, that is by anyone holding the
--    public anon key, without signing in. It was made by hand for Notch on
--    8 Dec and is not in these migrations, so it is matched by name and only
--    where it exists (a fresh database built from this folder has no Notch
--    tables). Signed-in callers keep it.
--
-- Not fixable here, and left for the dashboard:
--   - Leaked password protection is off (Authentication, then Policies).
--   - pg_net is installed in public. Moving it changes the names
--     dispatch's cron job calls, so it wants its own change.
--   - gmail_links, imessage_outbox and telegram_inbox have RLS on and no
--     policy. Only the service role reads them, so that is the intended
--     state: signed-in clients see nothing.
-- =============================================================================

do $$
declare
  f regprocedure;
begin
  for f in
    select p.oid::regprocedure
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in ('touch_updated_at', 'return_doses', 'take_doses', 'limit_assignment_files')
  loop
    execute format('alter function %s set search_path = public', f);
  end loop;

  for f in
    select p.oid::regprocedure
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname = 'notch_add_friend'
  loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end
$$;
