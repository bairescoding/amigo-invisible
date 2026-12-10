-- El JWT identifica la cuenta y la sesión. La política se comprueba antes de escribir el hash.
create function public.amigo_change_own_password(p_password text) returns text
language plpgsql security definer set search_path='' as $$
declare
  account_id uuid := auth.uid();
  active_session_id uuid := nullif(auth.jwt()->>'session_id','')::uuid;
begin
  perform 1 from auth.users u where u.id=account_id
    and u.raw_app_meta_data->>'amigo_auth'='username'
    and u.email like '%@amigo-invisible.invalid'
    and not coalesce(u.banned_until>now(),false)
    and not exists(select 1 from auth.identities i where i.user_id=u.id and i.provider<>'email')
    for update;
  if not found or not exists (
    select 1 from auth.sessions s where s.id=active_session_id and s.user_id=account_id
      and (s.not_after is null or s.not_after>now())
  ) then
    return 'session_required';
  end if;
  if not coalesce(amigo.password_is_valid(p_password),false) then
    return 'weak_password';
  end if;

  if exists (
    select 1 from auth.users u where u.id=account_id
      and u.encrypted_password=extensions.crypt(p_password,nullif(u.encrypted_password,''))
  ) then
    return 'same_password';
  end if;

  perform set_config('amigo.password_change','validated',true);
  update auth.users set encrypted_password=extensions.crypt(p_password,extensions.gen_salt('bf',10)),
    updated_at=now() where id=account_id;
  delete from amigo.password_resets where user_id=account_id;
  delete from auth.sessions where user_id=account_id and id<>active_session_id;
  insert into amigo.audit(actor,action,target) values(account_id,'auth.password_changed',account_id);
  return 'changed';
end $$;

revoke all on function public.amigo_change_own_password(text) from public,anon,authenticated;
grant execute on function public.amigo_change_own_password(text) to authenticated;
