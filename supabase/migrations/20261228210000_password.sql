-- Sign-in with a password. The code by e-mail always comes first; after it the person chooses a password.

-- Anybody can ask Supabase for an account with somebody else's address and an own password. It stays unconfirmed,
-- but the password would still be there when the real person confirms the address. So a confirmation throws it away.
create function forget_password() returns trigger language plpgsql security definer set search_path = '' as $$
begin new.encrypted_password := null; return new; end $$;
create trigger forget_password before update of email_confirmed_at on auth.users for each row
  when (old.email_confirmed_at is null and new.email_confirmed_at is not null) execute function public.forget_password();

-- start_session says now if the person still has to choose a password. Microsoft and Google have their own.
alter function start_session() rename to start_account;
create function start_session() returns jsonb language plpgsql security definer set search_path = '' as $$
declare r jsonb := public.start_account();
begin
  if r ? 'refused' then return r; end if;
  return r || jsonb_build_object('password', exists (select 1 from auth.users u where u.id = auth.uid() and coalesce(u.encrypted_password, '') <> '')
    or exists (select 1 from auth.identities i where i.user_id = auth.uid() and i.provider <> 'email'));
end $$;
revoke execute on function forget_password(), start_account() from public, anon, authenticated;
revoke execute on function start_session() from public, anon; grant execute on function start_session() to authenticated;
