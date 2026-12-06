-- Aplicar después de modalidad-inscripcion.sql.
begin;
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
      select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'name',m.full_name,'email',m.email,'phone',m.phone,'avatar',profile.avatar)
        order by lower(m.full_name),m.id),'[]'::jsonb)
      from amigo.members m
      left join auth.users account on lower(account.email)=m.email and account.email_confirmed_at is not null
      left join public.amigo_profiles profile on profile.user_id=account.id
      where m.event_id=e.id and m.added_manually
    ) else null end,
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

commit;
