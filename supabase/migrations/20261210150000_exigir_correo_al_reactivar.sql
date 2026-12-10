create or replace function public.amigo_admin_set_account_access(p_user uuid,p_block boolean) returns void
language plpgsql security definer set search_path='' as $$
declare
  login_email text;
  profile_email text;
  local_account boolean;
  login_confirmed boolean;
  email_pattern constant text := '^[^[:space:][:cntrl:]@]+@[^[:space:][:cntrl:]@]+[.][^[:space:][:cntrl:]@]+$';
  archived amigo.disabled_account_logins;
begin
  if not public.amigo_is_admin() or p_user=auth.uid() or amigo.is_protected_account(p_user) then
    raise exception 'No podés cambiar el acceso de esa cuenta.';
  end if;
  if p_block is null then raise exception 'Elegí el estado de acceso.'; end if;

  select nullif(lower(btrim(email)), ''),
         coalesce(raw_app_meta_data->>'amigo_auth' = 'username' and email like '%@amigo-invisible.invalid', false),
         email_confirmed_at is not null
    into login_email, local_account, login_confirmed
  from auth.users where id = p_user and deleted_at is null for update;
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

    if (local_account or profile_email is not null)
      and (profile_email is null or length(profile_email) > 254
        or profile_email !~ email_pattern or profile_email like '%.invalid') then
      raise exception 'amigo_reactivation_contact_email_required' using errcode = '23514';
    end if;
    if not local_account and (login_email is null or length(login_email) > 254
      or login_email !~ email_pattern or not login_confirmed) then
      raise exception 'amigo_reactivation_login_email_required' using errcode = '23514';
    end if;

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
