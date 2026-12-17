-- =============================================================================
-- 0061_account_ai_total.sql — one daily total per account, across every kind
-- of model call, beside the per-kind limits (17 Dec 2026).
--
-- WHY
--
-- Each kind of call has its own daily limit (chat 40, summary 12, breakdown
-- 20, syllabus 10, guide 8, lesson 10), so one account could still make about
-- a hundred model calls a day on the shared key by using every path. Before
-- the app opens to sign-ups, an account also gets one total across the kinds
-- that write text, sized for a busy day of real use and well under the sum.
-- Embeddings and calendar fetches are left out: they are cheap, or not a
-- model call at all, and have their own limits.
--
-- HOW
--
-- reserve_ai_use gains two optional arguments: the total and the kinds it
-- covers. When both are given, the account's sum for the day across those
-- kinds is checked before the slot is taken. The check and the insert run
-- under a transaction-scoped advisory lock on the account, so two requests
-- of different kinds cannot both take the last slot of the total.
--
-- Returns the count after reserving, -1 when this kind's limit is reached,
-- -2 when the shared ceiling is reached, and -3 when this account's total is
-- reached. Called with the old five arguments it behaves exactly as 0045.
--
-- The five-argument function is dropped rather than overloaded: with
-- defaults on the new arguments, two versions would make every call
-- ambiguous.
-- =============================================================================

drop function if exists public.reserve_ai_use(uuid, text, text, integer, integer);

create function public.reserve_ai_use(
  p_user_id uuid,
  p_local_day text,
  p_kind text,
  p_limit integer,
  p_global_limit integer default null,
  p_account_limit integer default null,
  p_account_kinds text[] default null
) returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  new_count integer;
  counts_toward_total boolean :=
    p_account_limit is not null
    and p_account_kinds is not null
    and p_kind = any (p_account_kinds);
begin
  if p_limit <= 0 then
    return -1;
  end if;

  if counts_toward_total then
    if p_account_limit <= 0 then
      return -3;
    end if;
    -- Held until the end of this call's transaction: the sum below and the
    -- insert after it are one step for this account.
    perform pg_advisory_xact_lock(hashtextextended('ai_usage:' || p_user_id::text, 0));
    if (select coalesce(sum(count), 0) from public.ai_usage
        where user_id = p_user_id and local_day = p_local_day
          and kind = any (p_account_kinds)) >= p_account_limit then
      return -3;
    end if;
  end if;

  if p_global_limit is not null
     and (select coalesce(sum(count), 0) from public.ai_usage
          where local_day = p_local_day and kind = p_kind) >= p_global_limit then
    return -2;
  end if;

  insert into public.ai_usage (user_id, local_day, kind, count)
  values (p_user_id, p_local_day, p_kind, 1)
  on conflict (user_id, local_day, kind)
  do update set count = ai_usage.count + 1, updated_at = now()
  where ai_usage.count < p_limit
  returning count into new_count;

  -- The conflict branch's WHERE rejected the update: already at the limit.
  if new_count is null then
    return -1;
  end if;

  return new_count;
end;
$$;

-- Service role only, exactly as 0045.
revoke all on function public.reserve_ai_use(uuid, text, text, integer, integer, integer, text[]) from public, anon, authenticated;
grant execute on function public.reserve_ai_use(uuid, text, text, integer, integer, integer, text[]) to service_role;
