-- GreenPledge database setup for Supabase
-- Run this whole file once in: Supabase dashboard -> SQL Editor -> New query -> paste -> Run.
-- It is safe to run again: it drops and recreates the functions and policies.

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------

create table if not exists public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  name        text not null check (char_length(name) between 2 and 60),
  xp          integer not null default 0 check (xp >= 0),
  is_admin    boolean not null default false,
  created_at  timestamptz not null default now()
);

create table if not exists public.submissions (
  id           bigint generated always as identity primary key,
  user_id      uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  challenge    text not null check (char_length(challenge) between 3 and 300),
  photo_path   text not null,
  status       text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  xp_awarded   integer not null default 0,
  created_at   timestamptz not null default now(),
  reviewed_at  timestamptz
);
create index if not exists submissions_status_idx on public.submissions (status, created_at desc);
create index if not exists submissions_user_idx on public.submissions (user_id, created_at desc);

create table if not exists public.saved_challenges (
  user_id    uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  challenge  text not null check (char_length(challenge) between 3 and 300),
  created_at timestamptz not null default now(),
  primary key (user_id, challenge)
);

create table if not exists public.feedback (
  id          bigint generated always as identity primary key,
  user_id     uuid default auth.uid() references public.profiles (id) on delete set null,
  name        text check (name is null or char_length(name) <= 60),
  message     text not null check (char_length(message) between 1 and 1000),
  is_public   boolean not null default false,
  created_at  timestamptz not null default now()
);

create table if not exists public.subscribers (
  email       text primary key check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(email) <= 254),
  created_at  timestamptz not null default now()
);

create table if not exists public.reward_requests (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  reward      text not null,
  points      integer not null,
  contact     text check (contact is null or char_length(contact) <= 300),
  status      text not null default 'requested' check (status in ('requested', 'sent', 'cancelled')),
  created_at  timestamptz not null default now()
);

-- Paper/plastic you collect offline (school boxes etc.). Only admins add rows.
create table if not exists public.collections (
  id            bigint generated always as identity primary key,
  collected_on  date not null default current_date,
  material      text not null check (material in ('paper', 'plastic', 'other')),
  kg            numeric(8, 2) not null check (kg > 0),
  note          text check (note is null or char_length(note) <= 300),
  created_at    timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- 2. Helper: is the current user an admin?
-- ---------------------------------------------------------------------------

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select p.is_admin from public.profiles p where p.id = auth.uid()), false);
$$;

-- ---------------------------------------------------------------------------
-- 3. Create a profile automatically when someone signs up
-- ---------------------------------------------------------------------------

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  display_name text := trim(coalesce(new.raw_user_meta_data ->> 'name', ''));
begin
  if char_length(display_name) < 2 then
    display_name := split_part(coalesce(new.email, ''), '@', 1);
  end if;
  if char_length(display_name) < 2 then
    display_name := 'Member ' || display_name;
  end if;
  insert into public.profiles (id, name) values (new.id, left(display_name, 60));
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- 4. Limit photo submissions: 5 per user per day
-- ---------------------------------------------------------------------------

create or replace function public.limit_submissions()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select count(*) from public.submissions s
      where s.user_id = new.user_id and s.created_at > now() - interval '1 day') >= 5 then
    raise exception 'You can submit up to 5 challenges per day. Please come back tomorrow!';
  end if;
  return new;
end;
$$;

drop trigger if exists submissions_rate_limit on public.submissions;
create trigger submissions_rate_limit
  before insert on public.submissions
  for each row execute function public.limit_submissions();

-- ---------------------------------------------------------------------------
-- 5. Admin: approve or reject a submission (awards XP on approval)
-- ---------------------------------------------------------------------------

create or replace function public.review_submission(submission_id bigint, approve boolean, points integer default 10)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  sub public.submissions%rowtype;
begin
  if not public.is_admin() then
    raise exception 'Only admins can review submissions';
  end if;
  if points < 0 or points > 100 then
    raise exception 'Points must be between 0 and 100';
  end if;

  select * into sub from public.submissions where id = submission_id for update;
  if not found then
    raise exception 'Submission not found';
  end if;

  -- Undo XP from an earlier approval so changing your mind is safe
  if sub.status = 'approved' then
    update public.profiles set xp = greatest(xp - sub.xp_awarded, 0) where id = sub.user_id;
  end if;

  if approve then
    update public.submissions
       set status = 'approved', xp_awarded = points, reviewed_at = now()
     where id = submission_id;
    update public.profiles set xp = xp + points where id = sub.user_id;
  else
    update public.submissions
       set status = 'rejected', xp_awarded = 0, reviewed_at = now()
     where id = submission_id;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Users: redeem a reward (checks and deducts XP on the server)
-- ---------------------------------------------------------------------------

create or replace function public.request_reward(reward_name text, contact_info text default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  cost integer;
  current_xp integer;
begin
  if auth.uid() is null then
    raise exception 'Please log in first';
  end if;

  cost := case reward_name
    when 'Digital Certificate' then 50
    when 'Reusable Cloth Bag' then 100
    when 'GreenPledge Badge' then 300
    when 'T-shirt (GreenPledge Edition)' then 400
    else null
  end;
  if cost is null then
    raise exception 'Unknown reward';
  end if;

  select xp into current_xp from public.profiles where id = auth.uid() for update;
  if current_xp < cost then
    raise exception 'Not enough XP for this reward';
  end if;

  update public.profiles set xp = xp - cost where id = auth.uid();
  insert into public.reward_requests (user_id, reward, points, contact)
  values (auth.uid(), reward_name, cost, nullif(trim(left(contact_info, 300)), ''));

  return current_xp - cost;
end;
$$;

-- Admin cancels a reward request and gives the XP back
create or replace function public.cancel_reward(request_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  req public.reward_requests%rowtype;
begin
  if not public.is_admin() then
    raise exception 'Only admins can cancel rewards';
  end if;
  select * into req from public.reward_requests where id = request_id for update;
  if not found or req.status = 'cancelled' then
    return;
  end if;
  update public.reward_requests set status = 'cancelled' where id = request_id;
  update public.profiles set xp = xp + req.points where id = req.user_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. Public numbers for the homepage (no personal data)
-- ---------------------------------------------------------------------------

create or replace function public.public_stats()
returns json
language sql
stable
security definer
set search_path = ''
as $$
  select json_build_object(
    'members',              (select count(*) from public.profiles),
    'approved_challenges',  (select count(*) from public.submissions where status = 'approved'),
    'paper_kg',             (select coalesce(sum(kg), 0) from public.collections where material = 'paper'),
    'plastic_kg',           (select coalesce(sum(kg), 0) from public.collections where material = 'plastic'),
    'other_kg',             (select coalesce(sum(kg), 0) from public.collections where material = 'other')
  );
$$;

-- ---------------------------------------------------------------------------
-- 8. Row Level Security: who can read and write what
-- ---------------------------------------------------------------------------

alter table public.profiles         enable row level security;
alter table public.submissions      enable row level security;
alter table public.saved_challenges enable row level security;
alter table public.feedback         enable row level security;
alter table public.subscribers      enable row level security;
alter table public.reward_requests  enable row level security;
alter table public.collections      enable row level security;

-- profiles: names and XP are public (leaderboard); users may only change their own name
drop policy if exists "profiles readable by everyone" on public.profiles;
create policy "profiles readable by everyone" on public.profiles
  for select using (true);
drop policy if exists "users update own profile" on public.profiles;
create policy "users update own profile" on public.profiles
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
revoke insert, update, delete on public.profiles from anon, authenticated;
grant update (name) on public.profiles to authenticated;

-- submissions: users add their own (always pending) and see their own; admins see all
drop policy if exists "users insert own submissions" on public.submissions;
create policy "users insert own submissions" on public.submissions
  for insert to authenticated
  with check (user_id = auth.uid() and status = 'pending' and xp_awarded = 0 and reviewed_at is null);
drop policy if exists "users read own submissions, admins read all" on public.submissions;
create policy "users read own submissions, admins read all" on public.submissions
  for select to authenticated using (user_id = auth.uid() or public.is_admin());
revoke update, delete on public.submissions from anon, authenticated;

-- saved challenges: private to each user
drop policy if exists "users manage own saved challenges" on public.saved_challenges;
create policy "users manage own saved challenges" on public.saved_challenges
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- feedback: anyone can send; only approved (public) feedback is shown; admins manage it
drop policy if exists "anyone can send feedback" on public.feedback;
create policy "anyone can send feedback" on public.feedback
  for insert to anon, authenticated
  with check (is_public = false and (user_id is null or user_id = auth.uid()));
drop policy if exists "public feedback visible, own and admin" on public.feedback;
create policy "public feedback visible, own and admin" on public.feedback
  for select using (is_public or user_id = auth.uid() or public.is_admin());
drop policy if exists "admins update feedback" on public.feedback;
create policy "admins update feedback" on public.feedback
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "owners and admins delete feedback" on public.feedback;
create policy "owners and admins delete feedback" on public.feedback
  for delete to authenticated using (user_id = auth.uid() or public.is_admin());

-- newsletter: anyone can subscribe, only admins can read the list
drop policy if exists "anyone can subscribe" on public.subscribers;
create policy "anyone can subscribe" on public.subscribers
  for insert to anon, authenticated with check (true);
drop policy if exists "admins read subscribers" on public.subscribers;
create policy "admins read subscribers" on public.subscribers
  for select to authenticated using (public.is_admin());

-- reward requests: created only through request_reward(); users see their own, admins see and update all
drop policy if exists "users read own rewards, admins read all" on public.reward_requests;
create policy "users read own rewards, admins read all" on public.reward_requests
  for select to authenticated using (user_id = auth.uid() or public.is_admin());
drop policy if exists "admins update rewards" on public.reward_requests;
create policy "admins update rewards" on public.reward_requests
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
revoke insert, delete on public.reward_requests from anon, authenticated;

-- collections: public totals, admins add/edit
drop policy if exists "collections readable by everyone" on public.collections;
create policy "collections readable by everyone" on public.collections
  for select using (true);
drop policy if exists "admins manage collections" on public.collections;
create policy "admins manage collections" on public.collections
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- functions
revoke execute on function public.review_submission(bigint, boolean, integer) from public, anon;
grant execute on function public.review_submission(bigint, boolean, integer) to authenticated;
revoke execute on function public.request_reward(text, text) from public, anon;
grant execute on function public.request_reward(text, text) to authenticated;
revoke execute on function public.cancel_reward(bigint) from public, anon;
grant execute on function public.cancel_reward(bigint) to authenticated;
grant execute on function public.public_stats() to anon, authenticated;
grant execute on function public.is_admin() to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 9. Photo storage: private bucket, each user uploads into their own folder
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('proofs', 'proofs', false, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "users upload proofs to own folder" on storage.objects;
create policy "users upload proofs to own folder" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'proofs' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "users see own proofs, admins see all" on storage.objects;
create policy "users see own proofs, admins see all" on storage.objects
  for select to authenticated
  using (bucket_id = 'proofs' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));

-- lets the website clean up a photo if saving the submission fails
drop policy if exists "users delete own proofs" on storage.objects;
create policy "users delete own proofs" on storage.objects
  for delete to authenticated
  using (bucket_id = 'proofs' and (storage.foldername(name))[1] = auth.uid()::text);

-- ---------------------------------------------------------------------------
-- 10. AFTER you sign up on the website, make yourself admin:
--     replace the email below with yours and run just this line.
-- ---------------------------------------------------------------------------
-- update public.profiles set is_admin = true
--  where id = (select id from auth.users where email = 'YOUR_EMAIL@example.com');
