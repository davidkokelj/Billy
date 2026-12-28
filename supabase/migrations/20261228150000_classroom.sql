-- Three things the finished classroom needs. Written by hand; the reasons are in docs/school/PROGRESS.md.

-- 1 The first language is the one of the browser. null = this person has not chosen yet, the website then saves the browser's language.
alter table profiles alter column locale drop not null, alter column locale drop default;

-- 2 The table of the teacher says "Started". The teacher learns that there is a draft, never what is in it.
create function class_started(class uuid) returns table (assignment uuid, student uuid) language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.teaches(class) then raise exception 'This is not your class.'; end if;
  return query select d.assignment_id, d.student_id from public.drafts d join public.assignments a on a.id = d.assignment_id where a.class_id = class
    union select t.assignment_id, t.student_id from public.test_starts t join public.assignments a on a.id = t.assignment_id where a.class_id = class;
end $$;

-- 3 "Ask for changes" gives one more attempt. Without it a student without attempts could never hand in the changes the teacher asked for.
create or replace function hand_in(assignment uuid, program jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare a public.assignments; n int; last timestamptz; t timestamptz; s uuid; again boolean;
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
  select coalesce(bool_or(g.redo), false) into again from public.submissions x join public.grades g on g.submission_id = x.id where x.assignment_id = a.id and x.student_id = auth.uid() and x.attempt = n;
  if n >= a.attempts and not (again and a.kind = 'task') then raise exception 'You have used all % attempts. Ask your teacher.', a.attempts; end if;
  if last > now() - interval '5 seconds' then raise exception 'Wait a few seconds.'; end if;
  insert into public.submissions (assignment_id, student_id, attempt, work, late)
    values (a.id, auth.uid(), n + 1, program, a.kind = 'task' and a.due_at is not null and now() > a.due_at) returning id into s;
  return s;
end $$;

revoke execute on function class_started(uuid) from public, anon;
grant execute on function class_started(uuid) to authenticated;

-- 4 After the licence ended, "free" is 1 class with 5 students. A teacher with more classes gets nobody new until the others are archived;
--   before, only the 5 students were counted, so a school could go on filling several classes without a licence.
create or replace function add_student(c uuid, u uuid) returns text language plpgsql security definer set search_path = '' as $$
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
  elsif (select count(*) from public.classes where created_by = k.created_by and not archived) > 1
      or (public.free_used(k.created_by) >= 5 and not exists (select 1 from public.class_members m join public.classes x on x.id = m.class_id
        where m.user_id = u and m.role = 'student' and x.created_by = k.created_by and not x.archived))
    then return 'This class is full. Ask your teacher.'; end if;
  insert into public.class_members (class_id, user_id, role) values (c, u, 'student') on conflict do nothing;
  return null;
end $$;
