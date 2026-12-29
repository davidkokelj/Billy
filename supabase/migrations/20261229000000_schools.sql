-- The school looks after itself: its first teacher is the administrator of the school. Places for teachers, several addresses of one school,
-- price and invoice of a licence, editing a task that was given. Asked for by David on 2026-12-28; the reasons are in docs/school/PROGRESS.md.

-- ---------- 1 addresses: "sts.example.si" exactly, or "*.example.si" with everything in front of it ----------
alter table school_domains add column sub boolean not null default false;
create function school_of(mail text) returns uuid language sql stable security definer set search_path = '' as $$
  select x.school_id from public.school_domains x, (select split_part(lower(trim(mail)), '@', 2) as d) m
  where x.domain = m.d or (x.sub and right(m.d, length(x.domain) + 1) = '.' || x.domain) order by length(x.domain) desc limit 1 $$;
create or replace function admin_save_domains(school uuid, list text[]) returns void language plpgsql security definer set search_path = '' as $$
declare d text; s boolean; w text[] := '{}'; ws text[] := '{}';
begin
  if not public.is_admin() then raise exception 'Only for the administrator.'; end if;
  perform pg_advisory_xact_lock(hashtextextended('domains', 0));
  foreach d in array coalesce(list, '{}') loop
    d := lower(regexp_replace(trim(d), '^.*@', '')); if d = '' then continue; end if;
    s := left(d, 2) = '*.'; if s then d := substr(d, 3); end if;
    if d !~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$' or public.public_mail(d) then raise exception 'This is not the address of a school.'; end if;
    -- "*.co.uk" or "*.arnes.si" would be thousands of schools
    if s and (d = 'arnes.si' or d ~ '^(ac|asso|co|com|edu|gob|gouv|gov|gv|k12|lg|ne|net|nom|or|org|sch|school)\.[a-z]{2,3}$') then raise exception 'This address is shared by many schools.'; end if;
    if exists (select 1 from public.school_domains x where x.school_id <> school and (x.domain = d or (s and right(x.domain, length(d) + 1) = '.' || d) or (x.sub and right(d, length(x.domain) + 1) = '.' || x.domain))) then raise exception 'This address belongs to another school.'; end if;
    w := w || d; if s then ws := ws || d; end if;
  end loop;
  delete from public.school_domains x where x.school_id = school and x.domain <> all (w);
  insert into public.school_domains (domain, school_id, sub) select distinct x, school, x = any (ws) from unnest(w) x on conflict (domain) do update set sub = excluded.sub where public.school_domains.sub <> excluded.sub;
end $$;
drop trigger log_domains on school_domains;
create trigger log_domains after insert or update or delete on school_domains for each row execute function public.write_admin_log();

-- ---------- 2 the administrator of the school ----------
alter table profiles add column manages boolean not null default false;      -- changed only by functions
-- the first teacher of a school gets it; who leaves the school loses it
create function first_teacher() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.school_id is null or new.role = 'student' then new.manages := false;
  elsif old.school_id is distinct from new.school_id or old.role = 'student' then
    perform pg_advisory_xact_lock(hashtextextended('lead' || new.school_id::text, 0));
    new.manages := not exists (select 1 from public.profiles p where p.school_id = new.school_id and p.id <> new.id and p.role in ('teacher', 'admin'));
  end if;
  return new;
end $$;
create trigger first_teacher before update of school_id, role on profiles for each row execute function public.first_teacher();
update profiles p set manages = true where p.id in (select distinct on (x.school_id) x.id from profiles x join auth.users u on u.id = x.id where x.school_id is not null and x.role in ('teacher', 'admin') order by x.school_id, u.created_at);
create function lead_school() returns uuid language sql stable security definer set search_path = '' as $$ select school_id from public.profiles where id = auth.uid() and manages and role in ('teacher', 'admin') $$;

create table school_blocked (                       -- accounts the school removed: the same address can't come back by itself
  email text primary key check (email = lower(email)), school_id uuid not null references schools on delete cascade
);
create index on school_blocked (school_id);

-- ---------- 3 licences: places for teachers, price, invoice ----------
alter table licences add column teachers int check (teachers between 1 and 1000),                -- null = no limit
  add column price numeric(10, 2) check (price >= 0), add column paid_on date;
create table licence_files (
  id uuid primary key default gen_random_uuid(), licence_id uuid not null references licences on delete cascade,
  name text not null check (length(trim(name)) between 1 and 120), type text not null check (type in ('application/pdf', 'image/jpeg', 'image/png')),
  data text not null check (length(data) between 1 and 4200000 and data ~ '^[A-Za-z0-9+/]+=*$'), added_at timestamptz not null default now()      -- base64, 3 MB
);
create index on licence_files (licence_id);
do $$ declare t text; begin
  foreach t in array array['school_blocked', 'licence_files'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;
create function log_file() returns trigger language plpgsql security definer set search_path = '' as $$
declare f uuid := case when tg_op = 'DELETE' then old.licence_id else new.licence_id end; s text;
begin
  select x.name into s from public.licences l join public.schools x on x.id = l.school_id where l.id = f;
  insert into public.admin_log (who, what, school, old, new) values (coalesce((select email from auth.users where id = auth.uid()), 'server'), 'licence_files', coalesce(s, ''),
    case when tg_op = 'DELETE' then jsonb_build_object('name', old.name) end, case when tg_op = 'INSERT' then jsonb_build_object('name', new.name) end);
  return null;
end $$;
create trigger log_files after insert or delete on licence_files for each row execute function public.log_file();

-- null = no limit. Without a valid licence the question does not come up: nobody can be added then
create function teacher_seats(school uuid) returns int language sql stable security definer set search_path = '' as
  $$ select case when bool_or(teachers is null) then null else sum(teachers)::int end from public.licences where school_id = school and active and current_date between starts_on and ends_on $$;
create function teachers_used(school uuid) returns int language sql stable security definer set search_path = '' as
  $$ select (select count(*) from public.profiles where school_id = school and role = 'teacher')::int + (select count(*) from public.school_teachers where school_id = school)::int $$;

drop function admin_save_licence(uuid, int, date, date, boolean, text, text, uuid);
create function admin_save_licence(school uuid, l_seats int, l_ends date, l_starts date default current_date, l_active boolean default true, l_plan text default 'beta', l_note text default '', licence uuid default null, l_teachers int default null, l_price numeric default null, l_paid date default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare i uuid := coalesce(licence, gen_random_uuid());
begin
  if not public.is_admin() then raise exception 'Only for the administrator.'; end if;
  if exists (select 1 from public.licences where id = i and school_id <> school) then raise exception 'This licence belongs to another school.'; end if;
  insert into public.licences (id, school_id, plan, seats, starts_on, ends_on, active, note, teachers, price, paid_on) values (i, school, l_plan, l_seats, l_starts, l_ends, l_active, l_note, l_teachers, l_price, l_paid)
    on conflict (id) do update set plan = excluded.plan, seats = excluded.seats, starts_on = excluded.starts_on, ends_on = excluded.ends_on, active = excluded.active, note = excluded.note, teachers = excluded.teachers, price = excluded.price, paid_on = excluded.paid_on;
  return i;
end $$;
create function admin_delete_licence(licence uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Only for the administrator.'; end if;
  delete from public.licences where id = licence;
end $$;
-- only a school nobody uses: classes and accounts are never deleted with it
create function admin_delete_school(school uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Only for the administrator.'; end if;
  if exists (select 1 from public.classes where school_id = school) or exists (select 1 from public.profiles where school_id = school or seat_school = school) then raise exception 'This school still has classes or accounts.'; end if;
  delete from public.schools where id = school;
end $$;
create function admin_add_file(licence uuid, file_name text, file_type text, file_data text) returns uuid language plpgsql security definer set search_path = '' as $$
declare i uuid;
begin
  if not public.is_admin() then raise exception 'Only for the administrator.'; end if;
  if (select count(*) from public.licence_files where licence_id = licence) >= 10 then raise exception 'A licence can have 10 files.'; end if;
  insert into public.licence_files (licence_id, name, type, data) values (licence, left(trim(file_name), 120), file_type, file_data) returning id into i; return i;
end $$;
create function admin_file(file uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Only for the administrator.'; end if;
  return (select jsonb_build_object('name', name, 'type', type, 'data', data) from public.licence_files where id = file);
end $$;
create function admin_delete_file(file uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Only for the administrator.'; end if;
  delete from public.licence_files where id = file;
end $$;

-- ---------- 4 teachers come by their address, not by a code ----------
-- A teacher code made a teacher out of any account that had it. The website makes no codes any more, and the old ones end here.
update teacher_codes set uses_left = 0;
create or replace function become_teacher(code text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare t public.teacher_codes; m int;
begin
  if public.my_role() is null then raise exception 'Sign in first.'; end if;
  perform pg_advisory_xact_lock(hashtextextended('try' || auth.uid()::text, 0));
  if (select count(*) from public.join_tries where user_id = auth.uid() and at > now() - interval '10 minutes') >= 10
    then return jsonb_build_object('ok', false, 'error', 'Too many tries. Wait 10 minutes.'); end if;
  select * into t from public.teacher_codes x where x.code = upper(trim(become_teacher.code)) and uses_left > 0 and expires_at > now() for update;
  -- somebody who is a student in a class stays one
  if t.code is null or exists (select 1 from public.class_members where user_id = auth.uid() and role = 'student') then
    insert into public.join_tries (user_id) values (auth.uid());
    return jsonb_build_object('ok', false, 'error', 'This teacher code is wrong or too old.');
  end if;
  perform pg_advisory_xact_lock(hashtextextended('teachers' || t.school_id::text, 0)); m := public.teacher_seats(t.school_id);
  if m is not null and public.teachers_used(t.school_id) >= m then return jsonb_build_object('ok', false, 'error', 'All places for teachers are taken.'); end if;
  update public.teacher_codes x set uses_left = uses_left - 1 where x.code = t.code;
  update public.classes c set archived = true where not c.archived and c.school_id is distinct from t.school_id and exists (select 1 from public.class_members m where m.class_id = c.id and m.user_id = auth.uid() and m.role = 'teacher');
  update public.profiles set school_id = t.school_id, role = case when role = 'admin' then role else 'teacher' end where id = auth.uid();
  return jsonb_build_object('ok', true);
end $$;
-- the address waits in school_teachers until its owner signs in
create function put_teacher(school uuid, mail text, person text) returns void language plpgsql security definer set search_path = '' as $$
declare e text := lower(trim(mail)); p public.profiles; m int;
begin
  if e is null or e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(e) > 200 then raise exception 'This is not an e-mail address.'; end if;
  perform pg_advisory_xact_lock(hashtextextended('teachers' || school::text, 0));
  if public.licence_seats(school) is null then raise exception 'Your school has no valid licence.'; end if;
  select x.* into p from public.profiles x join auth.users u on u.id = x.id where lower(u.email) = e;
  if p.role <> 'student' and p.school_id = school then raise exception 'This person is already a teacher.'; end if;
  if (p.school_id is not null and p.school_id <> school) or exists (select 1 from public.school_teachers x where x.email = e and x.school_id <> school) then raise exception 'This person is a teacher at another school.'; end if;
  m := public.teacher_seats(school);
  if m is not null and public.teachers_used(school) >= m and not exists (select 1 from public.school_teachers x where x.email = e) then raise exception 'All places for teachers are taken.'; end if;
  delete from public.school_blocked b where b.email = e and b.school_id = school;
  insert into public.school_teachers (email, school_id, name) values (e, school, left(coalesce(trim(person), ''), 80)) on conflict (email) do update set name = excluded.name;
end $$;
-- somebody stops being a teacher. The classes go on with another teacher, otherwise they are closed as before
create function drop_teacher(teacher uuid) returns void language plpgsql security definer set search_path = '' as $$
declare s uuid; l uuid; c uuid; o uuid;
begin
  select school_id into s from public.profiles where id = teacher;
  select id into l from public.profiles where school_id = s and manages and id <> teacher limit 1;
  for c in select class_id from public.class_members where user_id = teacher and role = 'teacher' loop
    select user_id into o from public.class_members where class_id = c and role = 'teacher' and user_id <> teacher limit 1;
    if o is null and l is not null and exists (select 1 from public.classes where id = c and school_id = s) then
      insert into public.class_members (class_id, user_id, role) values (c, l, 'teacher') on conflict (class_id, user_id) do update set role = 'teacher'; o := l;
    end if;
    if o is null then update public.classes set archived = true where id = c;
    else update public.classes set created_by = o where id = c and created_by = teacher; delete from public.class_members where class_id = c and user_id = teacher; end if;
  end loop;
  update public.profiles set school_id = null, seat_school = null, role = case when role = 'admin' then role else 'student' end where id = teacher;
end $$;
create or replace function admin_remove_teacher(teacher uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Only for the administrator.'; end if;
  perform public.drop_teacher(teacher);
end $$;
create function admin_add_teacher(school uuid, mail text, person text default '') returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Only for the administrator.'; end if;
  perform public.put_teacher(school, mail, person);
end $$;
create function admin_drop_invite(mail text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Only for the administrator.'; end if;
  delete from public.school_teachers where email = lower(trim(mail));
end $$;
create function admin_set_lead(teacher uuid) returns void language plpgsql security definer set search_path = '' as $$
declare s uuid;
begin
  if not public.is_admin() then raise exception 'Only for the administrator.'; end if;
  select school_id into s from public.profiles where id = teacher and role in ('teacher', 'admin'); if s is null then raise exception 'This person is not a teacher.'; end if;
  update public.profiles set manages = id = teacher where school_id = s;
end $$;

-- ---------- 5 what the administrator of a school can do ----------
create function school_people() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare s uuid := public.lead_school();
begin
  if s is null then raise exception 'Only for the administrator of the school.'; end if;
  return jsonb_build_object('name', (select name from public.schools where id = s), 'valid', public.licence_seats(s) is not null,
    'seats', coalesce(public.licence_seats(s), 0), 'used', public.seats_used(s), 'teacher_seats', public.teacher_seats(s), 'teachers_used', public.teachers_used(s),
    'domains', (select coalesce(jsonb_agg(case when d.sub then '*.' else '' end || d.domain order by d.domain), '[]') from public.school_domains d where d.school_id = s),
    'teachers', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'email', u.email, 'manages', p.manages) order by p.manages desc, p.name), '[]') from public.profiles p join auth.users u on u.id = p.id where p.school_id = s and p.role in ('teacher', 'admin')),
    'invited', (select coalesce(jsonb_agg(jsonb_build_object('email', x.email, 'name', x.name) order by x.email), '[]') from public.school_teachers x where x.school_id = s),
    'students', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'email', u.email,
        'classes', (select coalesce(jsonb_agg(c.name order by c.name), '[]') from public.class_members m join public.classes c on c.id = m.class_id where m.user_id = p.id and c.school_id = s and not c.archived)) order by p.name), '[]')
      from public.profiles p join auth.users u on u.id = p.id where public.student_of(p.id, s)),
    'classes', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'students', (select count(*) from public.class_members m where m.class_id = c.id and m.role = 'student'),
        'teachers', (select coalesce(jsonb_agg(m.user_id), '[]') from public.class_members m where m.class_id = c.id and m.role = 'teacher')) order by c.name), '[]') from public.classes c where c.school_id = s and not c.archived),
    'blocked', (select coalesce(jsonb_agg(b.email order by b.email), '[]') from public.school_blocked b where b.school_id = s));
end $$;
-- a student this school may remove: the place is from this school, or all classes are
create function student_of(person uuid, school uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p where p.id = person and p.role = 'student' and (p.seat_school = school or (p.seat_school is null
    and exists (select 1 from public.class_members m join public.classes c on c.id = m.class_id where m.user_id = p.id and c.school_id = school)
    and not exists (select 1 from public.class_members m join public.classes c on c.id = m.class_id where m.user_id = p.id and c.school_id is distinct from school)))) $$;
create function school_add_teacher(mail text, person text default '') returns void language plpgsql security definer set search_path = '' as $$
declare s uuid := public.lead_school();
begin
  if s is null then raise exception 'Only for the administrator of the school.'; end if;
  if public.school_of(mail) is distinct from s then raise exception 'This address is not from your school.'; end if;
  perform public.put_teacher(s, mail, person);
end $$;
create function school_drop_invite(mail text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if public.lead_school() is null then raise exception 'Only for the administrator of the school.'; end if;
  delete from public.school_teachers where email = lower(trim(mail)) and school_id = public.lead_school();
end $$;
create function school_remove_teacher(teacher uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  if public.lead_school() is null then raise exception 'Only for the administrator of the school.'; end if;
  if teacher = auth.uid() or not exists (select 1 from public.profiles where id = teacher and school_id = public.lead_school() and role = 'teacher') then raise exception 'This person is not a teacher.'; end if;
  perform public.drop_teacher(teacher);
end $$;
-- the account is deleted with everything in it, and the address can't make a new one
create function school_remove_student(person uuid) returns void language plpgsql security definer set search_path = '' as $$
declare s uuid := public.lead_school();
begin
  if s is null then raise exception 'Only for the administrator of the school.'; end if;
  if not public.student_of(person, s) then raise exception 'This student is not from your school.'; end if;
  insert into public.school_blocked (email, school_id) select lower(email), s from auth.users where id = person on conflict (email) do update set school_id = excluded.school_id;
  delete from auth.users where id = person;
end $$;
create function school_unblock(mail text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if public.lead_school() is null then raise exception 'Only for the administrator of the school.'; end if;
  delete from public.school_blocked where email = lower(trim(mail)) and school_id = public.lead_school();
end $$;
-- several teachers in one class
create function school_class_teacher(class uuid, teacher uuid, teaches boolean) returns void language plpgsql security definer set search_path = '' as $$
declare s uuid := public.lead_school(); o uuid;
begin
  if s is null then raise exception 'Only for the administrator of the school.'; end if;
  perform 1 from public.classes where id = class and school_id = s for update; if not found then raise exception 'This class is not in your school.'; end if;
  if teaches then
    if not exists (select 1 from public.profiles where id = teacher and school_id = s and role in ('teacher', 'admin')) then raise exception 'This person is not a teacher.'; end if;
    insert into public.class_members (class_id, user_id, role) values (class, teacher, 'teacher') on conflict (class_id, user_id) do update set role = 'teacher';
  else
    select user_id into o from public.class_members where class_id = class and role = 'teacher' and user_id <> teacher limit 1;
    if o is null then raise exception 'A class needs a teacher.'; end if;
    update public.classes set created_by = o where id = class and created_by = teacher;
    delete from public.class_members where class_id = class and user_id = teacher and role = 'teacher';
  end if;
end $$;
-- with several teachers in a class: nobody throws out a colleague or deletes the class of somebody else
alter policy d on class_members using ((teaches(class_id) and role = 'student') or (user_id = (select auth.uid()) and role = 'student'));
create or replace function delete_class(class uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.teaches(class) then raise exception 'This is not your class.'; end if;
  if not exists (select 1 from public.classes where id = class and archived) then raise exception 'Archive the class first.'; end if;
  if not exists (select 1 from public.classes where id = class and (created_by is null or created_by = auth.uid() or school_id = public.lead_school())) then raise exception 'Only the teacher who made the class can delete it.'; end if;
  delete from public.classes where id = class;      -- with all tasks, programs and points of the class
end $$;

-- ---------- 6 who may have an account, who may join ----------
create or replace function account_refused(mail text) returns text language plpgsql stable security definer set search_path = '' as $$
declare s uuid; n int;
begin
  mail := lower(trim(mail));
  if exists (select 1 from public.admin_emails where email = mail) then return null; end if;
  if exists (select 1 from public.school_blocked where email = mail) then return 'Your school removed this account.'; end if;
  select school_id into s from public.school_teachers where email = mail;
  if s is not null and public.licence_seats(s) is not null then return null; end if;
  s := public.school_of(mail);
  if s is null then return 'Your school does not use RoboDisce yet.'; end if;
  n := public.licence_seats(s);
  if n is null then return 'Your school has no valid licence.'; end if;
  if public.seats_used(s) >= n then return 'All places of your school are taken.'; end if;
  return null;
end $$;
create or replace function start_account() returns jsonb language plpgsql security definer set search_path = '' as $$
declare u auth.users; e text; n text; r text; s uuid;
begin
  select * into u from auth.users where id = auth.uid();
  if u.id is null then raise exception 'Sign in first.'; end if;
  e := public.confirmed_email();
  if not exists (select 1 from public.profiles where id = u.id) then
    s := public.school_of(e);
    if s is not null then perform pg_advisory_xact_lock(hashtextextended(s::text, 0)); end if;
    r := case when e is null then 'Your e-mail address is not confirmed.' else public.account_refused(e) end;
    if r is not null then delete from auth.users where id = u.id; return jsonb_build_object('refused', r); end if;
    n := left(coalesce((select nullif(x.name, '') from public.school_teachers x where x.email = e), nullif(trim(u.raw_user_meta_data->>'full_name'), ''), nullif(trim(u.raw_user_meta_data->>'name'), ''), nullif(split_part(coalesce(u.email, ''), '@', 1), ''), 'Student'), 80);
    insert into public.profiles (id, name, seat_school) values (u.id, n, s) on conflict do nothing;
  end if;
  s := null; delete from public.school_teachers where email = e returning school_id into s;
  if s is not null then
    update public.classes c set archived = true where not c.archived and c.school_id is distinct from s and exists (select 1 from public.class_members m where m.class_id = c.id and m.user_id = u.id and m.role = 'teacher');
    update public.profiles set school_id = s, role = case when role = 'admin' then role else 'teacher' end where id = u.id;
  end if;
  if exists (select 1 from public.admin_emails where email = e) then update public.profiles set role = 'admin' where id = u.id and role <> 'admin';
  else update public.profiles set role = case when school_id is null then 'student' else 'teacher' end::public.user_role where id = u.id and role = 'admin'; end if;
  return (select jsonb_build_object('id', p.id, 'name', p.name, 'role', p.role, 'manages', p.manages, 'locale', p.locale, 'email', u.email,
    'classes', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'role', m.role, 'show_points', c.show_points, 'show_grades', c.show_grades, 'show_tests', c.show_tests, 'show_photos', c.show_photos, 'hidden', m.hidden) order by m.joined_at desc)
      from public.class_members m join public.classes c on c.id = m.class_id where m.user_id = p.id and not c.archived), '[]'),
    'invites', coalesce((select jsonb_agg(jsonb_build_object('class_id', c.id, 'name', c.name, 'teacher', t.name)) from public.class_emails x join public.classes c on c.id = x.class_id
      left join public.profiles t on t.id = c.created_by where x.email = e and not c.archived), '[]'))
    from public.profiles p where p.id = u.id);
end $$;
-- a class of a school takes only students with an address of this school
alter function add_student(uuid, uuid) rename to add_student_seat;
create function add_student(c uuid, u uuid) returns text language plpgsql security definer set search_path = '' as $$
declare s uuid;
begin
  select school_id into s from public.classes where id = c;
  if s is not null and exists (select 1 from public.school_domains where school_id = s) and not exists (select 1 from public.class_members where class_id = c and user_id = u)
    and public.school_of((select email from auth.users where id = u)) is distinct from s then return 'This class is from another school.'; end if;
  return public.add_student_seat(c, u);
end $$;

create or replace function send_request(kind text, person text, school text, mail text, places int, lang text default 'en') returns void language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare m text := lower(trim(mail)); d text := split_part(lower(trim(mail)), '@', 2);
begin
  if kind not in ('trial', 'order') or coalesce(trim(person), '') = '' or coalesce(trim(school), '') = '' or m is null or m !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or places is null or places not between 1 and 5000 then raise exception 'The request is not complete.'; end if;
  if public.public_mail(d) then raise exception 'Use your school e-mail address.'; end if;
  if kind = 'trial' and exists (select 1 from public.licences l where l.school_id = public.school_of(m)) then raise exception 'Your school already had the free trial.'; end if;
  perform pg_advisory_xact_lock(hashtextextended('requests', 0));
  if (select count(*) from public.requests x where split_part(x.email, '@', 2) = d and x.email <> m) >= 5 or (select count(*) from public.requests) >= 300 then raise exception 'Too many requests. Try again tomorrow.'; end if;
  insert into public.requests (kind, name, school, email, seats, locale) values (send_request.kind, left(trim(person), 80), left(trim(send_request.school), 120), m, places, case when lang = 'sl' then 'sl' else 'en' end)
    on conflict (email, kind) do update set name = excluded.name, school = excluded.school, seats = excluded.seats, locale = excluded.locale, created_at = now();
end $$;
create or replace function admin_requests() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Only for the administrator.'; end if;
  return coalesce((select jsonb_agg(to_jsonb(r) || jsonb_build_object('known', (select s.name from public.schools s where s.id = public.school_of(r.email))) order by r.created_at) from public.requests r), '[]');
end $$;
drop function admin_approve(uuid, int, date, text);
create function admin_approve(request uuid, l_seats int, l_ends date, l_note text default '', l_teachers int default null, l_price numeric default null) returns uuid language plpgsql security definer set search_path = '' as $$
declare r public.requests; s uuid; d text;
begin
  if not public.is_admin() then raise exception 'Only for the administrator.'; end if;
  delete from public.requests where id = request returning * into r;
  if r.id is null then raise exception 'This request does not exist any more.'; end if;
  d := split_part(r.email, '@', 2); s := public.school_of(r.email);
  if s is null then
    insert into public.schools (name) values (r.school) returning id into s;
    insert into public.school_domains (domain, school_id) values (d, s);
  end if;
  if r.kind = 'order' then update public.licences set active = false where school_id = s and plan = 'trial'; end if;
  insert into public.licences (school_id, plan, seats, ends_on, active, note, teachers, price) values (s, case r.kind when 'trial' then 'trial' else 'school' end, l_seats, l_ends, true, coalesce(l_note, ''), l_teachers, l_price);
  -- anybody can type any address, also a student, so an order makes a teacher only where the school has none yet, and never out of an account that is already there.
  -- Further teachers are added by the administrator of the school
  if not exists (select 1 from public.profiles p join auth.users u on u.id = p.id where lower(u.email) = r.email)
    and not exists (select 1 from public.profiles p where p.school_id = s and p.role in ('teacher', 'admin')) and not exists (select 1 from public.school_teachers x where x.school_id = s)
    then insert into public.school_teachers (email, school_id, name) values (r.email, s, r.name) on conflict (email) do update set school_id = excluded.school_id; end if;
  return s;
end $$;

-- ---------- 7 the page of the administrator ----------
create or replace function admin_overview() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Only for the administrator.'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'used', public.seats_used(s.id), 'seats', coalesce(public.licence_seats(s.id), 0),
      'teacher_seats', public.teacher_seats(s.id), 'teachers_used', public.teachers_used(s.id),
      'classes', (select count(*) from public.classes c where c.school_id = s.id and not c.archived),
      'handed_in', (select count(*) from public.submissions x join public.assignments a on a.id = x.assignment_id join public.classes c on c.id = a.class_id where c.school_id = s.id and x.handed_in_at > now() - interval '30 days'),
      'domains', (select coalesce(jsonb_agg(case when d.sub then '*.' else '' end || d.domain order by d.domain), '[]') from public.school_domains d where d.school_id = s.id),
      'waiting', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'email', u.email) order by p.name), '[]') from public.profiles p join auth.users u on u.id = p.id where p.seat_school = s.id and p.role = 'student' and not exists (select 1 from public.class_members m where m.user_id = p.id)),
      'teachers', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'email', u.email, 'manages', p.manages) order by p.manages desc, p.name), '[]') from public.profiles p join auth.users u on u.id = p.id where p.school_id = s.id and p.role in ('teacher', 'admin')),
      'invited', (select coalesce(jsonb_agg(jsonb_build_object('email', x.email, 'name', x.name) order by x.email), '[]') from public.school_teachers x where x.school_id = s.id),
      'licences', (select coalesce(jsonb_agg(to_jsonb(l) || jsonb_build_object('files', (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name) order by f.added_at), '[]') from public.licence_files f where f.licence_id = l.id)) order by l.ends_on desc), '[]') from public.licences l where l.school_id = s.id)) order by s.name) from public.schools s), '[]');
end $$;
create or replace function my_licence() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('school', s.name, 'plan', l.plan, 'ends_on', l.ends_on, 'valid', public.licence_seats(s.id) is not null, 'seats', coalesce(public.licence_seats(s.id), 0), 'used', public.seats_used(s.id), 'teacher_seats', public.teacher_seats(s.id), 'teachers_used', public.teachers_used(s.id))
  from public.profiles p join public.schools s on s.id = p.school_id left join lateral (select x.plan, x.ends_on from public.licences x where x.school_id = s.id and x.active order by (current_date between x.starts_on and x.ends_on) desc, x.ends_on desc limit 1) l on true
  where p.id = auth.uid() and p.role in ('teacher', 'admin') $$;
-- the code from the phone counts for 12 hours, then it is asked again, also when the page stayed open
create or replace function second_step_missing() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status::text = 'verified')
    and (coalesce(auth.jwt()->>'aal', '') <> 'aal2' or not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(auth.jwt()->'amr') = 'array' then auth.jwt()->'amr' else '[]' end) x
      where x->>'method' = 'totp' and (x->>'timestamp')::numeric > extract(epoch from now() - interval '12 hours'))) $$;

-- ---------- 8 a teacher changes a task the class already has ----------
-- Words, due day and attempts any time. Points and checks only while nobody has handed in, the minutes of a test only before the first start.
create function edit_assignment(assignment uuid, name text, body text, due timestamptz, tries int default 3, mins int default null, pts jsonb default null, lang text default 'en') returns void language plpgsql security definer set search_path = '' as $$
declare a public.assignments; d jsonb; w jsonb; c jsonb; k jsonb := '[]'; n numeric; total numeric := 0; other boolean;
begin
  select * into a from public.assignments where id = assignment for update;
  if a.id is null or not public.teaches(a.class_id) then raise exception 'This is not your class.'; end if;
  if exists (select 1 from public.classes where id = a.class_id and archived) then raise exception 'This class is closed.'; end if;
  name := trim(name); body := trim(body);
  if coalesce(name, '') = '' or length(name) > 120 or coalesce(body, '') = '' or length(body) > 4000 then raise exception 'The task needs a name and a text.'; end if;
  d := a.definition; w := d || case when lang = 'sl' and jsonb_typeof(d->'sl') = 'object' then d->'sl' else '{}' end;
  other := name <> trim(w->>'title') or body <> trim(w->>'text');
  if other then d := (w - 'sl') || jsonb_build_object('title', name, 'text', body); end if;       -- the teacher's own words count for everybody
  if pts is not null then
    for c in select x from jsonb_array_elements(d->'checks') x loop
      if not pts ? (c->>'id') then continue; end if;
      if jsonb_typeof(pts->(c->>'id')) <> 'number' then raise exception 'The points are not valid.'; end if;
      n := (pts->>(c->>'id'))::numeric; if n < 0 or n > 100 or n <> trunc(n) then raise exception 'The points are not valid.'; end if;
      if c ? 'needs' and not pts ? (c->>'needs') then c := c - 'needs'; end if;
      k := k || jsonb_build_array(c || jsonb_build_object('points', n)); total := total + n;
    end loop;
    if total <= 0 then raise exception 'Choose at least one check with points.'; end if;
    if k <> d->'checks' then
      if exists (select 1 from public.submissions s where s.assignment_id = a.id) then raise exception 'Somebody has already handed in. The points stay as they are.'; end if;
      d := jsonb_set(d, '{checks}', k); a.max_points := total;
    end if;
  end if;
  if a.kind = 'test' and mins is not null and mins <> a.minutes then
    if mins not between 5 and 240 then raise exception 'Enter 5 to 240 minutes.'; end if;
    if exists (select 1 from public.test_starts t where t.assignment_id = a.id) then raise exception 'Somebody has already started the test.'; end if;
    a.minutes := mins;
  end if;
  update public.assignments x set title = case when other then name else x.title end, task_id = case when other then null else x.task_id end, definition = d, max_points = a.max_points, minutes = a.minutes, due_at = due,
    attempts = case when x.kind = 'test' then 1 else least(greatest(coalesce(tries, 50), 1), 50) end where x.id = a.id;
end $$;

-- ---------- rights ----------
revoke execute on all functions in schema public from public, anon;
grant execute on function ping(), send_request(text, text, text, text, int, text) to anon, authenticated;
revoke execute on function school_of(text), first_teacher(), lead_school(), log_file(), teacher_seats(uuid), teachers_used(uuid), put_teacher(uuid, text, text), drop_teacher(uuid), student_of(uuid, uuid), add_student(uuid, uuid), add_student_seat(uuid, uuid), start_account() from public, anon, authenticated;
grant execute on function admin_save_licence(uuid, int, date, date, boolean, text, text, uuid, int, numeric, date), admin_delete_licence(uuid), admin_delete_school(uuid), admin_add_file(uuid, text, text, text), admin_file(uuid), admin_delete_file(uuid),
  admin_add_teacher(uuid, text, text), admin_drop_invite(text), admin_set_lead(uuid), admin_approve(uuid, int, date, text, int, numeric),
  school_people(), school_add_teacher(text, text), school_drop_invite(text), school_remove_teacher(uuid), school_remove_student(uuid), school_unblock(text), school_class_teacher(uuid, uuid, boolean),
  edit_assignment(uuid, text, text, timestamptz, int, int, jsonb, text) to authenticated;
grant usage on schema public to supabase_auth_admin; grant execute on function before_user_created(jsonb) to supabase_auth_admin;
