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
    '\m(?:AI-[a-f0-9]{40}|sb_[[:alnum:]_-]{16,}|eyJ[[:alnum:]_-]+\.[[:alnum:]_-]+\.[[:alnum:]_-]+|[[:alnum:]_-]{20,}(?:\.[[:alnum:]_-]{10,})*)\M',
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
