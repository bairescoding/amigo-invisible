create or replace function public.amigo_admin_set_account_access(p_user uuid,p_block boolean) returns void
language plpgsql security definer set search_path='' as $$
declare
  login_email text;
  profile_email text;
begin
  if not public.amigo_is_admin() or p_user=auth.uid() or amigo.is_protected_account(p_user) then
    raise exception 'No podés cambiar el acceso de esa cuenta.';
  end if;
  if p_block is null then raise exception 'Elegí el estado de acceso.'; end if;
  if not p_block then
    select nullif(lower(btrim(email)), '') into login_email
    from auth.users where id = p_user for update;
    if not found then raise exception 'No encontramos ese usuario.'; end if;

    select nullif(lower(btrim(contact_email)), '') into profile_email
    from public.amigo_profiles where user_id = p_user for share;

    -- Reservar antes de habilitar mantiene la unicidad ante altas simultáneas.
    if login_email like '%.invalid' then login_email := null; end if;
    begin
      perform public.amigo_set_email_claim(p_user, null, login_email, true);
    exception when unique_violation then
      raise exception 'amigo_reactivation_login_email_taken' using errcode = '23505';
    end;
    begin
      perform public.amigo_set_email_claim(p_user, null, profile_email, false);
    exception when unique_violation then
      raise exception 'amigo_reactivation_contact_email_taken' using errcode = '23505';
    end;
  end if;

  update auth.users set banned_until=case when p_block then now()+interval '100 years' end,
    updated_at=now() where id=p_user;
  if not found then raise exception 'No encontramos ese usuario.'; end if;
  if p_block then
    delete from auth.sessions where user_id=p_user;
    delete from amigo.password_resets where user_id=p_user;
  end if;
  insert into amigo.audit(actor,action,target) values(auth.uid(),
    case when p_block then 'auth.account_blocked' else 'auth.account_unblocked' end,p_user);
end $$;
