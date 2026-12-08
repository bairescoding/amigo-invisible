alter table amigo.support_requests
  add column attachment text
  check (length(attachment) <= 1398130);

create function public.amigo_support_create_with_attachment(
  p_subject text, p_message text, p_event uuid, p_attachment text
) returns uuid
language plpgsql security definer set search_path='' as $$
declare
  ticket uuid;
  bytes bytea;
  mime text := split_part(p_attachment,';',1);
begin
  if auth.uid() is null then raise exception 'Iniciá sesión.'; end if;
  if p_attachment is null or length(p_attachment) > 1398130
      or split_part(p_attachment,';',2) not like 'base64,%' then
    raise exception 'Adjuntá una captura JPG, PNG o WebP de hasta 1 MB.';
  end if;
  begin
    bytes := decode(split_part(p_attachment,',',2),'base64');
  exception when data_exception then
    raise exception 'No pudimos leer la captura adjunta.';
  end;
  if octet_length(bytes) > 1048576 or not coalesce(case mime
    when 'data:image/jpeg' then substring(bytes,1,3)=decode('ffd8ff','hex')
    when 'data:image/png' then substring(bytes,1,8)=decode('89504e470d0a1a0a','hex')
    when 'data:image/webp' then substring(bytes,1,4)=decode('52494646','hex')
      and substring(bytes,9,4)=decode('57454250','hex')
    else false
  end,false) then
    raise exception 'Adjuntá una captura JPG, PNG o WebP de hasta 1 MB.';
  end if;
  ticket := public.amigo_support_create(p_subject,p_message,p_event);
  update amigo.support_requests
  set attachment=mime||';base64,'||replace(encode(bytes,'base64'),chr(10),'')
  where id=ticket;
  return ticket;
end $$;

create function public.amigo_support_attachment(p_id uuid) returns text
language sql stable security definer set search_path='' as $$
  select s.attachment from amigo.support_requests s
  where s.id=p_id and auth.uid() is not null
    and (s.user_id=auth.uid() or public.amigo_is_admin())
$$;

revoke all on function public.amigo_support_create_with_attachment(text,text,uuid,text),
  public.amigo_support_attachment(uuid) from public,anon,authenticated;
grant execute on function public.amigo_support_create_with_attachment(text,text,uuid,text),
  public.amigo_support_attachment(uuid) to authenticated;

create or replace function public.amigo_support_mine(p_offset integer default 0) returns jsonb
language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(to_jsonb(r)),'[]'::jsonb) from (
    select s.id,s.subject,s.message,s.status,s.response,s.created_at,e.title as event,s.attachment is not null as has_attachment
    from amigo.support_requests s left join amigo.events e on e.id=s.event_id
    where s.user_id=auth.uid() order by s.created_at desc,s.id desc
    limit 20 offset greatest(coalesce(p_offset,0),0)
  ) r
$$;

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
        coalesce(p.display_name,split_part(u.email,'@',1),'Cuenta eliminada') as author,p.avatar as author_avatar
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
