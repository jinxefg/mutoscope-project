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

-- ── Short-link resolve ───────────────────────────────────────────────────────
-- TikTok share-sheet links (tiktok.com/t/…, vm.tiktok.com/…) carry no video
-- id — only the redirect knows the canonical post URL, and a browser can't
-- read a cross-origin redirect. This RPC follows it server-side. The app
-- calls it for any saved clip stuck without a playable id.
-- (This block is idempotent and safe to paste on its own into a project
-- that already ran the schema above.)

create extension if not exists http with schema extensions;

create or replace function public.mu_resolve(short_url text)
returns text
language plpgsql security definer
set search_path = public, extensions
as $$
declare
  resp extensions.http_response;
  loc text;
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  if short_url is null or length(short_url) > 2048
     or short_url !~* '^https://((www|m|vm|vt)\.)?tiktok\.com/' then
    raise exception 'bad url';
  end if;
  resp := extensions.http_get(short_url);
  -- Redirect not followed (30x): the canonical URL is the Location header.
  select h.value into loc
    from unnest(resp.headers) h
    where lower(h.field) = 'location'
    limit 1;
  -- Redirect followed to the page (200): fish the canonical URL from the HTML.
  if loc is null then
    loc := substring(resp.content from 'rel="canonical"[^>]*href="([^"]+)"');
  end if;
  if loc is null then
    loc := substring(resp.content from 'property="og:url"[^>]*content="([^"]+)"');
  end if;
  return coalesce(loc, short_url);
end;
$$;

grant execute on function public.mu_resolve(text) to authenticated;
revoke execute on function public.mu_resolve(text) from anon;

-- ── Video metadata: title + description (the how-to steps) ───────────────────
-- YouTube descriptions live only on the watch page, and youtube.com sends no
-- CORS headers — a browser can't read it. This RPC fetches the page
-- server-side and hands back the pieces the app wants: the description (where
-- recipe steps / instructions live), a clean title, the author, the length,
-- and the canonical URL's verdict on whether it's a Short. TikTok never needs
-- it: captions arrive in oEmbed.
-- (This block is idempotent and safe to paste on its own, same as mu_resolve.)

create extension if not exists http with schema extensions;

create or replace function public.mu_meta(clip_url text)
returns jsonb
language plpgsql security definer
set search_path = public, extensions
as $$
declare
  resp extensions.http_response;
  body text;
  raw_desc text;
  descr text;
  title text;
  author text;
  secs text;
  canonical text;
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  if clip_url is null or length(clip_url) > 2048
     or clip_url !~* '^https://((www|m|music)\.)?(youtube\.com|youtu\.be)/' then
    raise exception 'bad url';
  end if;
  resp := extensions.http_get(clip_url);
  body := resp.content;

  -- The full description sits in the player JSON as an escaped JSON string.
  raw_desc := substring(body from '"shortDescription":"((?:[^"\\]|\\.)*)"');
  if raw_desc is not null then
    begin
      descr := (('"' || raw_desc || '"')::jsonb) #>> '{}';
    exception when others then
      descr := replace(replace(raw_desc, '\n', E'\n'), '\"', '"');
    end;
  end if;

  title := substring(body from '<meta name="title" content="([^"]*)"');
  if title is null then
    title := substring(body from '<meta property="og:title" content="([^"]*)"');
  end if;
  if title is not null then
    -- the meta tag carries HTML entities
    title := replace(replace(replace(replace(replace(title,
      '&amp;', '&'), '&#39;', ''''), '&quot;', '"'), '&lt;', '<'), '&gt;', '>');
  end if;
  author := substring(body from '"author":"((?:[^"\\]|\\.)*)"');
  if author is not null then
    begin
      author := (('"' || author || '"')::jsonb) #>> '{}';
    exception when others then
      null;
    end;
  end if;
  secs := substring(body from '"lengthSeconds":"([0-9]+)"');
  canonical := substring(body from '<link rel="canonical" href="([^"]+)"');

  return jsonb_build_object(
    'title', title,
    'author', author,
    'description', coalesce(descr, ''),
    'seconds', secs,
    'canonical', canonical,
    'kind', case
      when canonical like '%/shorts/%' then 'short'
      when canonical is not null then 'video'
      else null
    end
  );
end;
$$;

grant execute on function public.mu_meta(text) to authenticated;
revoke execute on function public.mu_meta(text) from anon;

-- ── Video transcripts (the checklist source) ─────────────────────────────────
-- YouTube captions can't be read from a browser: the watch-page caption URLs
-- are proof-of-origin gated (they answer an empty 200 to anyone else — the
-- 2025 change that broke every client-side transcript reader). The InnerTube
-- player endpoint asked as the ANDROID client still hands out caption-track
-- URLs that fetch, verified live 2026-07-12. Both fetches happen here, from
-- the same egress IP, so the token stays consistent.
-- Track pick: a human-written track in the asked language beats auto-generated
-- (asr) in that language beats anything else. Returns the raw timedtext XML —
-- the app parses it (easier to test there than in SQL).
-- (This block is idempotent and safe to paste on its own, same as mu_resolve.)

create extension if not exists http with schema extensions;

create or replace function public.mu_transcript(video_id text, lang text default 'en')
returns jsonb
language plpgsql security definer
set search_path = public, extensions
as $$
declare
  resp extensions.http_response;
  player jsonb;
  tracks jsonb;
  t jsonb;
  pick jsonb;
  best int := -1;
  score int;
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  if video_id is null or video_id !~ '^[A-Za-z0-9_-]{6,15}$' then
    raise exception 'bad video id';
  end if;
  if lang is null or lang !~ '^[A-Za-z-]{2,10}$' then
    lang := 'en';
  end if;

  resp := extensions.http_post(
    'https://www.youtube.com/youtubei/v1/player?prettyPrint=false',
    jsonb_build_object(
      'context', jsonb_build_object('client', jsonb_build_object(
        'clientName', 'ANDROID',
        'clientVersion', '20.10.38',
        'androidSdkVersion', 30,
        'hl', 'en')),
      'videoId', video_id
    )::text,
    'application/json');
  if resp.status <> 200 then
    raise exception 'youtube answered %', resp.status;
  end if;
  begin
    player := resp.content::jsonb;
  exception when others then
    raise exception 'unreadable player answer';
  end;

  tracks := player #> '{captions,playerCaptionsTracklistRenderer,captionTracks}';
  if tracks is null or jsonb_typeof(tracks) <> 'array' or jsonb_array_length(tracks) = 0 then
    return jsonb_build_object('status', 'none');
  end if;

  for t in select value from jsonb_array_elements(tracks) loop
    score := 0;
    if (t->>'languageCode') ilike lang || '%' then score := score + 2; end if;
    if coalesce(t->>'kind', '') <> 'asr' then score := score + 1; end if;
    if score > best then best := score; pick := t; end if;
  end loop;

  resp := extensions.http_get(pick->>'baseUrl');
  if resp.status <> 200 or resp.content is null or length(resp.content) = 0 then
    -- an empty 200 is the pot-gate answer — report it as no transcript
    -- rather than pretending, so the app can say so honestly
    return jsonb_build_object('status', 'none');
  end if;

  return jsonb_build_object(
    'status', 'ok',
    'lang', pick->>'languageCode',
    'auto', coalesce(pick->>'kind', '') = 'asr',
    'timedtext', resp.content
  );
end;
$$;

grant execute on function public.mu_transcript(text, text) to authenticated;
revoke execute on function public.mu_transcript(text, text) from anon;

-- ── Friends & sharing ────────────────────────────────────────────────────────
-- Usernames, friend requests, and clip sharing live in their own paste:
-- friends.sql (this directory) — self-contained and idempotent, same as the
-- blocks above. The app also carries it verbatim behind the Friends sheet's
-- "Copy the SQL" button, so setup never requires the repo.
