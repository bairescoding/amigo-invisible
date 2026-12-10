create table amigo.disabled_account_logins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  login_email text,
  identities jsonb not null default '[]'
);
alter table amigo.disabled_account_logins enable row level security;
revoke all on amigo.disabled_account_logins from public, anon, authenticated;

create or replace function amigo.verified_email() returns text
language sql stable set search_path='' as $$
  select lower(email) from auth.users
  where id = auth.uid() and email_confirmed_at is not null
    and deleted_at is null and not coalesce(banned_until > now(), false)
$$;

create or replace function public.amigo_claim_profile_email() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if tg_op = 'DELETE' then
    perform public.amigo_set_email_claim(old.user_id, lower(btrim(old.contact_email)), null, false);
    return old;
  end if;

  if not exists (select 1 from amigo.disabled_account_logins where user_id = new.user_id) then
    perform public.amigo_set_email_claim(new.user_id,
      case when tg_op = 'UPDATE' then lower(btrim(old.contact_email)) end,
      lower(btrim(new.contact_email)), false);
  end if;
  return new;
end $$;

create function amigo.release_disabled_email(p_user uuid) returns void
language plpgsql security definer set search_path='' as $$
declare
  login_email text;
  profile_email text;
  retired_email text := p_user::text || '@retired.invalid';
begin
  select nullif(lower(btrim(email)), '') into login_email
  from auth.users where id = p_user for update;

  if login_email like '%.invalid' then login_email := null; end if;

  select nullif(lower(btrim(contact_email)), '') into profile_email
  from public.amigo_profiles where user_id = p_user for update;

  insert into amigo.disabled_account_logins (user_id, login_email, identities)
  values (p_user, login_email, coalesce((
    select jsonb_agg(to_jsonb(identity))
    from auth.identities identity
    where identity.user_id = p_user and login_email is not null
  ), '[]'))
  on conflict (user_id) do nothing;
  if not found then return; end if;

  if login_email is not null then
    -- Keep member IDs and draw assignments while removing the old sign-in address.
    update amigo.members set email = retired_email where email = login_email;
    delete from auth.identities where user_id = p_user;
    update auth.users set email = retired_email,
      email_change = '', email_change_token_new = '', email_change_token_current = '',
      recovery_token = '', confirmation_token = '', reauthentication_token = ''
    where id = p_user;
  end if;

  -- A local login uses a synthetic address. Also detach any manual entries
  -- made with the real contact address before a different account can claim it.
  if profile_email is not null and profile_email is distinct from login_email then
    update amigo.members
      set email = p_user::text || '@retired-contact.invalid'
      where email = profile_email;
  end if;

  delete from public.amigo_email_claims where user_id = p_user;
end $$;
revoke all on function amigo.release_disabled_email(uuid) from public, anon, authenticated;

create or replace function public.amigo_admin_set_account_access(p_user uuid,p_block boolean) returns void
language plpgsql security definer set search_path='' as $$
declare
  login_email text;
  profile_email text;
  archived amigo.disabled_account_logins;
begin
  if not public.amigo_is_admin() or p_user=auth.uid() or amigo.is_protected_account(p_user) then
    raise exception 'No podés cambiar el acceso de esa cuenta.';
  end if;
  if p_block is null then raise exception 'Elegí el estado de acceso.'; end if;

  select nullif(lower(btrim(email)), '') into login_email
  from auth.users where id = p_user for update;
  if not found then raise exception 'No encontramos ese usuario.'; end if;

  if p_block then
    perform amigo.release_disabled_email(p_user);
    delete from auth.sessions where user_id=p_user;
    delete from amigo.password_resets where user_id=p_user;
  else
    select * into archived from amigo.disabled_account_logins where user_id = p_user;
    login_email := coalesce(archived.login_email, login_email);
    if login_email like '%.invalid' then login_email := null; end if;

    select nullif(lower(btrim(contact_email)), '') into profile_email
    from public.amigo_profiles where user_id = p_user for update;

    begin
      perform public.amigo_set_email_claim(p_user, null, login_email, true);
      if archived.login_email is not null then
        update auth.users set email = login_email where id = p_user;
        insert into auth.identities (id, user_id, provider, provider_id, identity_data, created_at, updated_at, last_sign_in_at)
        select identity.id, p_user, identity.provider, identity.provider_id, identity.identity_data,
               identity.created_at, identity.updated_at, identity.last_sign_in_at
        from jsonb_populate_recordset(null::auth.identities, archived.identities) identity;

        update amigo.members set email = login_email
        where email = p_user::text || '@retired.invalid'
          and not exists (select 1 from amigo.members other
            where other.event_id = members.event_id and other.email = login_email);
      end if;
    exception when unique_violation then
      raise exception 'amigo_reactivation_login_email_taken' using errcode = '23505';
    end;

    begin
      perform public.amigo_set_email_claim(p_user, null, profile_email, false);
    exception when unique_violation then
      raise exception 'amigo_reactivation_contact_email_taken' using errcode = '23505';
    end;

    delete from amigo.disabled_account_logins where user_id = p_user;
  end if;

  update auth.users set banned_until=case when p_block then now()+interval '100 years' end,
    updated_at=now() where id=p_user;
  insert into amigo.audit(actor,action,target) values(auth.uid(),
    case when p_block then 'auth.account_blocked' else 'auth.account_unblocked' end,p_user);
end $$;

-- Include accounts already disabled through Administración, leaving temporary bans alone.
do $$
declare account_id uuid;
begin
  for account_id in
    select id from auth.users
    where banned_until > now() + interval '90 years'
      and deleted_at is null and not amigo.is_protected_account(id)
    order by id
  loop
    perform amigo.release_disabled_email(account_id);
  end loop;
end $$;
