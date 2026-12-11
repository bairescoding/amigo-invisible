-- Las contraseñas emitidas antes de esta migración siguen vigentes hasta su vencimiento.
create or replace function amigo.password_is_valid(p_password text) returns boolean
language sql stable set search_path='' as $$
  select coalesce(char_length(p_password)>=min_length and octet_length(p_password)<=72
    and p_password !~ '^AI-(?:[a-f0-9]{40}|[A-Za-z0-9_-]{9})$'
    and (not complex or (p_password ~ '[A-Z]' and p_password ~ '[a-z]'
      and p_password ~ '[0-9]' and p_password ~ '[^[:alnum:][:space:]]')),false)
  from amigo.password_policy where singleton
$$;

create or replace function public.amigo_admin_issue_password(p_user uuid) returns text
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
  -- Nueve caracteres Base64 completos aportan 54 bits aleatorios.
  temporary := 'AI-' || left(translate(encode(extensions.gen_random_bytes(7),'base64'),'+/','-_'),9);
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
  return true;
end $$;

create or replace function public.amigo_support_report_error(
  p_id uuid, p_message text, p_location text, p_version text, p_guest boolean
) returns boolean
language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  diagnostic text;
  recent integer;
begin
  if p_id is null or p_guest is distinct from (actor is null)
     or coalesce(char_length(p_message),0) not between 1 and 500
     or p_location is null or p_location not in (
       'Acceso o registro','Ingreso por código','Mi cuenta','Opiniones','Detalle del sorteo',
       'Administración','Selector de fechas','Mis sorteos','Histórico','Crear sorteo','Soporte','Portada'
     )
     or p_version is null or p_version !~ '^v[0-9]{1,6}\.[0-9]{1,6}\.[0-9]{1,6}$' then
    return false;
  end if;

  -- La RPC también recibe solicitudes que no pasan por el navegador.
  diagnostic := btrim(regexp_replace(p_message, '[[:space:][:cntrl:]]+', ' ', 'g'));
  if diagnostic = '' or diagnostic ~*
    'failed to fetch|network[[:space:]]*error|load failed|network request failed|no pudimos conectar con el servidor|fetch failed|connection (refused|terminated|timed out)|database (connection|unavailable)|\mPGRST00[0-3]\M'
  then
    return false;
  end if;

  diagnostic := regexp_replace(diagnostic,
    $pattern$\m(?:authorization|bearer|token|(?:access|refresh)[_-]?token|password|contraseña|api[_-]?key|client[_-]?secret|secret|cookie)["']?[[:space:]]*[:=][[:space:]]*(?:bearer[[:space:]]+)?(?:"(?:\\.|[^"\\])*(?:"|$)|'(?:\\.|[^'\\])*(?:'|$)|[^[:space:]<>"',;]+)$pattern$,
    '[credencial omitida]', 'gi');
  diagnostic := regexp_replace(diagnostic,
    $pattern$\m(?:https?|postgres(?:ql)?|wss?)://[^[:space:]<>"']+$pattern$, '[URL omitida]', 'gi');
  diagnostic := regexp_replace(diagnostic,
    $pattern$\mbearer[[:space:]]+[^[:space:]<>"',;]+$pattern$, '[credencial omitida]', 'gi');
  diagnostic := regexp_replace(diagnostic,
    $pattern$[^[:space:]<>()"']+@[^[:space:]<>()"']+$pattern$, '[correo omitido]', 'g');
  diagnostic := regexp_replace(diagnostic,
    '\m[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\M', '[identificador omitido]', 'gi');
  diagnostic := regexp_replace(diagnostic,
    '\m(?:AI-(?:[a-f0-9]{40}|[A-Za-z0-9_-]{9})|sb_[[:alnum:]_-]{16,}|eyJ[[:alnum:]_-]+\.[[:alnum:]_-]+\.[[:alnum:]_-]+|[[:alnum:]_-]{20,}(?:\.[[:alnum:]_-]{10,})*)\M',
    '[identificador omitido]', 'gi');
  diagnostic := regexp_replace(diagnostic, '\m[A-Z0-9]{12}\M', '[código omitido]', 'g');
  diagnostic := regexp_replace(diagnostic, '\+?[0-9](?:[ .()-]*[0-9]){6,}', '[número omitido]', 'g');
  diagnostic := left(diagnostic, 500);

  if actor is null then
    perform pg_advisory_xact_lock(hashtextextended('amigo.support.guest_error',0));
    select count(*) into recent from (
      select 1 from amigo.support_requests
      where source='guest_error' and created_at > now()-interval '10 minutes' limit 120
    ) reports;
    if recent >= 120 then return false; end if;

    -- Cupo global de persistencia. Reutiliza el índice parcial y no registra IPs.
    select count(*) into recent from (
      select 1 from amigo.support_requests
      where source='guest_error' and created_at > now()-interval '24 hours' limit 480
    ) reports;
    if recent >= 480 then return false; end if;
  else
    if not exists (select 1 from auth.users where id=actor) then return false; end if;
    perform pg_advisory_xact_lock(hashtextextended('amigo.support.app_error:'||actor::text,0));
    select count(*) into recent from (
      select 1 from amigo.support_requests
      where user_id=actor and source='app_error' and created_at > now()-interval '1 hour' limit 30
    ) reports;
    if recent >= 30 then return false; end if;
  end if;

  insert into amigo.support_requests(id,user_id,source,subject,message)
  values (p_id,actor,case when actor is null then 'guest_error' else 'app_error' end,
    'Error de la aplicación',
    diagnostic||E'\n\nPantalla: '||p_location||E'\nVersión: '||p_version)
  on conflict (id) do nothing;
  return found;
end $$;
