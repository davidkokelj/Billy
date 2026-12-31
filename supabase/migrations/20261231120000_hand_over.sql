-- The school admin gives the role to another teacher of the same school. Asked for by David on 2026-12-31. Before, only the administrator could (admin_set_lead).
create function school_set_lead(teacher uuid) returns void language plpgsql security definer set search_path = '' as $$
declare s uuid := public.lead_school();
begin
  if s is null then raise exception 'Only for the administrator of the school.'; end if;
  -- one after the other, the same lock as first_teacher(). Asked again after it: the role may be gone by now
  perform pg_advisory_xact_lock(hashtextextended('lead' || s::text, 0));
  if not exists (select 1 from public.profiles where id = auth.uid() and school_id = s and manages) then raise exception 'Only for the administrator of the school.'; end if;
  if teacher is null or teacher = auth.uid() or not exists (select 1 from public.profiles where id = teacher and school_id = s and role in ('teacher', 'admin')) then raise exception 'This person is not a teacher.'; end if;
  update public.profiles set manages = (id = teacher) where school_id = s and manages is distinct from (id = teacher);
end $$;
revoke execute on function school_set_lead(uuid) from public, anon;
grant execute on function school_set_lead(uuid) to authenticated;
