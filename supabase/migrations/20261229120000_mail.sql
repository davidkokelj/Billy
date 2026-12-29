-- E-mails the server sends by itself (David, 2026-12-29). The database writes them down here, supabase/functions/mail sends them.
create table mails (
  id uuid primary key default gen_random_uuid(), kind text not null check (kind in ('approved', 'teacher', 'request', 'ends', 'ends_admin')),
  mail text not null check (mail = lower(mail) and mail ~ '^[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+$' and length(mail) <= 200), locale text not null check (locale in ('en', 'sl')),
  data jsonb not null default '{}', once text not null unique,      -- the same message never goes out twice
  created_at timestamptz not null default now(), taken_at timestamptz, sent_at timestamptz, tries int not null default 0, error text
);
alter table mails enable row level security; revoke all on mails from anon, authenticated; grant all on mails to service_role;

create function put_mail(kind text, mail text, locale text, data jsonb, once text) returns void language sql security definer set search_path = '' as $$
  insert into public.mails (kind, mail, locale, data, once) select put_mail.kind, lower(trim(put_mail.mail)), case when put_mail.locale = 'sl' then 'sl' else 'en' end, put_mail.data, put_mail.once
    where lower(trim(put_mail.mail)) ~ '^[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+$' on conflict do nothing $$;
create function locale_of(mail text) returns text language sql stable security definer set search_path = '' as $$
  select coalesce((select p.locale from auth.users u join public.profiles p on p.id = u.id where lower(u.email) = lower(locale_of.mail) limit 1), 'sl') $$;

-- a teacher was added. After "Approve" the other message is enough. Adding and removing the same address sends one message a day
create function mail_teacher() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.mails m where m.kind = 'approved' and m.mail = new.email and m.created_at = now()) then
    perform public.put_mail('teacher', new.email, public.locale_of(new.email), jsonb_build_object('name', new.name, 'school', (select s.name from public.schools s where s.id = new.school_id)), 'teacher:' || new.email || ':' || current_date);
  end if;
  return null;
end $$;
create trigger mail_teacher after insert on school_teachers for each row execute function public.mail_teacher();

-- a school asks for a trial or licences: the administrator gets a message
create function mail_request() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.email !~ '\.test$' then
    perform public.put_mail('request', a.email, public.locale_of(a.email), jsonb_build_object('kind', new.kind, 'name', new.name, 'school', new.school, 'mail', new.email, 'n', new.seats), 'request:' || new.id || ':' || a.email) from public.admin_emails a;
  end if;
  return null;
end $$;
create trigger mail_request after insert on requests for each row execute function public.mail_request();

alter function admin_approve(uuid, int, date, text, int, numeric) rename to approve_request;
create function admin_approve(request uuid, l_seats int, l_ends date, l_note text default '', l_teachers int default null, l_price numeric default null) returns uuid language plpgsql security definer set search_path = '' as $$
declare r public.requests;
begin
  if not public.is_admin() then raise exception 'Only for the administrator.'; end if;
  select * into r from public.requests where id = request;
  if r.id is not null then perform public.put_mail('approved', r.email, r.locale, jsonb_build_object('kind', r.kind, 'name', r.name, 'n', l_seats, 'date', l_ends), 'approved:' || r.id); end if;
  return public.approve_request(request, l_seats, l_ends, l_note, l_teachers, l_price);
end $$;

-- once a day: licences that end in 30 and in 7 days, to the administrator of the school and to the administrator. Nothing when the next licence is there
create function queue_reminders() returns void language plpgsql security definer set search_path = '' as $$
declare l record; k text;
begin
  for l in select x.id, x.ends_on, x.school_id, s.name from public.licences x join public.schools s on s.id = x.school_id where x.active and x.starts_on <= current_date and x.ends_on between current_date and current_date + 30
      and not exists (select 1 from public.licences y where y.school_id = x.school_id and y.active and y.ends_on > x.ends_on) loop
    k := case when l.ends_on - current_date <= 7 then '7' else '30' end || ':' || l.id || ':' || l.ends_on || ':';
    perform public.put_mail('ends', u.email, coalesce(p.locale, 'sl'), jsonb_build_object('name', p.name, 'school', l.name, 'date', l.ends_on), 'ends' || k || lower(u.email)) from public.profiles p join auth.users u on u.id = p.id where p.school_id = l.school_id and p.manages;
    perform public.put_mail('ends_admin', a.email, public.locale_of(a.email), jsonb_build_object('school', l.name, 'date', l.ends_on), 'admin' || k || a.email) from public.admin_emails a;
  end loop;
  delete from public.mails where created_at < now() - interval '60 days' or (mail ~ '\.test$' and created_at < now() - interval '1 day');
end $$;
-- hands out what waits. At most 100 a day, so that the codes for signing in always have room in the same mailbox. ".test" is an ending nobody can own
create function take_mails() returns jsonb language plpgsql security definer set search_path = '' as $$
declare r jsonb;
begin
  perform pg_advisory_xact_lock(hashtextextended('mails', 0));
  with t as (update public.mails set taken_at = now(), tries = tries + 1 where id in (select m.id from public.mails m where m.sent_at is null and m.tries < 5 and m.created_at > now() - interval '3 days' and m.mail !~ '\.test$'
      and (m.taken_at is null or m.taken_at < now() - interval '10 minutes') order by m.created_at limit greatest(0, least(20, 100 - (select count(*) from public.mails x where x.taken_at > now() - interval '1 day'))::int)) returning id, kind, mail, locale, data)
  select coalesce(jsonb_agg(to_jsonb(t)), '[]') into r from t; return r;
end $$;
create function done_mail(id uuid, error text default null) returns void language sql security definer set search_path = '' as $$
  update public.mails m set sent_at = case when done_mail.error is null then now() end, error = left(done_mail.error, 300) where m.id = done_mail.id $$;
create function admin_mails() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Only for the administrator.'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('mail', m.mail, 'kind', m.kind, 'at', m.created_at) order by m.created_at desc) from public.mails m where m.sent_at is null and m.error is not null and m.mail !~ '\.test$'), '[]');
end $$;

revoke execute on function put_mail(text, text, text, jsonb, text), locale_of(text), mail_teacher(), mail_request(), approve_request(uuid, int, date, text, int, numeric), queue_reminders(), take_mails(), done_mail(uuid, text) from public, anon, authenticated;
revoke execute on function admin_approve(uuid, int, date, text, int, numeric), admin_mails() from public, anon;
grant execute on function admin_approve(uuid, int, date, text, int, numeric), admin_mails() to authenticated;
grant execute on function queue_reminders(), take_mails(), done_mail(uuid, text) to service_role;
