begin;

-- The legacy route migration grants SELECT column by column to keep old
-- passenger-stop data private. Terminal IDs were added later without extending
-- those grants, so dashboard SELECT * queries failed with SQLSTATE 42501.
-- These two IDs are already public through public_feed. Preserve the existing
-- column allowlist, RLS policies and RPC-only write permissions.
grant select (origin_terminal_id, destination_terminal_id)
  on public.routes to anon, authenticated;

commit;
