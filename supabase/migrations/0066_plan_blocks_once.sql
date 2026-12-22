-- =============================================================================
-- 0066_plan_blocks_once.sql — one study block per piece of work per start time.
--
-- Build list item 5, from the 13 Dec 2026 audit. Autoplan (_shared/autoplan.ts)
-- reads the plan, works out which blocks to add, and inserts them. Two replans
-- at the same moment (the app after an edit, and Abood or a connected app
-- after theirs) read the same plan, each add the same blocks, and the plan
-- keeps both copies for good: Today and the calendar show the session twice
-- and the day's load counts it twice.
--
-- 1. Duplicates already made are removed, keeping the copy that carries the
--    most: one marked done or skipped, then a pinned one, then the oldest.
--    Every copy has the same work, start and length or a later replan already
--    replaced it, so nothing the user did is lost.
-- 2. A unique index makes the second insert a conflict, which the writers now
--    skip (upsert with ignoreDuplicates on these three columns).
-- =============================================================================

delete from public.planned_blocks p
 using (
   select id,
          row_number() over (
            partition by user_id, assignment_id, starts_at
            order by (state <> 'planned') desc, pinned desc, created_at, id
          ) as n
     from public.planned_blocks
 ) ranked
 where p.id = ranked.id
   and ranked.n > 1;

create unique index if not exists planned_blocks_once
  on public.planned_blocks (user_id, assignment_id, starts_at);
