-- Agregar el total de participantes en las tarjetas de sorteos.
begin;
CREATE OR REPLACE FUNCTION public.amigo_list_page(p_view text, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with viewer as materialized (
    select auth.uid() as id, amigo.verified_email() as email, amigo.today() as today
  ), candidates as materialized (
    select e.id,e.title,e.gift_date,e.join_code,e.link_enrollment,e.drawn_at,e.redrawn,e.close_date,e.capacity,v.today,v.email,e.owner_id=v.id as owner
    from amigo.events e cross join viewer v
    where v.id is not null and p_view in ('workspace','history','support')
      and (e.owner_id = v.id or exists (
        select 1 from amigo.members m where m.event_id=e.id and m.email=v.email
      ))
      -- Mantener la clasificación antes del límite para todos los consumidores.
      and (e.drawn_at is not null and v.today >= e.gift_date) = (p_view = 'history')
    order by e.gift_date,e.title,e.id limit 21 offset greatest(p_offset,0)
  ), visible as (
    select * from candidates order by gift_date,title,id limit 20
  )
  select jsonb_build_object('has_more',(select count(*) > 20 from candidates),
    'rows',coalesce(jsonb_agg(
      jsonb_build_object('id',e.id,'title',e.title) ||
      case when p_view='support' then '{}'::jsonb else jsonb_build_object(
        'owner',e.owner,'notice_code',case when e.owner then e.join_code end,'link_enrollment',e.link_enrollment,'join_code',case when e.link_enrollment then e.join_code end,'gift',e.gift_date,'today',e.today,'drawn',e.drawn_at is not null,'draw_version',e.drawn_at,'redrawn',e.redrawn,'close',e.close_date,
        'draw_date',(e.drawn_at at time zone 'America/Argentina/Buenos_Aires')::date,
        'total',enrollment.total,
        'open',e.drawn_at is null and e.today < e.close_date and (e.capacity is null or enrollment.total < e.capacity),
        'has_recipient',exists(select 1 from amigo.members m where m.event_id=e.id
          and m.email=e.email and m.recipient is not null)
      ) end order by e.gift_date,e.title,e.id),'[]'::jsonb))
  from visible e
  left join lateral (
    select count(*) as total
    from amigo.members m
    where p_view <> 'support' and m.event_id = e.id
  ) enrollment on true
$function$
;

commit;
