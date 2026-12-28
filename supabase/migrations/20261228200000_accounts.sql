-- Who may have an account, free trials, orders, and what the security test found. The reasons are in docs/school/PROGRESS.md.
-- Idea: an account exists only for an address of a school with a valid licence, and it takes one place of that licence.

-- ---------- 1 addresses of the schools, requests ----------
create table school_domains (                       -- "sts.example.si": the part after the @, exactly
  domain text primary key check (domain = lower(domain) and domain ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$' and length(domain) <= 200),
  school_id uuid not null references schools on delete cascade
);
create index on school_domains (school_id);
create table school_teachers (                      -- approved teachers who have not signed in since; deleted when they do
  email text primary key check (email = lower(email)), school_id uuid not null references schools on delete cascade, name text not null default ''
);
create table requests (                             -- from the website, deleted when the administrator has answered
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('trial', 'order')),
  name text not null check (length(name) between 1 and 80), school text not null check (length(school) between 1 and 120),
  email text not null check (email = lower(email) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and length(email) <= 200),
  seats int not null check (seats between 1 and 5000), locale text not null default 'en' check (locale in ('en', 'sl')),
  created_at timestamptz not null default now(), unique (email, kind)
);
alter table profiles add column seat_school uuid references schools on delete set null;    -- the school whose address this is
create index on profiles (seat_school);
alter table licences drop constraint licences_plan_check, add constraint licences_plan_check check (plan in ('beta', 'trial', 'school'));
do $$ declare t text; begin
  foreach t in array array['school_domains', 'school_teachers', 'requests'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;

-- anybody can have an address there, so it says nothing about a school
create function public_mail(d text) returns boolean language sql immutable set search_path = '' as $$
  select d = any (array['gmail.com', 'googlemail.com', 'outlook.com', 'outlook.si', 'hotmail.com', 'live.com', 'msn.com', 'yahoo.com', 'ymail.com', 'icloud.com', 'me.com', 'mac.com', 'aol.com', 'proton.me', 'protonmail.com', 'pm.me',
    'gmx.com', 'gmx.net', 'gmx.de', 'gmx.at', 'web.de', 'mail.com', 'mail.ru', 'yandex.com', 'zoho.com', 'tutanota.com', 'siol.net', 't-2.net', 'amis.net', 'telemach.net', 'volja.net', 'email.si', 'guest.arnes.si']) $$;

-- ---------- 2 places ----------
-- One place = one student. It counts from the first sign-in, and it is free again when all classes of the student are archived
-- or the account is deleted. Teachers take no place.
create or replace function seats_used(school uuid) returns int language sql stable security definer set search_path = '' as $$
  select count(*)::int from (
    select m.user_id from public.class_members m join public.classes c on c.id = m.class_id where c.school_id = school and not c.archived and m.role = 'student'
    union
    select p.id from public.profiles p where p.seat_school = school and p.role = 'student' and not exists (select 1 from public.class_members m where m.user_id = p.id)) x $$;
create function has_seat(school uuid, u uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.class_members m join public.classes c on c.id = m.class_id where m.user_id = u and c.school_id = school and not c.archived and m.role = 'student')
    or exists (select 1 from public.profiles p where p.id = u and p.seat_school = school and p.role = 'student' and not exists (select 1 from public.class_members m where m.user_id = u)) $$;
create function on_trial(school uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(bool_and(plan = 'trial'), false) from public.licences where school_id = school and active and current_date between starts_on and ends_on $$;
-- after a trial there is no free class: only schools that once had a real licence keep 1 class with 5 students
create function trial_over(school uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select public.licence_seats(school) is null and coalesce(bool_and(plan = 'trial'), false) from public.licences where school_id = school $$;

create or replace function class_blocked(c uuid) returns text language plpgsql stable security definer set search_path = '' as $$
declare k public.classes; s int;
begin
  select * into k from public.classes where id = c; s := public.licence_seats(k.school_id);
  if s is not null then
    if public.seats_used(k.school_id) > s then return 'There are more students than seats in the licence.'; end if;
    if public.on_trial(k.school_id) and (select count(*) from public.classes where school_id = k.school_id and not archived) > 1 then return 'The free trial has 1 class.'; end if;
    return null;
  end if;
  if public.trial_over(k.school_id) then return 'The free trial has ended.'; end if;
  if (select count(*) from public.classes where created_by = k.created_by and not archived) > 1 or public.free_used(k.created_by) > 5
    then return 'The licence of this school has ended. Free is 1 class with 5 students.'; end if;
  return null;
end $$;
create or replace function add_student(c uuid, u uuid) returns text language plpgsql security definer set search_path = '' as $$
declare k public.classes; s int;
begin
  select * into k from public.classes where id = c and not archived;
  if k.id is null then return 'There is no class with this code. Ask your teacher.'; end if;
  if exists (select 1 from public.class_members where class_id = c and user_id = u) then return null; end if;
  perform pg_advisory_xact_lock(hashtextextended(coalesce(k.school_id, k.created_by, k.id)::text, 0));
  s := public.licence_seats(k.school_id);
  if s is not null then
    if public.seats_used(k.school_id) >= s and not public.has_seat(k.school_id, u) then return 'This class is full. Ask your teacher.'; end if;
  elsif public.trial_over(k.school_id) or (select count(*) from public.classes where created_by = k.created_by and not archived) > 1
      or (public.free_used(k.created_by) >= 5 and not exists (select 1 from public.class_members m join public.classes x on x.id = m.class_id
        where m.user_id = u and m.role = 'student' and x.created_by = k.created_by and not x.archived))
    then return 'This class is full. Ask your teacher.'; end if;
  insert into public.class_members (class_id, user_id, role) values (c, u, 'student') on conflict do nothing;
  return null;
end $$;
create or replace function create_class(class_name text) returns uuid language plpgsql security definer set search_path = '' as $$
declare c uuid; s uuid;
begin
  if not public.is_teacher() then raise exception 'Only a teacher can create a class.'; end if;
  select school_id into s from public.profiles where id = auth.uid();
  perform pg_advisory_xact_lock(hashtextextended(coalesce(s, auth.uid())::text, 0));
  if (select count(*) from public.classes where created_by = auth.uid()) >= 100 then raise exception 'Delete old classes first.'; end if;
  if public.trial_over(s) then raise exception 'The free trial has ended.'; end if;
  if public.on_trial(s) and exists (select 1 from public.classes where school_id = s and not archived) then raise exception 'The free trial has 1 class.'; end if;
  if public.licence_seats(s) is null and exists (select 1 from public.classes where created_by = auth.uid() and not archived)
    then raise exception 'Without a licence you can have 1 class.'; end if;
  insert into public.classes (school_id, name, join_code, created_by) values (s, trim(class_name), public.new_join_code(), auth.uid()) returning id into c;
  insert into public.class_members (class_id, user_id, role) values (c, auth.uid(), 'teacher');
  return c;
end $$;

-- ---------- 3 no account without a place ----------
-- null = this address may have a new account, otherwise the text for the person
create function account_refused(mail text) returns text language plpgsql stable security definer set search_path = '' as $$
declare s uuid; n int;
begin
  mail := lower(trim(mail));
  if exists (select 1 from public.admin_emails where email = mail) then return null; end if;
  select school_id into s from public.school_teachers where email = mail;
  if s is not null and public.licence_seats(s) is not null then return null; end if;
  select school_id into s from public.school_domains where domain = split_part(mail, '@', 2);
  if s is null then return 'Your school does not use RoboDisce yet.'; end if;
  n := public.licence_seats(s);
  if n is null then return 'Your school has no valid licence.'; end if;
  if public.seats_used(s) >= n then return 'All places of your school are taken.'; end if;
  return null;
end $$;
-- Supabase asks this before it makes any account: e-mail code, Google, Microsoft. No code is sent to a refused address.
create function before_user_created(event jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r text := public.account_refused(coalesce(event->'user'->>'email', ''));
begin
  return case when r is null then '{}'::jsonb else jsonb_build_object('error', jsonb_build_object('http_code', 403, 'message', r)) end;
end $$;
-- The first sign-in takes the place. Checked again here, with a lock, because two people can come at the same moment and
-- because Microsoft can send an address nobody confirmed. A refused account is deleted at once: {refused: text}.
create or replace function start_session() returns jsonb language plpgsql security definer set search_path = '' as $$
declare u auth.users; e text; n text; r text; s uuid;
begin
  select * into u from auth.users where id = auth.uid();
  if u.id is null then raise exception 'Sign in first.'; end if;
  e := public.confirmed_email();
  if not exists (select 1 from public.profiles where id = u.id) then
    select school_id into s from public.school_domains where domain = split_part(e, '@', 2);
    if s is not null then perform pg_advisory_xact_lock(hashtextextended(s::text, 0)); end if;
    r := case when e is null then 'Your e-mail address is not confirmed.' else public.account_refused(e) end;
    if r is not null then delete from auth.users where id = u.id; return jsonb_build_object('refused', r); end if;
    n := left(coalesce((select nullif(x.name, '') from public.school_teachers x where x.email = e), nullif(trim(u.raw_user_meta_data->>'full_name'), ''), nullif(trim(u.raw_user_meta_data->>'name'), ''), nullif(split_part(coalesce(u.email, ''), '@', 1), ''), 'Student'), 80);
    insert into public.profiles (id, name, seat_school) values (u.id, n, s) on conflict do nothing;
  end if;
  s := null; delete from public.school_teachers where email = e returning school_id into s;
  if s is not null then update public.profiles set school_id = s, role = case when role = 'admin' then role else 'teacher' end where id = u.id; end if;
  if exists (select 1 from public.admin_emails where email = e) then update public.profiles set role = 'admin' where id = u.id and role <> 'admin';
  else update public.profiles set role = case when school_id is null then 'student' else 'teacher' end::public.user_role where id = u.id and role = 'admin'; end if;
  return (select jsonb_build_object('id', p.id, 'name', p.name, 'role', p.role, 'locale', p.locale, 'email', u.email,
    'classes', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'role', m.role, 'show_points', c.show_points, 'show_grades', c.show_grades, 'show_tests', c.show_tests, 'show_photos', c.show_photos, 'hidden', m.hidden) order by m.joined_at desc)
      from public.class_members m join public.classes c on c.id = m.class_id where m.user_id = p.id and not c.archived), '[]'),
    'invites', coalesce((select jsonb_agg(jsonb_build_object('class_id', c.id, 'name', c.name, 'teacher', t.name)) from public.class_emails x join public.classes c on c.id = x.class_id
      left join public.profiles t on t.id = c.created_by where x.email = e and not c.archived), '[]'))
    from public.profiles p where p.id = u.id);
end $$;

-- ---------- 4 free trial and order ----------
-- Open for everybody, also without an account. It only writes a line for the administrator and gives no rights.
create function send_request(kind text, person text, school text, mail text, places int, lang text default 'en') returns void language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare m text := lower(trim(mail)); d text := split_part(lower(trim(mail)), '@', 2);
begin
  if kind not in ('trial', 'order') or coalesce(trim(person), '') = '' or coalesce(trim(school), '') = '' or m is null or m !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or places is null or places not between 1 and 5000 then raise exception 'The request is not complete.'; end if;
  if public.public_mail(d) then raise exception 'Use your school e-mail address.'; end if;
  if kind = 'trial' and exists (select 1 from public.school_domains x join public.licences l on l.school_id = x.school_id where x.domain = d) then raise exception 'Your school already had the free trial.'; end if;
  perform pg_advisory_xact_lock(hashtextextended('requests', 0));
  if (select count(*) from public.requests x where split_part(x.email, '@', 2) = d and x.email <> m) >= 5 or (select count(*) from public.requests) >= 300 then raise exception 'Too many requests. Try again tomorrow.'; end if;
  insert into public.requests (kind, name, school, email, seats, locale) values (send_request.kind, left(trim(person), 80), left(trim(send_request.school), 120), m, places, case when lang = 'sl' then 'sl' else 'en' end)
    on conflict (email, kind) do update set name = excluded.name, school = excluded.school, seats = excluded.seats, locale = excluded.locale, created_at = now();
end $$;
create function admin_requests() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Only for the administrator.'; end if;
  return coalesce((select jsonb_agg(to_jsonb(r) || jsonb_build_object('known', (select s.name from public.school_domains d join public.schools s on s.id = d.school_id where d.domain = split_part(r.email, '@', 2))) order by r.created_at) from public.requests r), '[]');
end $$;
-- Yes: the school, its address, the licence and the teacher in one step. A paid licence replaces the trial, classes and accounts stay.
create function admin_approve(request uuid, l_seats int, l_ends date, l_note text default '') returns uuid language plpgsql security definer set search_path = '' as $$
declare r public.requests; s uuid; d text;
begin
  if not public.is_admin() then raise exception 'Only for the administrator.'; end if;
  delete from public.requests where id = request returning * into r;
  if r.id is null then raise exception 'This request does not exist any more.'; end if;
  d := split_part(r.email, '@', 2); select school_id into s from public.school_domains where domain = d;
  if s is null then
    insert into public.schools (name) values (r.school) returning id into s;
    insert into public.school_domains (domain, school_id) values (d, s);
  end if;
  if r.kind = 'order' then update public.licences set active = false where school_id = s and plan = 'trial'; end if;
  insert into public.licences (school_id, plan, seats, ends_on, active, note) values (s, case r.kind when 'trial' then 'trial' else 'school' end, l_seats, l_ends, true, coalesce(l_note, ''));
  insert into public.school_teachers (email, school_id, name) values (r.email, s, r.name) on conflict (email) do update set school_id = excluded.school_id;
  return s;
end $$;
create function admin_decline(request uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Only for the administrator.'; end if;
  delete from public.requests where id = request;
end $$;
create function admin_save_domains(school uuid, list text[]) returns void language plpgsql security definer set search_path = '' as $$
declare d text; w text[] := '{}';
begin
  if not public.is_admin() then raise exception 'Only for the administrator.'; end if;
  foreach d in array coalesce(list, '{}') loop
    d := lower(regexp_replace(trim(d), '^.*@', '')); if d = '' then continue; end if;
    if d !~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$' or public.public_mail(d) then raise exception 'This is not the address of a school.'; end if;
    if exists (select 1 from public.school_domains x where x.domain = d and x.school_id <> school) then raise exception 'This address belongs to another school.'; end if;
    w := w || d;
  end loop;
  delete from public.school_domains x where x.school_id = school and x.domain <> all (w);
  insert into public.school_domains (domain, school_id) select distinct x, school from unnest(w) x on conflict do nothing;
end $$;
-- a place taken by somebody who is in no class can be given back; the account is deleted
create function admin_remove_account(person uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Only for the administrator.'; end if;
  delete from auth.users where id = person and exists (select 1 from public.profiles p where p.id = person and p.role = 'student') and not exists (select 1 from public.class_members m where m.user_id = person);
end $$;
create or replace function admin_overview() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Only for the administrator.'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'used', public.seats_used(s.id), 'seats', coalesce(public.licence_seats(s.id), 0),
      'domains', (select coalesce(jsonb_agg(d.domain order by d.domain), '[]') from public.school_domains d where d.school_id = s.id),
      'waiting', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'email', u.email) order by p.name), '[]') from public.profiles p join auth.users u on u.id = p.id where p.seat_school = s.id and p.role = 'student' and not exists (select 1 from public.class_members m where m.user_id = p.id)),
      'teachers', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'email', u.email) order by p.name), '[]') from public.profiles p join auth.users u on u.id = p.id where p.school_id = s.id and p.role in ('teacher', 'admin')),
      'licences', (select coalesce(jsonb_agg(to_jsonb(l) order by l.ends_on desc), '[]') from public.licences l where l.school_id = s.id)) order by s.name) from public.schools s), '[]');
end $$;
-- the teacher sees how long the licence runs and can order in time
create function my_licence() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('school', s.name, 'plan', l.plan, 'ends_on', l.ends_on, 'valid', public.licence_seats(s.id) is not null, 'seats', coalesce(public.licence_seats(s.id), 0), 'used', public.seats_used(s.id))
  from public.profiles p join public.schools s on s.id = p.school_id left join lateral (select x.plan, x.ends_on from public.licences x where x.school_id = s.id and x.active order by (current_date between x.starts_on and x.ends_on) desc, x.ends_on desc limit 1) l on true
  where p.id = auth.uid() and p.role in ('teacher', 'admin') $$;

-- ---------- 5 what the security test found ----------
-- A teacher who left the school could open the archived class again and go on with the licence of the school.
create or replace function class_open() returns trigger language plpgsql security definer set search_path = '' as $$
declare b text;
begin
  if old.archived and not new.archived then
    if auth.uid() is not null and (not public.is_teacher() or new.school_id is distinct from (select school_id from public.profiles where id = auth.uid())) then raise exception 'You can''t open this class. The licence belongs to another school.'; end if;
    perform pg_advisory_xact_lock(hashtextextended(coalesce(new.school_id, new.created_by, new.id)::text, 0));
    b := public.class_blocked(new.id); if b is not null then raise exception '%', b; end if;
  end if;
  return null;
end $$;
create or replace function admin_remove_teacher(teacher uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Only for the administrator.'; end if;
  update public.classes set archived = true where id in (select class_id from public.class_members where user_id = teacher and role = 'teacher');
  update public.profiles set school_id = null, seat_school = null, role = case when role = 'admin' then role else 'student' end where id = teacher;
end $$;
-- Changing the school closes the classes of the old one. The lock counts tries that come at the same moment.
create or replace function become_teacher(code text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare t public.teacher_codes;
begin
  if public.my_role() is null then raise exception 'Sign in first.'; end if;
  perform pg_advisory_xact_lock(hashtextextended('try' || auth.uid()::text, 0));
  if (select count(*) from public.join_tries where user_id = auth.uid() and at > now() - interval '10 minutes') >= 10
    then return jsonb_build_object('ok', false, 'error', 'Too many tries. Wait 10 minutes.'); end if;
  update public.teacher_codes x set uses_left = uses_left - 1 where x.code = upper(trim(become_teacher.code)) and uses_left > 0 and expires_at > now() returning * into t;
  if t.code is null then
    insert into public.join_tries (user_id) values (auth.uid());
    return jsonb_build_object('ok', false, 'error', 'This teacher code is wrong or too old.');
  end if;
  update public.classes c set archived = true where not c.archived and c.school_id is distinct from t.school_id and exists (select 1 from public.class_members m where m.class_id = c.id and m.user_id = auth.uid() and m.role = 'teacher');
  update public.profiles set school_id = t.school_id, role = case when role = 'admin' then role else 'teacher' end where id = auth.uid();
  return jsonb_build_object('ok', true);
end $$;
create or replace function join_class(code text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare c uuid; e text;
begin
  if public.my_role() is null then raise exception 'Sign in first.'; end if;
  perform pg_advisory_xact_lock(hashtextextended('try' || auth.uid()::text, 0));
  delete from public.join_tries where at < now() - interval '1 day';
  if (select count(*) from public.join_tries where user_id = auth.uid() and at > now() - interval '10 minutes') >= 10
    then return jsonb_build_object('ok', false, 'error', 'Too many tries. Wait 10 minutes.'); end if;
  select id into c from public.classes where join_code = upper(trim(code)) and not archived;
  if c is null then
    insert into public.join_tries (user_id) values (auth.uid());
    return jsonb_build_object('ok', false, 'error', 'There is no class with this code. Ask your teacher.');
  end if;
  e := public.add_student(c, auth.uid());
  return case when e is null then jsonb_build_object('ok', true, 'class_id', c) else jsonb_build_object('ok', false, 'error', e) end;
end $$;
-- "Download my data" gave the points of a test before the teacher returned it, and points and grades the class had turned off.
create or replace function export_me() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('profile', (select to_jsonb(p) from public.profiles p where id = auth.uid()),
    'email', (select email from auth.users where id = auth.uid()),
    'classes', (select jsonb_agg(jsonb_build_object('name', c.name, 'role', m.role, 'joined_at', m.joined_at, 'hidden', m.hidden)) from public.class_members m join public.classes c on c.id = m.class_id where m.user_id = auth.uid()),
    'drafts', (select jsonb_agg(to_jsonb(d)) from public.drafts d where student_id = auth.uid()),
    'submissions', (select jsonb_agg(to_jsonb(s) || jsonb_build_object('title', a.title, 'result', case when k.show_points and (a.kind = 'task' or g.submission_id is not null) then to_jsonb(r) end,
        'returned', to_jsonb(g) - 'graded_by' - case when k.show_points then '' else 'points' end - case when k.show_grades then '' else 'grade' end)) from public.submissions s
      join public.assignments a on a.id = s.assignment_id join public.classes k on k.id = a.class_id left join public.results r on r.submission_id = s.id left join public.grades g on g.submission_id = s.id where s.student_id = auth.uid()),
    'tasks', (select jsonb_agg(to_jsonb(t)) from public.tasks t where owner = auth.uid()),
    'tests', (select jsonb_agg(to_jsonb(x)) from public.test_starts x where student_id = auth.uid()),
    'invitations', (select jsonb_agg(c.name) from public.class_emails x join public.classes c on c.id = x.class_id where x.email = public.confirmed_email()),
    'given', (select jsonb_agg(jsonb_build_object('class', c.name, 'title', a.title, 'due_at', a.due_at)) from public.assignments a join public.classes c on c.id = a.class_id where c.created_by = auth.uid()),
    'requests', (select jsonb_agg(to_jsonb(q)) from public.requests q where q.email = public.confirmed_email()),
    'photo', (select data from public.photos where user_id = auth.uid())) $$;
-- Tests that the class turned off could still be read and started.
create function tests_on(c uuid) returns boolean language sql stable security definer set search_path = '' as $$ select show_tests from public.classes where id = c $$;
alter policy r on assignments using (teaches(class_id) or (in_class(class_id) and now() >= opens_at and (kind = 'task' or tests_on(class_id))));
create function test_allowed() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and not (select public.tests_on(class_id) from public.assignments where id = new.assignment_id) then raise exception 'This test is not in your classes.'; end if;
  return new;
end $$;
create trigger test_allowed before insert on test_starts for each row execute function test_allowed();
-- A program with tens of thousands of lines kept the checking function busy; one without a proper name could not be reviewed.
create function submission_shape() returns trigger language plpgsql set search_path = '' as $$
begin
  if coalesce(new.work->'main'->>'name', '') !~ '^[A-Za-z0-9][A-Za-z0-9 _.-]{0,39}$' or jsonb_typeof(new.work->'main'->'src') is distinct from 'string'
    or (length(new.work::text) - length(replace(new.work::text, '\n', ''))) / 2 > 5000 then raise exception 'The program is not valid.'; end if;
  return new;
end $$;
create trigger submission_shape before insert on submissions for each row execute function submission_shape();

-- ---------- rights ----------
revoke execute on all functions in schema public from public, anon;
grant execute on function ping(), send_request(text, text, text, text, int, text) to anon, authenticated;
revoke execute on function public_mail(text), has_seat(uuid, uuid), on_trial(uuid), trial_over(uuid), account_refused(text), before_user_created(jsonb), test_allowed(), submission_shape() from authenticated;
grant execute on function tests_on(uuid), my_licence(), admin_requests(), admin_approve(uuid, int, date, text), admin_decline(uuid), admin_save_domains(uuid, text[]), admin_remove_account(uuid) to authenticated;
grant usage on schema public to supabase_auth_admin;
grant execute on function before_user_created(jsonb) to supabase_auth_admin;
