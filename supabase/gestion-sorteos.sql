-- Apply after modalidad-inscripcion.sql.
begin;
create function public.amigo_create_with_people(
 p_title text,p_gift date,p_close date,p_capacity integer,p_link_enrollment boolean,p_people jsonb
) returns uuid language plpgsql security definer set search_path='' as $$
declare
  event_id uuid;
  person jsonb;
begin
  if jsonb_typeof(p_people) is distinct from 'array' then raise exception 'Revisá la lista de participantes.'; end if;
  event_id := public.amigo_create_with_enrollment(p_title,p_gift,p_close,
    case when p_link_enrollment then null else p_capacity end,p_link_enrollment);
  for person in select value from jsonb_array_elements(p_people) loop
    perform public.amigo_save_manual_member(event_id,null,person->>'name',person->>'email',person->>'phone');
  end loop;
  return event_id;
end $$;

create function public.amigo_remove_manual_member(p_event uuid,p_member uuid)
returns void language plpgsql security definer set search_path='' as $$
declare e amigo.events;
begin
  if auth.uid() is null then raise exception 'Iniciá sesión.'; end if;
  select * into e from amigo.events where id=p_event for update;
  if not found or e.owner_id<>auth.uid() then raise exception 'Solo quien organiza puede quitar participantes.'; end if;
  if e.drawn_at is not null or amigo.today()>=e.close_date then raise exception 'La inscripción está cerrada.'; end if;
  delete from amigo.members where event_id=e.id and id=p_member and added_manually;
  if not found then raise exception 'No encontramos ese participante agregado manualmente.'; end if;
  insert into amigo.audit(actor,action,target) values(auth.uid(),'members.manual_delete',p_member);
end $$;

create function public.amigo_delete_event(p_event uuid,p_confirmation text)
returns void language plpgsql security definer set search_path='' as $$
declare e amigo.events;
begin
  if auth.uid() is null then raise exception 'Iniciá sesión.'; end if;
  if p_confirmation is distinct from 'ELIMINAR' then raise exception 'Escribí ELIMINAR para confirmar.'; end if;
  select * into e from amigo.events where id=p_event for update;
  if not found or (e.owner_id<>auth.uid() and not public.amigo_is_admin()) then raise exception 'No tenés permiso para eliminar este sorteo.'; end if;
  if e.drawn_at is not null and amigo.today()>=e.gift_date then raise exception 'Los sorteos históricos no se pueden eliminar.'; end if;
  delete from amigo.events where id=e.id;
end $$;
revoke all on function public.amigo_create_with_people(text,date,date,integer,boolean,jsonb),
 public.amigo_remove_manual_member(uuid,uuid), public.amigo_delete_event(uuid,text) from public,anon,authenticated;
grant execute on function public.amigo_create_with_people(text,date,date,integer,boolean,jsonb),
 public.amigo_remove_manual_member(uuid,uuid), public.amigo_delete_event(uuid,text) to authenticated;
notify pgrst,'reload schema';
commit;
