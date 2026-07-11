-- Mutoscope — friends & sharing. One paste in the Supabase SQL editor
-- (Dashboard → SQL Editor → New query → paste this whole file → Run).
--
-- Idempotent: every statement is create-if-not-exists / create-or-replace /
-- drop-then-create, so re-running the file is always safe (no 42710s).
--
-- The shape ("the first way", Allysa 2026-07-11): sharing is fire-and-forget
-- into a friend's inbox — no feeds, no following. Privacy default: only
-- accepted friends can send you clips; every write goes through a
-- security-definer RPC, the tables themselves stay locked.

create extension if not exists pgcrypto schema extensions;

-- ── Usernames — the public handle friends find you by ────────────────────────

create table if not exists public.mu_usernames (
  user_id  uuid primary key references auth.users (id) on delete cascade,
  username text not null unique,
  constraint mu_username_shape check (username ~ '^[a-z0-9_]{3,20}$')
);

-- RLS on, zero policies: all reads/writes go through the RPCs below, so the
-- handle list can't be enumerated with the anon key.
alter table public.mu_usernames enable row level security;

-- ── Friendships — one row per pair ───────────────────────────────────────────
-- a = who asked, b = who was asked. status: pending → accepted, or blocked
-- (blocked_by says whose block it is — only they can undo it).

create table if not exists public.mu_friends (
  a          uuid not null references auth.users (id) on delete cascade,
  b          uuid not null references auth.users (id) on delete cascade,
  status     text not null default 'pending'
             check (status in ('pending', 'accepted', 'blocked')),
  blocked_by uuid,
  created_at timestamptz not null default now(),
  primary key (a, b),
  check (a <> b)
);

-- One relationship per pair, whichever direction asked first.
create unique index if not exists mu_friends_pair
  on public.mu_friends (least(a, b), greatest(a, b));

alter table public.mu_friends enable row level security;

-- ── Shares — a clip dropped into a friend's inbox ─────────────────────────────
-- The clip travels as jsonb (title, url, kind, thumb, notes) so the recipient
-- can save it to their own shelf with everything attached. from_username is
-- stamped at send time so reading the inbox never needs a join.

create table if not exists public.mu_shares (
  id            uuid primary key default extensions.gen_random_uuid(),
  from_user     uuid not null references auth.users (id) on delete cascade,
  from_username text not null,
  to_user       uuid not null references auth.users (id) on delete cascade,
  clip          jsonb not null,
  message       text,
  created_at    timestamptz not null default now()
);

alter table public.mu_shares enable row level security;

-- Recipients read and clear their own inbox directly; inserts only happen
-- through mu_share_clip (which checks the friendship).
drop policy if exists "recipient reads own shares" on public.mu_shares;
create policy "recipient reads own shares"
  on public.mu_shares for select
  using (auth.uid() = to_user);

drop policy if exists "recipient clears own shares" on public.mu_shares;
create policy "recipient clears own shares"
  on public.mu_shares for delete
  using (auth.uid() = to_user);

-- ── RPCs ──────────────────────────────────────────────────────────────────────

-- Claim (or change) your handle. Returns the handle, or 'invalid' / 'taken'.
create or replace function public.mu_claim_username(handle text)
returns text
language plpgsql security definer
set search_path = public
as $$
declare h text;
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  h := lower(trim(handle));
  if h is null or h !~ '^[a-z0-9_]{3,20}$' then
    return 'invalid';
  end if;
  begin
    insert into mu_usernames (user_id, username) values (auth.uid(), h)
      on conflict (user_id) do update set username = excluded.username;
  exception when unique_violation then
    return 'taken';
  end;
  return h;
end;
$$;

-- Everything the Friends sheet needs in one call: your handle, friends,
-- requests waiting on you, requests you sent, and who you've blocked.
create or replace function public.mu_social()
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare me uuid := auth.uid();
begin
  if me is null then
    raise exception 'not signed in';
  end if;
  return jsonb_build_object(
    'username', (select username from mu_usernames where user_id = me),
    'friends', coalesce((
      select jsonb_agg(jsonb_build_object('id', u.user_id, 'username', u.username) order by u.username)
      from mu_friends f
      join mu_usernames u on u.user_id = case when f.a = me then f.b else f.a end
      where (f.a = me or f.b = me) and f.status = 'accepted'), '[]'::jsonb),
    'incoming', coalesce((
      select jsonb_agg(jsonb_build_object('id', u.user_id, 'username', u.username) order by f.created_at)
      from mu_friends f
      join mu_usernames u on u.user_id = f.a
      where f.b = me and f.status = 'pending'), '[]'::jsonb),
    'outgoing', coalesce((
      select jsonb_agg(jsonb_build_object('id', u.user_id, 'username', u.username) order by f.created_at)
      from mu_friends f
      join mu_usernames u on u.user_id = f.b
      where f.a = me and f.status = 'pending'), '[]'::jsonb),
    'blocked', coalesce((
      select jsonb_agg(jsonb_build_object('id', u.user_id, 'username', u.username) order by u.username)
      from mu_friends f
      join mu_usernames u on u.user_id = case when f.a = me then f.b else f.a end
      where (f.a = me or f.b = me) and f.status = 'blocked' and f.blocked_by = me), '[]'::jsonb)
  );
end;
$$;

-- Ask someone to be your friend, by handle. If they'd already asked you,
-- this IS the acceptance. Returns: sent / accepted / already / pending /
-- not-found / self / no-username / you-blocked. (Someone who blocked you
-- reads as not-found — a block never announces itself.)
create or replace function public.mu_friend_request(handle text)
returns text
language plpgsql security definer
set search_path = public
as $$
declare
  me   uuid := auth.uid();
  them uuid;
  rel  record;
begin
  if me is null then
    raise exception 'not signed in';
  end if;
  if not exists (select 1 from mu_usernames where user_id = me) then
    return 'no-username';
  end if;
  select user_id into them from mu_usernames where username = lower(trim(handle));
  if them is null then return 'not-found'; end if;
  if them = me then return 'self'; end if;

  select * into rel from mu_friends
    where (a = me and b = them) or (a = them and b = me);
  if rel.status = 'blocked' then
    return case when rel.blocked_by = me then 'you-blocked' else 'not-found' end;
  end if;
  if rel.status = 'accepted' then return 'already'; end if;
  if rel.status = 'pending' then
    if rel.a = them then
      update mu_friends set status = 'accepted' where a = them and b = me;
      return 'accepted';
    end if;
    return 'pending';
  end if;

  begin
    insert into mu_friends (a, b) values (me, them);
  exception when unique_violation then
    return 'pending'; -- two devices raced; the request exists
  end;
  return 'sent';
end;
$$;

-- Act on a relationship: accept / decline (an incoming request),
-- cancel (your own outgoing request), unfriend, block, unblock.
create or replace function public.mu_friend_respond(other uuid, verdict text)
returns text
language plpgsql security definer
set search_path = public
as $$
declare me uuid := auth.uid();
begin
  if me is null then
    raise exception 'not signed in';
  end if;
  if verdict = 'accept' then
    update mu_friends set status = 'accepted'
      where a = other and b = me and status = 'pending';
    return case when found then 'accepted' else 'nothing' end;
  elsif verdict = 'decline' then
    delete from mu_friends where a = other and b = me and status = 'pending';
  elsif verdict = 'cancel' then
    delete from mu_friends where a = me and b = other and status = 'pending';
  elsif verdict = 'unfriend' then
    delete from mu_friends
      where ((a = me and b = other) or (a = other and b = me))
        and status <> 'blocked';
  elsif verdict = 'block' then
    delete from mu_friends where (a = me and b = other) or (a = other and b = me);
    insert into mu_friends (a, b, status, blocked_by)
      values (me, other, 'blocked', me);
    -- a block also empties the mail between you, both directions
    delete from mu_shares
      where (from_user = other and to_user = me)
         or (from_user = me and to_user = other);
  elsif verdict = 'unblock' then
    delete from mu_friends
      where a = me and b = other and status = 'blocked' and blocked_by = me;
  else
    return 'bad-verdict';
  end if;
  return 'ok';
end;
$$;

-- Drop one of your saved clips into a friend's inbox. Friends only — the
-- privacy default. Returns: sent / not-friends / bad-clip / mailbox-full.
create or replace function public.mu_share_clip(to_id uuid, clip jsonb, message text default null)
returns text
language plpgsql security definer
set search_path = public
as $$
declare me uuid := auth.uid();
begin
  if me is null then
    raise exception 'not signed in';
  end if;
  if not exists (
    select 1 from mu_friends
    where ((a = me and b = to_id) or (a = to_id and b = me))
      and status = 'accepted'
  ) then
    return 'not-friends';
  end if;
  if clip is null or jsonb_typeof(clip) <> 'object'
     or length(clip::text) > 20000
     or clip->>'url' is null
     or clip->>'url' !~* '^https://((www|m|vm|vt|music)\.)?(youtube\.com|youtu\.be|tiktok\.com)/' then
    return 'bad-clip';
  end if;
  if (select count(*) from mu_shares where from_user = me and to_user = to_id) >= 50 then
    return 'mailbox-full';
  end if;
  insert into mu_shares (from_user, from_username, to_user, clip, message)
    values (
      me,
      coalesce((select username from mu_usernames where user_id = me), 'a friend'),
      to_id,
      clip,
      left(message, 500)
    );
  return 'sent';
end;
$$;

grant execute on function public.mu_claim_username(text) to authenticated;
grant execute on function public.mu_social() to authenticated;
grant execute on function public.mu_friend_request(text) to authenticated;
grant execute on function public.mu_friend_respond(uuid, text) to authenticated;
grant execute on function public.mu_share_clip(uuid, jsonb, text) to authenticated;
revoke execute on function public.mu_claim_username(text) from anon;
revoke execute on function public.mu_social() from anon;
revoke execute on function public.mu_friend_request(text) from anon;
revoke execute on function public.mu_friend_respond(uuid, text) from anon;
revoke execute on function public.mu_share_clip(uuid, jsonb, text) from anon;
