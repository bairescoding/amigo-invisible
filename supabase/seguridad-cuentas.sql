-- Aplicar después de administrador-global.sql.
begin;
create extension if not exists pgcrypto with schema extensions;

create table amigo.password_policy (
  singleton boolean primary key default true check (singleton),
  min_length integer not null default 8 check (min_length between 8 and 64),
  complex boolean not null default true
);
insert into amigo.password_policy default values;
create table amigo.password_resets (
  user_id uuid primary key references auth.users(id) on delete cascade,
  secret_hash bytea not null,
  expires_at timestamptz not null
);
alter table amigo.password_policy enable row level security;
alter table amigo.password_resets enable row level security;
revoke all on amigo.password_policy, amigo.password_resets from public, anon, authenticated;

create function public.amigo_password_policy() returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('min_length',min_length,'complex',complex)
  from amigo.password_policy where singleton
$$;

create function public.amigo_admin_password_policy(p_min_length integer,p_complex boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
  if not public.amigo_is_admin() then raise exception 'No tenés permiso.'; end if;
  if p_min_length is null or p_min_length not between 8 and 64 or p_complex is null then
    raise exception 'Elegí un mínimo de 8 a 64 caracteres.';
  end if;
  update amigo.password_policy set min_length=p_min_length,complex=p_complex where singleton;
  insert into amigo.audit(actor,action) values(auth.uid(),'auth.password_policy_updated');
end $$;

create function amigo.password_is_valid(p_password text) returns boolean
language sql stable set search_path='' as $$
  select coalesce(char_length(p_password)>=min_length and octet_length(p_password)<=72
    and p_password !~ '^AI-[a-f0-9]{40}$'
    and (not complex or (p_password ~ '[A-Z]' and p_password ~ '[a-z]'
      and p_password ~ '[0-9]' and p_password ~ '[^[:alnum:][:space:]]')),false)
  from amigo.password_policy where singleton
$$;

create function public.amigo_check_registration_password(p_password text) returns boolean
language sql stable security definer set search_path='' as $$
  select amigo.password_is_valid(p_password)
$$;
revoke all on function public.amigo_check_registration_password(text) from public,anon,authenticated;
grant execute on function public.amigo_check_registration_password(text) to service_role;

-- GoTrue almacena contraseñas bcrypt. La política también cubre los cambios
-- directos por Auth de cuentas locales. Los hashes no se leen desde la app.
create function amigo.local_password_policy() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if tg_op='INSERT' then
    if lower(new.email) like '%@amigo-invisible.invalid'
       and (new.raw_app_meta_data->>'amigo_auth') is distinct from 'username' then
      raise exception 'Usá el registro de Amigo Invisible.';
    end if;
    return new;
  end if;
  if new.raw_app_meta_data->>'amigo_auth' = 'username'
      and new.encrypted_password is distinct from old.encrypted_password
      and current_setting('amigo.password_change',true) is distinct from 'validated' then
    raise exception 'Cambiá la contraseña mediante el flujo de Amigo Invisible.';
  end if;
  return new;
end $$;
create trigger amigo_local_password_policy before insert or update of encrypted_password on auth.users
for each row execute function amigo.local_password_policy();

create function amigo.is_protected_account(p_user uuid) returns boolean
language sql stable set search_path='' as $$
  select exists(select 1 from auth.users u join amigo.global_admin_config c
    on lower(u.email)=c.email where u.id=p_user)
$$;

create function public.amigo_admin_account_states(p_users uuid[]) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not public.amigo_is_admin() then raise exception 'No tenés permiso.'; end if;
  if coalesce(cardinality(p_users),0)>20 then raise exception 'Demasiados usuarios.'; end if;
  return coalesce((select jsonb_object_agg(u.id,jsonb_build_object(
    'blocked',coalesce(u.banned_until>now(),false),'protected',amigo.is_protected_account(u.id)))
    from auth.users u where u.id=any(p_users)), '{}'::jsonb);
end $$;

create function public.amigo_admin_set_account_access(p_user uuid,p_block boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
  if not public.amigo_is_admin() or p_user=auth.uid() or amigo.is_protected_account(p_user) then
    raise exception 'No podés cambiar el acceso de esa cuenta.';
  end if;
  if p_block is null then raise exception 'Elegí el estado de acceso.'; end if;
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

create function public.amigo_admin_issue_password(p_user uuid) returns text
language plpgsql security definer set search_path='' as $$
declare temporary text;
begin
  if not public.amigo_is_admin() or p_user=auth.uid() or amigo.is_protected_account(p_user) then
    raise exception 'No podés restablecer esa cuenta.';
  end if;
  perform 1 from auth.users u where u.id=p_user and u.raw_app_meta_data->>'amigo_auth'='username'
    and u.email like '%@amigo-invisible.invalid' and not coalesce(u.banned_until>now(),false)
    and not exists(select 1 from auth.identities i where i.user_id=u.id and i.provider<>'email')
    for update;
  if not found then raise exception 'Solo se pueden restablecer cuentas locales.'; end if;
  temporary := 'AI-' || encode(extensions.gen_random_bytes(20),'hex');
  insert into amigo.password_resets(user_id,secret_hash,expires_at)
    values(p_user,extensions.digest(temporary,'sha256'),now()+interval '24 hours')
    on conflict(user_id) do update set secret_hash=excluded.secret_hash,expires_at=excluded.expires_at;
  perform set_config('amigo.password_change','validated',true);
  update auth.users set encrypted_password=extensions.crypt(
    encode(extensions.gen_random_bytes(32),'hex'),extensions.gen_salt('bf',10)),updated_at=now()
    where id=p_user;
  delete from auth.sessions where user_id=p_user;
  insert into amigo.audit(actor,action,target) values(auth.uid(),'auth.password_reset_by_admin',p_user);
  return temporary;
end $$;

create function public.amigo_finish_password_reset(p_username text,p_temporary text,p_password text) returns boolean
language plpgsql security definer set search_path='' as $$
declare account_id uuid;
begin
  if p_temporary is null or p_temporary !~ '^AI-[a-f0-9]{40}$' or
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
  return true;
end $$;

revoke all on function public.amigo_password_policy(), public.amigo_admin_password_policy(integer,boolean),
  public.amigo_admin_account_states(uuid[]), public.amigo_admin_set_account_access(uuid,boolean),
  public.amigo_admin_issue_password(uuid), public.amigo_finish_password_reset(text,text,text)
  from public, anon, authenticated;
grant execute on function public.amigo_password_policy(), public.amigo_finish_password_reset(text,text,text) to anon,authenticated;
grant execute on function public.amigo_password_policy() to service_role;
grant execute on function public.amigo_admin_password_policy(integer,boolean), public.amigo_admin_account_states(uuid[]),
  public.amigo_admin_set_account_access(uuid,boolean), public.amigo_admin_issue_password(uuid) to authenticated;
notify pgrst,'reload schema';
commit;
