create or replace function public.amigo_finish_password_reset(p_username text,p_temporary text,p_password text) returns boolean
language plpgsql security definer set search_path='' as $$
declare account_id uuid;
begin
  if p_temporary is null or p_temporary !~ '^AI-(?:[a-f0-9]{40}|[A-Za-z0-9_-]{9})$' or
      p_username is null or p_username !~ '^[a-z0-9][a-z0-9_-]{2,29}$' then
    return false;
  end if;
  select u.id into account_id from auth.users u
    join amigo.password_resets r on u.id=r.user_id
    where u.email=p_username||'@amigo-invisible.invalid' and u.raw_app_meta_data->>'amigo_auth'='username'
      and not coalesce(u.banned_until>now(),false)
      and r.expires_at>now() and r.secret_hash=extensions.digest(p_temporary,'sha256')
    for update of u;
  if not found then return false; end if;
  delete from amigo.password_resets where user_id=account_id and expires_at>now()
    and secret_hash=extensions.digest(p_temporary,'sha256');
  if not found then return false; end if;
  if not amigo.password_is_valid(p_password) or p_password=p_temporary then
    raise exception 'La nueva contraseña no cumple la política de seguridad.';
  end if;
  perform set_config('amigo.password_change','validated',true);
  update auth.users set encrypted_password=extensions.crypt(p_password,extensions.gen_salt('bf',10)),
    updated_at=now() where id=account_id;
  insert into amigo.audit(actor,action,target) values(account_id,'auth.password_reset_completed',account_id);
  return true;
end $$;
