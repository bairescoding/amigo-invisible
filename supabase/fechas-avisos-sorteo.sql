-- Aplicar después de aviso-correo-sorteo.sql.
begin;
alter table amigo.events add column redrawn boolean not null default false;
create or replace function amigo.perform_draw(p_event uuid,p_redraw boolean,p_expected timestamptz)
returns void language plpgsql security definer set search_path='' as $$
declare
  e amigo.events;
  givers uuid[];
  previous_recipients uuid[];
  recipients uuid[];
  n integer;
begin
  if auth.uid() is null then raise exception 'Iniciá sesión.'; end if;
  select * into e from amigo.events where id=p_event for update;
  if not found or e.owner_id<>auth.uid() then raise exception 'Solo quien organiza puede sortear.'; end if;
  if amigo.today()<e.close_date then raise exception 'Todavía no llegó la fecha de cierre.'; end if;
  if p_redraw then
    if e.drawn_at is null or amigo.today()>=e.gift_date then raise exception 'Solo se puede volver a sortear mientras el sorteo esté vigente.'; end if;
    if e.drawn_at is distinct from p_expected then raise exception 'El resultado cambió. Actualizá el sorteo antes de volver a intentarlo.'; end if;
  elsif e.drawn_at is not null then raise exception 'El sorteo ya se hizo.'; end if;

  select array_agg(id order by id),array_agg(recipient order by id)
    into givers,previous_recipients from amigo.members where event_id=e.id;
  n := coalesce(cardinality(givers),0);
  if n<2 then raise exception 'Necesitás al menos dos personas.'; end if;
  -- Una permutación uniforme, descartando las autoasignaciones, da igual
  -- probabilidad a toda combinación válida. En un nuevo sorteo se excluye
  -- la combinación anterior cuando hay más de una alternativa.
  loop
    select array_agg(id order by gen_random_uuid(),id) into recipients from unnest(givers) as u(id);
    exit when (not p_redraw or n=2 or recipients is distinct from previous_recipients)
      and not exists(select 1 from generate_subscripts(givers,1) as s(i) where givers[i]=recipients[i]);
  end loop;
  if p_redraw then
    update amigo.members set recipient=null where event_id=e.id and recipient is not null;
  end if;
  update amigo.members m set recipient=recipients[s.i]
    from generate_subscripts(givers,1) s(i) where m.event_id=e.id and m.id=givers[s.i];
  update amigo.events set drawn_at=greatest(clock_timestamp(),e.drawn_at+interval '1 microsecond'),redrawn=p_redraw where id=e.id;
end $$;

CREATE OR REPLACE FUNCTION public.amigo_event_detail(p_event uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select detail || jsonb_build_object(
    'join_code', case when e.link_enrollment then e.join_code end,
    'can_add', e.owner_id = auth.uid() and e.drawn_at is null and amigo.today() < e.close_date,
    'manual_members', case when e.owner_id = auth.uid() and e.drawn_at is null and amigo.today() < e.close_date then (
      select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'name',m.full_name,'editable',m.added_manually,'email',case when m.added_manually then m.email end,
        'phone',case when m.added_manually then m.phone end,'avatar',profile.avatar)
        order by lower(m.full_name),m.id),'[]'::jsonb)
      from amigo.members m
      left join auth.users account on lower(account.email)=m.email and account.email_confirmed_at is not null
      left join public.amigo_profiles profile on profile.user_id=account.id
      where m.event_id=e.id
    ) else null end,
    'draw_version',e.drawn_at,'redrawn',e.redrawn,
    'notice_code',case when e.owner_id=auth.uid() then e.join_code end,
    'can_redraw',e.owner_id=auth.uid() and e.drawn_at is not null and amigo.today()<e.gift_date and (detail->>'total')::integer>=2,
    'draw_date', (e.drawn_at at time zone 'America/Argentina/Buenos_Aires')::date,
    'participants', case when (detail->>'owner')::boolean or (detail->>'joined')::boolean then (
      select coalesce(jsonb_agg(m.full_name order by lower(m.full_name), m.id), '[]'::jsonb)
      from amigo.members m where m.event_id = p_event
    ) else null end,
    'participant_profiles', case when (detail->>'owner')::boolean or (detail->>'joined')::boolean then (
      select coalesce(jsonb_agg(jsonb_build_object('name', m.full_name, 'avatar', profile.avatar)
        order by lower(m.full_name), m.id), '[]'::jsonb)
      from amigo.members m
      left join auth.users account on lower(account.email) = m.email and account.email_confirmed_at is not null
      left join public.amigo_profiles profile on profile.user_id = account.id
      where m.event_id = p_event
    ) else null end
  )
  from public.amigo_get(p_event) as result(detail)
  join amigo.events e on e.id = p_event
  where auth.uid() is not null
$function$
;



CREATE OR REPLACE FUNCTION public.amigo_list_page(p_view text, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with viewer as materialized (
    select auth.uid() as id, amigo.verified_email() as email, amigo.today() as today
  ), candidates as materialized (
    select e.id,e.title,e.gift_date,e.join_code,e.link_enrollment,e.drawn_at,e.redrawn,e.close_date,e.capacity,v.today,v.email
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
        'link_enrollment',e.link_enrollment,'join_code',case when e.link_enrollment then e.join_code end,'gift',e.gift_date,'today',e.today,'drawn',e.drawn_at is not null,'draw_version',e.drawn_at,'redrawn',e.redrawn,'close',e.close_date,
        'draw_date',(e.drawn_at at time zone 'America/Argentina/Buenos_Aires')::date,
        'open',e.drawn_at is null and e.today < e.close_date and (e.capacity is null or
          (select count(*) from amigo.members m where m.event_id=e.id) < e.capacity),
        'has_recipient',exists(select 1 from amigo.members m where m.event_id=e.id
          and m.email=e.email and m.recipient is not null)
      ) end order by e.gift_date,e.title,e.id),'[]'::jsonb))
  from visible e
$function$
;

create or replace function public.amigo_draw_email_info(p_event uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare e amigo.events;
begin
  if auth.uid() is null then raise exception 'Iniciá sesión.'; end if;
  select * into e from amigo.events where id=p_event;
  if not found or e.owner_id<>auth.uid() then raise exception 'Solo quien organiza puede preparar el aviso.'; end if;
  if e.drawn_at is not null and amigo.today()>=e.gift_date then raise exception 'Los sorteos históricos no se pueden compartir.'; end if;
  return (
    with addresses as (
      select case when m.email like '%@amigo-invisible.invalid' then lower(btrim(p.contact_email))
        else m.email end as email
      from amigo.members m
      left join auth.users u on lower(u.email)=m.email
      left join public.amigo_profiles p on p.user_id=u.id
      where m.event_id=e.id
    ), validated as (
      select case when email ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
        and email not like '%.invalid' and char_length(email)<=254 then email end as email
      from addresses
    )
    select jsonb_build_object('title',e.title,'code',e.join_code,'close',e.close_date,'gift',e.gift_date,
      'drawn',e.drawn_at is not null,'redrawn',e.redrawn,
      'draw_date',(e.drawn_at at time zone 'America/Argentina/Buenos_Aires')::date,
      'emails',coalesce(jsonb_agg(distinct email order by email) filter(where email is not null),'[]'::jsonb),
      'missing',count(*) filter(where email is null))
    from validated
  );
end $$;

notify pgrst,'reload schema';
commit;
