-- What a connected AI app's token can do at the database (17 Dec 2026).
--
-- From the 13 Dec audit, fix 1. An app connected through Settings > Connected
-- apps (functions/mcp) holds an ordinary access token for the account, issued
-- by Supabase Auth's OAuth server, with one extra claim: client_id. The
-- connector only offers tools that cannot delete, and the consent page says a
-- connected app cannot delete. But the token is not tied to the connector: the
-- app can send it straight to the database API, where RLS is the only wall,
-- and three things there never asked whose token it was:
--
--   - delete_own_account() deleted the account for any signed-in caller, so a
--     connected app could wipe the account and everything in it.
--   - chat_messages ("for all") let it read, rewrite and delete Abood's
--     conversation, even with Sharing Abood off.
--   - memory_facts let it read and delete what Abood remembers, even with
--     Sharing Abood off (0054 promised that stays out of reach by default).
--
-- The rule now lives in the database, so it holds whichever way the token is
-- used: a token carrying client_id cannot delete the account, and can only
-- READ Abood's conversation and memory, and only while the account has
-- Sharing Abood on. It never writes or deletes them directly; the two writes
-- sharing allows (connector_remember, connector_text_me) are their own
-- checked functions. The app's own session tokens carry no client_id and are
-- untouched.

-- In the policies below, a connected app's token is one whose verified claims
-- (auth.jwt()) carry a client_id; the app's own sessions have none. Sharing
-- Abood is read from the account's own settings row, which RLS and a column
-- grant (0054) already let the account read. Both are written inline rather
-- than as helpers so no new function or schema grant is needed.

-- -----------------------------------------------------------------------------
-- 1. Leaving is the account's own act, from the app.
-- -----------------------------------------------------------------------------
create or replace function public.delete_own_account()
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  caller uuid := auth.uid();
begin
  if caller is null then
    raise exception 'not authenticated';
  end if;

  -- A connected app may never do this, whatever the connector offers.
  if coalesce(auth.jwt() ->> 'client_id', '') <> '' then
    raise exception 'A connected app cannot delete the account';
  end if;

  delete from auth.users where id = caller;
end;
$$;

revoke all on function public.delete_own_account() from public, anon;
grant execute on function public.delete_own_account() to authenticated;

-- -----------------------------------------------------------------------------
-- 2. Abood's conversation: the app as before; a connected app reads it only
--    with sharing on, and never writes it.
-- -----------------------------------------------------------------------------
drop policy if exists "own chat messages" on public.chat_messages;
drop policy if exists "read own chat messages" on public.chat_messages;
drop policy if exists "write own chat messages" on public.chat_messages;
drop policy if exists "change own chat messages" on public.chat_messages;
drop policy if exists "remove own chat messages" on public.chat_messages;

create policy "read own chat messages" on public.chat_messages
  for select to authenticated
  using (auth.uid() = user_id and (coalesce(auth.jwt() ->> 'client_id', '') = ''
         or coalesce((select share_abood from public.app_settings where user_id = auth.uid()), false)));

create policy "write own chat messages" on public.chat_messages
  for insert to authenticated
  with check (auth.uid() = user_id and coalesce(auth.jwt() ->> 'client_id', '') = '');

create policy "change own chat messages" on public.chat_messages
  for update to authenticated
  using (auth.uid() = user_id and coalesce(auth.jwt() ->> 'client_id', '') = '')
  with check (auth.uid() = user_id and coalesce(auth.jwt() ->> 'client_id', '') = '');

create policy "remove own chat messages" on public.chat_messages
  for delete to authenticated
  using (auth.uid() = user_id and coalesce(auth.jwt() ->> 'client_id', '') = '');

-- -----------------------------------------------------------------------------
-- 3. Abood's memory: the same.
-- -----------------------------------------------------------------------------
drop policy if exists "read own memory" on public.memory_facts;
create policy "read own memory" on public.memory_facts
  for select
  using (auth.uid() = user_id and (coalesce(auth.jwt() ->> 'client_id', '') = ''
         or coalesce((select share_abood from public.app_settings where user_id = auth.uid()), false)));

drop policy if exists "forget own memory" on public.memory_facts;
create policy "forget own memory" on public.memory_facts
  for delete
  using (auth.uid() = user_id and coalesce(auth.jwt() ->> 'client_id', '') = '');
