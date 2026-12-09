alter table amigo.support_requests
  add column source text check (source in ('app_error','guest_error'));

create index support_guest_error_created
  on amigo.support_requests(created_at desc) where source='guest_error';

create function public.amigo_support_report_error(
  p_id uuid, p_message text, p_location text, p_version text, p_guest boolean
) returns boolean
language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  recent integer;
begin
  if p_id is null or p_guest is distinct from (actor is null)
     or coalesce(char_length(btrim(p_message)),0) not between 1 and 500
     or p_location is null or p_location not in (
       'Acceso o registro','Ingreso por código','Mi cuenta','Opiniones','Detalle del sorteo',
       'Administración','Selector de fechas','Mis sorteos','Histórico','Crear sorteo','Soporte','Portada'
     )
     or p_version is null or p_version !~ '^v[0-9]{1,6}\.[0-9]{1,6}\.[0-9]{1,6}$' then
    return false;
  end if;

  if actor is null then
    perform pg_advisory_xact_lock(hashtextextended('amigo.support.guest_error',0));
    select count(*) into recent from (
      select 1 from amigo.support_requests
      where source='guest_error' and created_at > now()-interval '10 minutes' limit 120
    ) reports;
    if recent >= 120 then return false; end if;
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
    p_message||E'\n\nPantalla: '||p_location||E'\nVersión: '||p_version)
  on conflict (id) do nothing;
  return found;
end $$;

create function public.amigo_support_open_count() returns integer
language sql stable security definer set search_path='' as $$
  -- Devuelve un único total para la cuenta de la sesión.
  select count(*)::integer from amigo.support_requests
  where user_id=auth.uid() and status in ('pendiente','en revision')
$$;

revoke all on function public.amigo_support_report_error(uuid,text,text,text,boolean),
  public.amigo_support_open_count() from public,anon,authenticated;
grant execute on function public.amigo_support_report_error(uuid,text,text,text,boolean) to anon,authenticated;
grant execute on function public.amigo_support_open_count() to authenticated;

create or replace function public.amigo_support_create(p_subject text,p_message text,p_event uuid default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare ticket uuid;
begin
  if auth.uid() is null or not exists(select 1 from auth.users where id=auth.uid()) then raise exception 'Iniciá sesión.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,0));
  if (select count(*) from amigo.support_requests where user_id=auth.uid() and source is null and created_at > now()-interval '1 day')>=10 then
    raise exception 'Alcanzaste el límite de pedidos por hoy.';
  end if;
  if p_event is not null and not exists (
    select 1 from amigo.events e where e.id=p_event
    and (e.drawn_at is null or amigo.today()<e.gift_date)
    and (e.owner_id=auth.uid() or exists(select 1 from amigo.members m
      where m.event_id=e.id and m.email=amigo.verified_email()))
  ) then raise exception 'Elegí un sorteo vigente en el que participes.'; end if;
  insert into amigo.support_requests(event_id,subject,message) values(p_event,btrim(p_subject),btrim(p_message))
    returning id into ticket;
  return ticket;
end $$;

CREATE OR REPLACE FUNCTION public.amigo_admin_data(p_view text, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare result jsonb; page_offset integer := greatest(coalesce(p_offset,0),0);
begin
  if not public.amigo_is_admin() then raise exception 'Acceso reservado a administración.'; end if;
  case p_view
  when 'database' then
    select jsonb_build_array(jsonb_build_object(
      'used_bytes',pg_database_size(current_database()),'plan','Free','limit_bytes',500000000
    )) into result;
  when 'users' then
    select coalesce(jsonb_agg(to_jsonb(r)),'[]'::jsonb) into result from (
      select u.id,coalesce(p.display_name,u.raw_user_meta_data->>'full_name','') as name,
        split_part(u.email,'@',1) as username,
        case when u.raw_app_meta_data->>'amigo_auth'='username' then 'Usuario' else coalesce(u.raw_app_meta_data->>'provider','Cuenta') end as method,
        coalesce(u.raw_app_meta_data->>'amigo_auth'='username'
          and u.email like '%@amigo-invisible.invalid'
          and not exists(select 1 from auth.identities i where i.user_id=u.id and i.provider<>'email'),false) as can_reset,
        coalesce(nullif(btrim(p.contact_email),''), case when lower(u.email) not like '%.invalid' then u.email end) as contact_email,
        p.avatar,u.created_at,u.last_sign_in_at
      from auth.users u left join public.amigo_profiles p on p.user_id=u.id
      order by u.created_at desc,u.id limit 20 offset page_offset
    ) r;
  when 'active','history' then
    select coalesce(jsonb_agg(to_jsonb(r)),'[]'::jsonb) into result from (
      select e.id,e.title,e.join_code,e.close_date,e.gift_date,e.capacity,e.drawn_at is not null as drawn,
        (select count(*) from amigo.members m where m.event_id=e.id) as count
      from amigo.events e
      where (e.drawn_at is not null and amigo.today()>=e.gift_date) = (p_view='history')
      order by e.gift_date,e.id limit 20 offset page_offset
    ) r;
  when 'support' then
    select coalesce(jsonb_agg(to_jsonb(r)),'[]'::jsonb) into result from (
      select s.id,s.subject,s.message,s.status,s.response,s.created_at,e.title as event,s.event_id,
        s.attachment is not null as has_attachment,
        case when s.source='guest_error' then 'Sin iniciar sesión'
          else coalesce(p.display_name,split_part(u.email,'@',1),'Cuenta eliminada') end as author,p.avatar as author_avatar
      from amigo.support_requests s
      left join amigo.events e on e.id=s.event_id
      left join auth.users u on u.id=s.user_id
      left join public.amigo_profiles p on p.user_id=u.id
      order by (s.status='resuelto'),s.created_at desc,s.id desc limit 20 offset page_offset
    ) r;
  when 'audit' then
    select coalesce(jsonb_agg(to_jsonb(r)),'[]'::jsonb) into result from (
      select log.entry_id,log.at,log.action,log.target,coalesce(p.display_name,split_part(u.email,'@',1),case when log.id is not null then 'Cuenta eliminada' end) as actor,p.avatar as actor_avatar
      from (select a.at,case when a.action='amigo_profiles.insert' and a.actor is null then 'amigo_profiles.signup'
          when a.action in ('amigo_profiles.insert','amigo_profiles.update') and a.actor is not null and a.actor <> a.target
          then 'amigo_profiles.admin_update' else a.action end as action,a.target,(case when a.action='amigo_profiles.insert' then coalesce(a.actor,a.target) else a.actor end)::text as id,'app:'||a.id::text as entry_id from amigo.audit a
        union all
        select a.created_at,'auth.'||(a.payload->>'action'),null::uuid,a.payload->>'actor_id','auth:'||a.id::text
        from auth.audit_log_entries a
        where a.payload->>'action' in ('login','logout','user_signedup','user_deleted')
      ) log
      left join auth.users u on u.id::text=log.id
      left join public.amigo_profiles p on p.user_id=u.id
      order by log.at desc,log.entry_id limit 20 offset page_offset
    ) r;
  else raise exception 'Vista desconocida.';
  end case;
  return result;
end $function$;
notify pgrst,'reload schema';
