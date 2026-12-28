-- RoboDisce: database for Supabase. Tested with tests/db.test.mjs against a real local Supabase.
-- Idea: the browser may read what row level security allows. Everything that decides points, roles, seats, licences,
-- deadlines or attempts goes through a function below, never through a plain insert.
-- Functions raise errors with a short text that the website may show as it is.

create type member_role as enum ('student', 'teacher');
create type user_role   as enum ('student', 'teacher', 'admin');

create table schools (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 120)
);
create table licences (                             -- one school may have several, for example one per school year
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references schools on delete cascade,
  plan text not null default 'beta' check (plan in ('beta', 'school')),
  seats int not null check (seats between 1 and 5000),   -- students, teachers are free
  starts_on date not null default current_date, ends_on date not null,
  active boolean not null default false, note text not null default '' check (length(note) <= 500),  -- for example the invoice number
  check (ends_on >= starts_on)
);
create table profiles (
  id uuid primary key references auth.users on delete cascade,
  school_id uuid references schools on delete set null,
  role user_role not null default 'student',        -- changed only by functions
  name text not null check (length(trim(name)) between 1 and 80),
  locale text not null default 'en' check (locale in ('en', 'sl'))
);
create table admin_emails (email text primary key check (email = lower(email)));   -- filled by tools/setup.mjs
create table teacher_codes (
  code text primary key, school_id uuid not null references schools on delete cascade,
  uses_left int not null default 1 check (uses_left >= 0), expires_at timestamptz not null default now() + interval '30 days'
);
create table classes (
  id uuid primary key default gen_random_uuid(),
  school_id uuid references schools on delete cascade,
  name text not null check (length(trim(name)) between 1 and 80),
  join_code text not null unique check (join_code ~ '^[A-HJ-NP-Z]{3}-[2-9]{3}$'),
  created_by uuid references profiles on delete set null,
  archived boolean not null default false,
  show_points boolean not null default true, show_grades boolean not null default true,
  show_tests boolean not null default true, show_photos boolean not null default false,
  created_at timestamptz not null default now()
);
create table class_members (
  class_id uuid references classes on delete cascade,
  user_id uuid references profiles on delete cascade,
  role member_role not null default 'student',
  hidden text[] not null default '{}' check (hidden <@ array['points', 'todo', 'done', 'grades', 'tests']),  -- blocks this person hides on the home page
  joined_at timestamptz not null default now(),
  primary key (class_id, user_id)
);
create table class_emails (                         -- addresses a teacher typed in; deleted when the person joins
  class_id uuid references classes on delete cascade,
  email text check (email = lower(email) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and length(email) <= 200),
  primary key (class_id, email)
);
create table join_tries (user_id uuid not null references profiles on delete cascade, at timestamptz not null default now());
create table photos (                               -- 256 x 256 px JPEG, made small in the browser
  user_id uuid primary key references profiles on delete cascade,
  data text not null check (data ~ '^data:image/jpeg;base64,[A-Za-z0-9+/=]+$' and length(data) <= 90000)
);
create table tasks (
  id uuid primary key default gen_random_uuid(),
  owner uuid default auth.uid() references profiles on delete cascade,   -- null = ready-made, every teacher can use it
  slug text unique, position int not null default 0,                     -- only for ready-made tasks
  title text not null check (length(trim(title)) between 1 and 120),
  definition jsonb not null check (definition->>'format' = 'armctrl-task' and jsonb_typeof(definition->'checks') = 'array' and length(definition::text) < 300000)
);
create table assignments (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references classes on delete cascade,
  task_id uuid references tasks on delete set null,
  kind text not null default 'task' check (kind in ('task', 'test')),
  minutes int check (minutes between 5 and 240),    -- tests only
  title text not null check (length(trim(title)) between 1 and 200), definition jsonb not null,   -- copy: later changes of the task don't change a running assignment
  max_points numeric not null,
  opens_at timestamptz not null default now(), due_at timestamptz,
  attempts int not null default 3 check (attempts between 1 and 50),
  late_allowed boolean not null default true,
  created_at timestamptz not null default now(),
  check ((kind = 'test') = (minutes is not null))
);
create table test_starts (
  assignment_id uuid references assignments on delete cascade, student_id uuid references profiles on delete cascade,
  started_at timestamptz not null default now(), primary key (assignment_id, student_id)
);
create table test_used (                            -- fingerprint of the address: deleting the account does not give a second try; goes away with the test
  assignment_id uuid references assignments on delete cascade, mail text, primary key (assignment_id, mail)
);
create table drafts (                               -- autosave
  assignment_id uuid references assignments on delete cascade,
  student_id uuid default auth.uid() references profiles on delete cascade,
  work jsonb not null check (length(work::text) < 200000), saved_at timestamptz not null default now(),
  primary key (assignment_id, student_id)
);
create table submissions (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references assignments on delete cascade,
  student_id uuid not null references profiles on delete cascade,
  attempt int not null, work jsonb not null, handed_in_at timestamptz not null default now(), late boolean not null,
  unique (assignment_id, student_id, attempt)
);
create table results (                              -- written by the function "check" only (service role)
  submission_id uuid primary key references submissions on delete cascade,
  points numeric not null, max numeric not null, report jsonb not null, engine_version text not null, checked_at timestamptz not null default now()
);
create table grades (                               -- written by return_points() only
  submission_id uuid primary key references submissions on delete cascade,
  points numeric not null check (points >= 0), grade int check (grade between 1 and 5),
  message text not null default '' check (length(message) <= 2000),
  redo boolean not null default false,              -- true = "Ask for changes"
  graded_by uuid references profiles on delete set null, returned_at timestamptz not null default now()
);
create index on licences (school_id); create index on classes (school_id); create index on classes (created_by);
create index on class_members (user_id); create index on class_emails (email); create index on join_tries (user_id, at);
create index on assignments (class_id); create index on submissions (student_id); create index on tasks (owner);

-- ---------- helpers (security definer: they read the tables without starting the policies again) ----------
create function my_role() returns public.user_role language sql stable security definer set search_path = '' as
  $$ select role from public.profiles where id = auth.uid() $$;
create function is_admin() returns boolean language sql stable security definer set search_path = '' as
  $$ select coalesce(public.my_role() = 'admin', false) $$;
create function is_teacher() returns boolean language sql stable security definer set search_path = '' as
  $$ select coalesce(public.my_role() in ('teacher', 'admin'), false) $$;
create function in_class(c uuid) returns boolean language sql stable security definer set search_path = '' as
  $$ select exists (select 1 from public.class_members m where m.class_id = c and m.user_id = auth.uid()) $$;
create function teaches(c uuid) returns boolean language sql stable security definer set search_path = '' as
  $$ select exists (select 1 from public.class_members m where m.class_id = c and m.user_id = auth.uid() and m.role = 'teacher') $$;
create function shares_class(u uuid) returns boolean language sql stable security definer set search_path = '' as
  $$ select exists (select 1 from public.class_members a join public.class_members b using (class_id)
     where a.user_id = auth.uid() and b.user_id = u and (a.role = 'teacher' or b.role = 'teacher')) $$;
create function class_of(a uuid) returns uuid language sql stable security definer set search_path = '' as
  $$ select class_id from public.assignments where id = a $$;
create function can_see_submission(s uuid) returns boolean language sql stable security definer set search_path = '' as
  $$ select exists (select 1 from public.submissions x join public.assignments a on a.id = x.assignment_id
     where x.id = s and (x.student_id = auth.uid() or public.teaches(a.class_id))) $$;
create function teaches_submission(s uuid) returns boolean language sql stable security definer set search_path = '' as
  $$ select exists (select 1 from public.submissions x join public.assignments a on a.id = x.assignment_id where x.id = s and public.teaches(a.class_id)) $$;
create function new_join_code() returns text language plpgsql volatile security definer set search_path = '' as $$
declare c text; l text := 'ABCDEFGHJKLMNPQRSTUVWXYZ';
begin
  loop
    c := ''; for i in 1..3 loop c := c || substr(l, 1 + floor(random() * 24)::int, 1); end loop;
    c := c || '-'; for i in 1..3 loop c := c || (2 + floor(random() * 8)::int)::text; end loop;
    exit when not exists (select 1 from public.classes where join_code = c);
  end loop;
  return c;
end $$;

-- ---------- licences ----------
-- Seats = different students in classes that are not archived. Without a valid licence: 1 class and 5 students per teacher.
create function licence_seats(school uuid) returns int language sql stable security definer set search_path = '' as
  $$ select sum(seats)::int from public.licences where school_id = school and active and current_date between starts_on and ends_on $$;
create function seats_used(school uuid) returns int language sql stable security definer set search_path = '' as
  $$ select count(distinct m.user_id)::int from public.class_members m join public.classes c on c.id = m.class_id
     where c.school_id = school and not c.archived and m.role = 'student' $$;
create function free_used(teacher uuid) returns int language sql stable security definer set search_path = '' as
  $$ select count(distinct m.user_id)::int from public.class_members m join public.classes c on c.id = m.class_id
     where c.created_by = teacher and not c.archived and m.role = 'student' $$;
-- null = everything is fine, otherwise the text for the teacher
create function class_blocked(c uuid) returns text language plpgsql stable security definer set search_path = '' as $$
declare k public.classes; s int;
begin
  select * into k from public.classes where id = c; s := public.licence_seats(k.school_id);
  if s is not null then
    if public.seats_used(k.school_id) > s then return 'There are more students than seats in the licence.'; end if;
    return null;
  end if;
  if (select count(*) from public.classes where created_by = k.created_by and not archived) > 1 or public.free_used(k.created_by) > 5
    then return 'The licence of this school has ended. Free is 1 class with 5 students.'; end if;
  return null;
end $$;
-- adds a student when there is a seat; the lock makes two people at the same moment wait for each other
create function add_student(c uuid, u uuid) returns text language plpgsql security definer set search_path = '' as $$
declare k public.classes; s int;
begin
  select * into k from public.classes where id = c and not archived;
  if k.id is null then return 'There is no class with this code. Ask your teacher.'; end if;
  if exists (select 1 from public.class_members where class_id = c and user_id = u) then return null; end if;
  perform pg_advisory_xact_lock(hashtextextended(coalesce(k.school_id, k.created_by, k.id)::text, 0));
  s := public.licence_seats(k.school_id);
  if s is not null then
    if public.seats_used(k.school_id) >= s and not exists (select 1 from public.class_members m join public.classes x on x.id = m.class_id
        where m.user_id = u and m.role = 'student' and x.school_id = k.school_id and not x.archived)
      then return 'This class is full. Ask your teacher.'; end if;
  elsif public.free_used(k.created_by) >= 5 and not exists (select 1 from public.class_members m join public.classes x on x.id = m.class_id
        where m.user_id = u and m.role = 'student' and x.created_by = k.created_by and not x.archived)
    then return 'This class is full. Ask your teacher.'; end if;
  insert into public.class_members (class_id, user_id, role) values (c, u, 'student') on conflict do nothing;
  return null;
end $$;

-- opening an archived class again needs free seats too
create function class_open() returns trigger language plpgsql security definer set search_path = '' as $$
declare b text;
begin
  if old.archived and not new.archived then
    perform pg_advisory_xact_lock(hashtextextended(coalesce(new.school_id, new.created_by, new.id)::text, 0));
    b := public.class_blocked(new.id); if b is not null then raise exception '%', b; end if;
  end if;
  return null;
end $$;
create trigger class_open after update of archived on classes for each row execute function class_open();
create function task_limit() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.owner is not null and (select count(*) from public.tasks where owner = new.owner) >= 200 then raise exception 'You can have 200 own tasks.'; end if;
  return new;
end $$;
create trigger task_limit before insert on tasks for each row execute function task_limit();

-- ---------- sign-in: the website calls this once after every sign-in ----------
-- Is the address really confirmed? Microsoft can send an address nobody checked, so it counts only with the claim xms_edov.
create function confirmed_email() returns text language sql stable security definer set search_path = '' as $$
  select lower(u.email) from auth.users u where u.id = auth.uid() and u.email_confirmed_at is not null and exists (
    select 1 from auth.identities i where i.user_id = u.id and lower(i.identity_data->>'email') = lower(u.email)
      and (i.provider in ('email', 'google') and coalesce((i.identity_data->>'email_verified')::boolean, false)
        or i.provider = 'azure' and coalesce(i.identity_data->'custom_claims'->>'xms_edov', '') in ('true', '1'))) $$;
create function start_session() returns jsonb language plpgsql security definer set search_path = '' as $$
declare u auth.users; e text; n text;
begin
  select * into u from auth.users where id = auth.uid();
  if u.id is null then raise exception 'Sign in first.'; end if;
  n := left(coalesce(nullif(trim(u.raw_user_meta_data->>'full_name'), ''), nullif(trim(u.raw_user_meta_data->>'name'), ''), nullif(split_part(coalesce(u.email, ''), '@', 1), ''), 'Student'), 80);
  insert into public.profiles (id, name) values (u.id, n) on conflict do nothing;
  e := public.confirmed_email();
  if exists (select 1 from public.admin_emails where email = e) then update public.profiles set role = 'admin' where id = u.id and role <> 'admin';
  else update public.profiles set role = case when school_id is null then 'student' else 'teacher' end::public.user_role where id = u.id and role = 'admin'; end if;
  return (select jsonb_build_object('id', p.id, 'name', p.name, 'role', p.role, 'locale', p.locale, 'email', u.email,
    'classes', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'role', m.role, 'show_points', c.show_points, 'show_grades', c.show_grades, 'show_tests', c.show_tests, 'show_photos', c.show_photos, 'hidden', m.hidden) order by m.joined_at desc)
      from public.class_members m join public.classes c on c.id = m.class_id where m.user_id = p.id and not c.archived), '[]'),
    'invites', coalesce((select jsonb_agg(jsonb_build_object('class_id', c.id, 'name', c.name, 'teacher', t.name)) from public.class_emails x join public.classes c on c.id = x.class_id
      left join public.profiles t on t.id = c.created_by where x.email = e and not c.archived), '[]'))
    from public.profiles p where p.id = u.id);
end $$;
-- the person decides: a teacher can't pull anybody into a class
create function answer_invite(class uuid, accept boolean) returns jsonb language plpgsql security definer set search_path = '' as $$
declare m text := public.confirmed_email(); e text;
begin
  if public.my_role() is null or not exists (select 1 from public.class_emails where class_id = class and email = m) then return jsonb_build_object('ok', false, 'error', 'There is no invitation.'); end if;
  if accept then e := public.add_student(class, auth.uid()); if e is not null then return jsonb_build_object('ok', false, 'error', e); end if; end if;
  delete from public.class_emails where class_id = class and email = m; return jsonb_build_object('ok', true, 'class_id', class);
end $$;

-- answers with {ok, class_id} or {ok: false, error}: an exception would also undo the counting of the tries
create function join_class(code text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare c uuid; e text;
begin
  if public.my_role() is null then raise exception 'Sign in first.'; end if;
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
create function become_teacher(code text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare t public.teacher_codes;
begin
  if public.my_role() is null then raise exception 'Sign in first.'; end if;
  if (select count(*) from public.join_tries where user_id = auth.uid() and at > now() - interval '10 minutes') >= 10
    then return jsonb_build_object('ok', false, 'error', 'Too many tries. Wait 10 minutes.'); end if;
  update public.teacher_codes x set uses_left = uses_left - 1 where x.code = upper(trim(become_teacher.code)) and uses_left > 0 and expires_at > now() returning * into t;
  if t.code is null then
    insert into public.join_tries (user_id) values (auth.uid());
    return jsonb_build_object('ok', false, 'error', 'This teacher code is wrong or too old.');
  end if;
  update public.profiles set school_id = t.school_id, role = case when role = 'admin' then role else 'teacher' end where id = auth.uid();
  return jsonb_build_object('ok', true);
end $$;

-- ---------- teacher ----------
create function create_class(class_name text) returns uuid language plpgsql security definer set search_path = '' as $$
declare c uuid; s uuid;
begin
  if not public.is_teacher() then raise exception 'Only a teacher can create a class.'; end if;
  select school_id into s from public.profiles where id = auth.uid();
  perform pg_advisory_xact_lock(hashtextextended(coalesce(s, auth.uid())::text, 0));
  if (select count(*) from public.classes where created_by = auth.uid()) >= 100 then raise exception 'Delete old classes first.'; end if;
  if public.licence_seats(s) is null and exists (select 1 from public.classes where created_by = auth.uid() and not archived)
    then raise exception 'Without a licence you can have 1 class.'; end if;
  insert into public.classes (school_id, name, join_code, created_by) values (s, trim(class_name), public.new_join_code(), auth.uid()) returning id into c;
  insert into public.class_members (class_id, user_id, role) values (c, auth.uid(), 'teacher');
  return c;
end $$;
create function replace_code(class uuid) returns text language plpgsql security definer set search_path = '' as $$
declare c text := public.new_join_code();
begin
  if not public.teaches(class) then raise exception 'This is not your class.'; end if;
  update public.classes set join_code = c where id = class; return c;
end $$;
-- returns the number of new addresses; unusable lines are left out
create function add_emails(class uuid, list text[]) returns int language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if not public.teaches(class) then raise exception 'This is not your class.'; end if;
  if cardinality(list) > 200 then raise exception 'At most 200 addresses at once.'; end if;
  insert into public.class_emails select distinct class, lower(trim(x)) from unnest(list) x where lower(trim(x)) ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and length(trim(x)) <= 200 on conflict do nothing;
  get diagnostics n = row_count; return n;
end $$;
create function assign(class uuid, task uuid, due timestamptz default null, attempts int default 3, kind text default 'task', minutes int default null, late boolean default true) returns uuid
language plpgsql security definer set search_path = '' as $$
declare t public.tasks; a uuid; b text;
begin
  if not public.teaches(class) then raise exception 'This is not your class.'; end if;
  if exists (select 1 from public.classes where id = class and archived) then raise exception 'This class is closed.'; end if;
  if (select count(*) from public.assignments where class_id = class) >= 200 then raise exception 'A class can have 200 tasks.'; end if;
  b := public.class_blocked(class); if b is not null then raise exception '%', b; end if;
  select * into t from public.tasks where id = task and (owner is null or owner = auth.uid());
  if t.id is null then raise exception 'This task does not exist.'; end if;
  if assign.kind = 'test' and t.owner is null then raise exception 'Ready-made tasks are public. Make your own copy for a test.'; end if;
  insert into public.assignments (class_id, task_id, kind, minutes, title, definition, max_points, due_at, attempts, late_allowed)
    values (class, t.id, assign.kind, case when assign.kind = 'test' then assign.minutes end, t.title, t.definition,
      (select coalesce(sum((x->>'points')::numeric), 0) from jsonb_array_elements(t.definition->'checks') x), due,
      case when assign.kind = 'test' then 1 else least(greatest(coalesce(assign.attempts, 50), 1), 50) end, assign.kind <> 'test' and late) returning id into a;
  return a;
end $$;
create function return_points(submission uuid, p numeric, g int default null, msg text default '', ask_changes boolean default false) returns void language plpgsql security definer set search_path = '' as $$
declare a public.assignments; k public.classes;
begin
  select x.* into a from public.submissions s join public.assignments x on x.id = s.assignment_id where s.id = submission;
  if a.id is null or not public.teaches(a.class_id) then raise exception 'This program is not from your class.'; end if;
  if p is null or p < 0 or p > a.max_points then raise exception 'Enter points from 0 to %.', a.max_points; end if;
  select * into k from public.classes where id = a.class_id;
  insert into public.grades values (submission, p, case when k.show_grades and not ask_changes then g end, coalesce(msg, ''), ask_changes, auth.uid(), now())
    on conflict (submission_id) do update set points = excluded.points, grade = excluded.grade, message = excluded.message, redo = excluded.redo, graded_by = excluded.graded_by, returned_at = now();
end $$;

-- ---------- student ----------
-- The text of a task is only given out here. A test is given out after start_test(), so nobody reads it before.
create function start_test(assignment uuid) returns timestamptz language plpgsql security definer set search_path = '' as $$
declare a public.assignments; t timestamptz;
begin
  select * into a from public.assignments where id = assignment;
  if a.id is null or a.kind <> 'test' or not public.in_class(a.class_id) or public.teaches(a.class_id) then raise exception 'This test is not in your classes.'; end if;
  if exists (select 1 from public.classes where id = a.class_id and archived) then raise exception 'This class is closed.'; end if;
  if now() < a.opens_at then raise exception 'The test is not open yet.'; end if;
  select started_at into t from public.test_starts where assignment_id = a.id and student_id = auth.uid();
  if t is null then
    if a.due_at is not null and now() > a.due_at then raise exception 'Time is over.'; end if;
    insert into public.test_used select a.id, md5(lower(coalesce(email, id::text))) from auth.users where id = auth.uid() on conflict do nothing;
    if not found then raise exception 'You have already done this test.'; end if;
    insert into public.test_starts (assignment_id, student_id) values (a.id, auth.uid()) returning started_at into t;
  end if;
  return t + make_interval(mins => a.minutes);
end $$;
create function open_assignment(assignment uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare a public.assignments; t timestamptz;
begin
  select * into a from public.assignments where id = assignment;
  if a.id is null or not public.in_class(a.class_id) then raise exception 'This task is not in your classes.'; end if;
  if not public.teaches(a.class_id) then
    if now() < a.opens_at then raise exception 'The task is not open yet.'; end if;
    if a.kind = 'test' then
      select started_at into t from public.test_starts where assignment_id = a.id and student_id = auth.uid();
      if t is null then raise exception 'Start the test first.'; end if;
    end if;
  end if;
  return jsonb_build_object('id', a.id, 'title', a.title, 'kind', a.kind, 'definition', a.definition, 'due_at', a.due_at, 'attempts', a.attempts,
    'ends_at', t + make_interval(mins => a.minutes),
    'used', (select count(*) from public.submissions where assignment_id = a.id and student_id = auth.uid()),
    'draft', (select work from public.drafts where assignment_id = a.id and student_id = auth.uid()));
end $$;
create function hand_in(assignment uuid, program jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare a public.assignments; n int; last timestamptz; t timestamptz; s uuid;
begin
  select * into a from public.assignments where id = assignment;
  if a.id is null or not public.in_class(a.class_id) or public.teaches(a.class_id) then raise exception 'This task is not in your classes.'; end if;
  if exists (select 1 from public.classes where id = a.class_id and archived) then raise exception 'This class is closed.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(a.id::text || auth.uid()::text, 1));       -- one hand-in of this person at a time
  if now() < a.opens_at then raise exception 'The task is not open yet.'; end if;
  if a.kind = 'test' then
    select started_at into t from public.test_starts where assignment_id = a.id and student_id = auth.uid();
    if t is null then raise exception 'Start the test first.'; end if;
    if now() > t + make_interval(mins => a.minutes, secs => 30) then raise exception 'Time is over.'; end if;
  elsif a.due_at is not null and now() > a.due_at and not a.late_allowed then raise exception 'Time is over. Your program is saved, but it can''t be handed in.'; end if;
  if program->>'format' is distinct from 'armctrl-work' or jsonb_typeof(program->'main') is distinct from 'object' or length(program::text) > 200000 then raise exception 'The program is not valid.'; end if;
  select coalesce(max(attempt), 0), max(handed_in_at) into n, last from public.submissions where assignment_id = a.id and student_id = auth.uid();
  if n >= a.attempts then raise exception 'You have used all % attempts. Ask your teacher.', a.attempts; end if;
  if last > now() - interval '5 seconds' then raise exception 'Wait a few seconds.'; end if;
  insert into public.submissions (assignment_id, student_id, attempt, work, late)
    values (a.id, auth.uid(), n + 1, program, a.kind = 'task' and a.due_at is not null and now() > a.due_at) returning id into s;
  return s;
end $$;
-- Everything the student's pages need. What the class turned off is not in the answer at all.
create function my_work(class uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare k public.classes;
begin
  select * into k from public.classes where id = class; if k.id is null or not public.in_class(class) then raise exception 'This is not your class.'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'title', a.title, 'kind', a.kind, 'minutes', a.minutes, 'opens_at', a.opens_at, 'due_at', a.due_at, 'attempts', a.attempts, 'late_allowed', a.late_allowed,
      'max_points', case when k.show_points then a.max_points end, 'slug', t.slug, 'robot', a.definition->'record'->>'robotId',
      'started_at', (select started_at from public.test_starts x where x.assignment_id = a.id and x.student_id = auth.uid()),
      'draft', exists (select 1 from public.drafts d where d.assignment_id = a.id and d.student_id = auth.uid()),
      'submissions', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'attempt', s.attempt, 'handed_in_at', s.handed_in_at, 'late', s.late,
        'returned', case when g.submission_id is not null then jsonb_build_object('points', case when k.show_points then g.points end, 'grade', case when k.show_grades then g.grade end, 'message', g.message, 'redo', g.redo, 'at', g.returned_at) end) order by s.attempt desc)
        from public.submissions s left join public.grades g on g.submission_id = s.id where s.assignment_id = a.id and s.student_id = auth.uid()), '[]')) order by a.due_at nulls last, a.created_at)
    from public.assignments a left join public.tasks t on t.id = a.task_id where a.class_id = class and a.opens_at <= now() and (k.show_tests or a.kind = 'task')), '[]');
end $$;
create function set_hidden(class uuid, blocks text[]) returns void language sql security definer set search_path = '' as
  $$ update public.class_members set hidden = blocks where class_id = class and user_id = auth.uid() $$;

-- ---------- own data ----------
create function export_me() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('profile', (select to_jsonb(p) from public.profiles p where id = auth.uid()),
    'email', (select email from auth.users where id = auth.uid()),
    'classes', (select jsonb_agg(jsonb_build_object('name', c.name, 'role', m.role, 'joined_at', m.joined_at, 'hidden', m.hidden)) from public.class_members m join public.classes c on c.id = m.class_id where m.user_id = auth.uid()),
    'drafts', (select jsonb_agg(to_jsonb(d)) from public.drafts d where student_id = auth.uid()),
    'submissions', (select jsonb_agg(to_jsonb(s) || jsonb_build_object('title', a.title, 'result', to_jsonb(r), 'returned', to_jsonb(g) - 'graded_by')) from public.submissions s
      join public.assignments a on a.id = s.assignment_id left join public.results r on r.submission_id = s.id left join public.grades g on g.submission_id = s.id where s.student_id = auth.uid()),
    'tasks', (select jsonb_agg(to_jsonb(t)) from public.tasks t where owner = auth.uid()),
    'tests', (select jsonb_agg(to_jsonb(x)) from public.test_starts x where student_id = auth.uid()),
    'invitations', (select jsonb_agg(c.name) from public.class_emails x join public.classes c on c.id = x.class_id where x.email = public.confirmed_email()),
    'given', (select jsonb_agg(jsonb_build_object('class', c.name, 'title', a.title, 'due_at', a.due_at)) from public.assignments a join public.classes c on c.id = a.class_id where c.created_by = auth.uid()),
    'photo', (select data from public.photos where user_id = auth.uid())) $$;
create function delete_me() returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if exists (select 1 from public.class_members m where m.user_id = auth.uid() and m.role = 'teacher') then raise exception 'Delete your classes first.'; end if;
  delete from auth.users where id = auth.uid();     -- everything else follows (on delete cascade)
end $$;

create function delete_class(class uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.teaches(class) then raise exception 'This is not your class.'; end if;
  if not exists (select 1 from public.classes where id = class and archived) then raise exception 'Archive the class first.'; end if;
  delete from public.classes where id = class;      -- with all tasks, programs and points of the class
end $$;

-- ---------- administrator: schools and licences ----------
create function admin_overview() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Only for the administrator.'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'used', public.seats_used(s.id), 'seats', coalesce(public.licence_seats(s.id), 0),
      'teachers', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'email', u.email) order by p.name), '[]') from public.profiles p join auth.users u on u.id = p.id where p.school_id = s.id and p.role in ('teacher', 'admin')),
      'licences', (select coalesce(jsonb_agg(to_jsonb(l) order by l.ends_on desc), '[]') from public.licences l where l.school_id = s.id)) order by s.name) from public.schools s), '[]');
end $$;
create function admin_save_school(school_name text, school uuid default null) returns uuid language plpgsql security definer set search_path = '' as $$
declare i uuid := coalesce(school, gen_random_uuid());
begin
  if not public.is_admin() then raise exception 'Only for the administrator.'; end if;
  insert into public.schools (id, name) values (i, trim(school_name)) on conflict (id) do update set name = excluded.name; return i;
end $$;
create function admin_save_licence(school uuid, l_seats int, l_ends date, l_starts date default current_date, l_active boolean default true, l_plan text default 'beta', l_note text default '', licence uuid default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare i uuid := coalesce(licence, gen_random_uuid());
begin
  if not public.is_admin() then raise exception 'Only for the administrator.'; end if;
  insert into public.licences (id, school_id, plan, seats, starts_on, ends_on, active, note) values (i, school, l_plan, l_seats, l_starts, l_ends, l_active, l_note)
    on conflict (id) do update set plan = excluded.plan, seats = excluded.seats, starts_on = excluded.starts_on, ends_on = excluded.ends_on, active = excluded.active, note = excluded.note;
  return i;
end $$;
create function admin_teacher_code(school uuid, uses int default 1) returns text language plpgsql security definer set search_path = '' as $$
declare c text;
begin
  if not public.is_admin() then raise exception 'Only for the administrator.'; end if;
  c := 'T-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
  insert into public.teacher_codes (code, school_id, uses_left) values (c, school, uses); return c;
end $$;
-- somebody left the school: no teacher any more, the classes are closed, the seats are free
create function admin_remove_teacher(teacher uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Only for the administrator.'; end if;
  update public.classes set archived = true where id in (select class_id from public.class_members where user_id = teacher and role = 'teacher');
  update public.profiles set school_id = null, role = case when role = 'admin' then role else 'student' end where id = teacher;
end $$;
create function ping() returns text language sql stable as $$ select 'ok' $$;       -- called every day, so the free project does not pause

-- ---------- row level security: on for every table, no policy = no access ----------
do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function ping() to anon, authenticated;
grant execute on function my_role(), is_admin(), is_teacher(), in_class(uuid), teaches(uuid), shares_class(uuid), class_of(uuid), can_see_submission(uuid), teaches_submission(uuid) to authenticated;  -- used by the policies
grant execute on function start_session(), join_class(text), become_teacher(text), create_class(text), replace_code(uuid), add_emails(uuid, text[]), class_blocked(uuid),
  assign(uuid, uuid, timestamptz, int, text, int, boolean), return_points(uuid, numeric, int, text, boolean), delete_class(uuid), answer_invite(uuid, boolean), my_work(uuid), start_test(uuid), open_assignment(uuid), hand_in(uuid, jsonb),
  set_hidden(uuid, text[]), export_me(), delete_me(), admin_overview(), admin_save_school(text, uuid),
  admin_save_licence(uuid, int, date, date, boolean, text, text, uuid), admin_teacher_code(uuid, int), admin_remove_teacher(uuid) to authenticated;

grant select on schools, profiles, classes, class_members, class_emails, photos, tasks, drafts, submissions, results, grades, test_starts to authenticated;
grant select (id, class_id, task_id, kind, minutes, title, max_points, opens_at, due_at, attempts, late_allowed, created_at) on assignments to authenticated;  -- not "definition"
grant update (name, locale) on profiles to authenticated;                 -- not role, not school_id
grant update (name, archived, show_points, show_grades, show_tests, show_photos) on classes to authenticated;
grant delete on class_members, class_emails, assignments, photos to authenticated;
grant insert (user_id, data), update (user_id, data) on photos to authenticated;
grant insert (title, definition), update (title, definition), delete on tasks to authenticated;
grant update (title, opens_at, due_at, attempts, late_allowed) on assignments to authenticated;
grant insert (assignment_id, work, saved_at), update (assignment_id, work, saved_at), delete on drafts to authenticated;

create policy r on schools       for select to authenticated using (id = (select school_id from profiles where id = (select auth.uid())));
create policy r on profiles      for select to authenticated using (id = (select auth.uid()) or shares_class(id));
create policy u on profiles      for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));
create policy r on classes       for select to authenticated using (in_class(id));
create policy u on classes       for update to authenticated using (teaches(id)) with check (teaches(id));
create policy r on class_members for select to authenticated using (user_id = (select auth.uid()) or teaches(class_id));
create policy d on class_members for delete to authenticated using ((teaches(class_id) and user_id <> (select auth.uid())) or (user_id = (select auth.uid()) and role = 'student'));
create policy r on class_emails  for select to authenticated using (teaches(class_id));
create policy d on class_emails  for delete to authenticated using (teaches(class_id));
create policy r on photos        for select to authenticated using (user_id = (select auth.uid()) or exists (select 1 from class_members a join class_members b using (class_id) join classes c on c.id = a.class_id
                                   where a.user_id = (select auth.uid()) and a.role = 'teacher' and b.user_id = photos.user_id and c.show_photos));
create policy w on photos        for insert to authenticated with check (user_id = (select auth.uid()));
create policy u on photos        for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy d on photos        for delete to authenticated using (user_id = (select auth.uid()));
create policy r on tasks         for select to authenticated using (is_teacher() and (owner is null or owner = (select auth.uid())));
create policy w on tasks         for insert to authenticated with check (owner = (select auth.uid()) and is_teacher());
create policy u on tasks         for update to authenticated using (owner = (select auth.uid())) with check (owner = (select auth.uid()));
create policy d on tasks         for delete to authenticated using (owner = (select auth.uid()));
create policy r on assignments   for select to authenticated using (teaches(class_id) or (in_class(class_id) and now() >= opens_at));
create policy u on assignments   for update to authenticated using (teaches(class_id)) with check (teaches(class_id));
create policy d on assignments   for delete to authenticated using (teaches(class_id));
create policy r on test_starts   for select to authenticated using (student_id = (select auth.uid()) or teaches(class_of(assignment_id)));
create policy a on drafts        for all    to authenticated using (student_id = (select auth.uid())) with check (student_id = (select auth.uid()) and in_class(class_of(assignment_id)));
create policy r on submissions   for select to authenticated using (can_see_submission(id));
create policy r on results       for select to authenticated using (teaches_submission(submission_id));   -- students: my_work()
create policy r on grades        for select to authenticated using (teaches_submission(submission_id));
-- licences, admin_emails, teacher_codes, join_tries, test_used: no policy, only the functions read them
