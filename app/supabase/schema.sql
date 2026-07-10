-- Mutoscope — sync schema. Run this once in the Supabase SQL editor
-- (Dashboard → SQL Editor → New query → paste → Run).
--
-- One row per synced thing: clips (keyed by the app's clip id) plus the
-- category set (a single "meta" document). Deletes are tombstones so they
-- propagate to other devices instead of resurrecting.

create extension if not exists moddatetime schema extensions;

create table if not exists public.mu_sync (
  user_id    uuid not null references auth.users (id) on delete cascade,
  collection text not null,
  id         text not null,
  data       jsonb,
  deleted    boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, collection, id)
);

-- Server-stamped updated_at on every write: last-write-wins comparisons and
-- incremental pulls never depend on a device's clock.
create trigger mu_sync_touch
  before update on public.mu_sync
  for each row execute function extensions.moddatetime(updated_at);

alter table public.mu_sync enable row level security;

create policy "own rows only"
  on public.mu_sync
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- ── Share-from-app: the iOS Shortcut endpoint ────────────────────────────────
-- Safari PWAs can't join the share sheet, so a tiny Shortcut does it instead:
-- it POSTs the shared URL to the mu_save() RPC using a per-user save token.
-- The URL waits in mu_inbox until the app's next sync drains it into a real
-- clip (metadata fetched client-side). See SHORTCUT.md for the recipe.

create extension if not exists pgcrypto schema extensions;

create table if not exists public.mu_save_tokens (
  user_id uuid primary key references auth.users (id) on delete cascade,
  token   text not null unique default encode(extensions.gen_random_bytes(24), 'hex')
);

alter table public.mu_save_tokens enable row level security;

create policy "own token only"
  on public.mu_save_tokens
  for select
  using (auth.uid() = user_id);

create table if not exists public.mu_inbox (
  id         uuid primary key default extensions.gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  url        text not null,
  created_at timestamptz not null default now()
);

alter table public.mu_inbox enable row level security;

create policy "own inbox only"
  on public.mu_inbox
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Called by the signed-in app: get (or mint) your Shortcut save token.
create or replace function public.mu_save_token()
returns text
language plpgsql security definer
set search_path = public, extensions
as $$
declare t text;
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  insert into mu_save_tokens (user_id) values (auth.uid())
    on conflict (user_id) do nothing;
  select token into t from mu_save_tokens where user_id = auth.uid();
  return t;
end;
$$;

-- Called by the iOS Shortcut (anon key + save token — no session needed):
--   POST https://<project>.supabase.co/rest/v1/rpc/mu_save
--   headers: apikey: <anon key>, Content-Type: application/json
--   body: {"save_token": "<token>", "url": "<shared link>"}
create or replace function public.mu_save(save_token text, url text)
returns text
language plpgsql security definer
set search_path = public
as $$
declare uid uuid;
begin
  select user_id into uid from mu_save_tokens where token = save_token;
  if uid is null then
    raise exception 'bad token';
  end if;
  if url is null or length(url) > 2048 or url !~* '^https?://' then
    raise exception 'bad url';
  end if;
  insert into mu_inbox (user_id, url) values (uid, url);
  return 'saved';
end;
$$;

grant execute on function public.mu_save(text, text) to anon;
grant execute on function public.mu_save_token() to authenticated;
