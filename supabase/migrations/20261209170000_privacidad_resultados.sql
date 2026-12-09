CREATE OR REPLACE FUNCTION public.amigo_get(p_event uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  e amigo.events;
  own boolean;
  joined boolean;
  total integer;
  today date := amigo.today();
  email_address text := amigo.verified_email();
  show_all boolean;
begin
  if auth.uid() is null then raise exception 'Iniciá sesión.'; end if;
  select * into e from amigo.events where id=p_event;
  if not found then raise exception 'No encontramos el sorteo.'; end if;
  own := e.owner_id = auth.uid();
  select count(*),coalesce(bool_or(m.email=email_address),false) into total,joined
    from amigo.members m where m.event_id=e.id;
  if not e.link_enrollment and not (own or joined) then raise exception 'No encontramos el sorteo.'; end if;
  show_all := e.drawn_at is not null and today >= e.gift_date and (own or joined);
  return jsonb_build_object(
    'link_enrollment',e.link_enrollment,'title',e.title,'owner',own,'joined',joined,'today',today,'email',email_address,
    'close',e.close_date,'gift',e.gift_date,'capacity',e.capacity,'total',total,'drawn',e.drawn_at is not null,
    'open',e.drawn_at is null and today < e.close_date and (e.capacity is null or total < e.capacity),
    'can_draw',own and e.drawn_at is null and today >= e.close_date and total >= 2,
    'can_add',own and e.drawn_at is null and today >= e.close_date,
    -- El detalle solo indica si corresponde mostrar el botón de revelación.
    'recipient',e.drawn_at is not null and exists (
      select 1 from amigo.members g
      where g.event_id=e.id and g.email=email_address and g.recipient is not null
    ),
    'pairs',case when show_all then (select jsonb_agg(jsonb_build_array(g.full_name,r.full_name) order by g.full_name,g.id)
      from amigo.members g join amigo.members r on r.event_id=g.event_id and r.id=g.recipient
      where g.event_id=e.id) else null end
  );
end $function$;

notify pgrst, 'reload schema';
