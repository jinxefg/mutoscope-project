-- Mutoscope — the ONE paste.
-- Supabase Dashboard → SQL Editor → New query → paste ALL of this → Run.
-- Safe to run more than once. Adds two helpers: TikTok short-link resolve
-- (mu_resolve) and video title/description for how-to steps (mu_meta).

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
