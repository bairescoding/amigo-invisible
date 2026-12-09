create table amigo.draw_exclusions (
  event_id uuid not null,
  giver_id uuid not null,
  excluded_id uuid not null,
  primary key (event_id, giver_id),
  foreign key (event_id, giver_id) references amigo.members(event_id, id) on delete cascade,
  foreign key (event_id, excluded_id) references amigo.members(event_id, id) on delete cascade,
  check (giver_id <> excluded_id)
);
create index on amigo.draw_exclusions(event_id, excluded_id);
alter table amigo.draw_exclusions enable row level security;
revoke all on amigo.draw_exclusions from public, anon, authenticated;

-- Una corrección de correo puede reemplazar a la persona asociada a una fila.
create function amigo.clear_draw_exclusions_on_email_change()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  delete from amigo.draw_exclusions
  where event_id=old.event_id and (giver_id=old.id or excluded_id=old.id);
  return new;
end $$;
revoke all on function amigo.clear_draw_exclusions_on_email_change() from public, anon, authenticated;
create trigger clear_draw_exclusions_on_email_change
after update of email on amigo.members for each row
when (old.email is distinct from new.email)
execute function amigo.clear_draw_exclusions_on_email_change();

create function amigo.allowed_draw(p_givers uuid[], p_recipients uuid[], p_excluded uuid[])
returns boolean language sql immutable set search_path='' as $$
  select not exists (
    select 1 from generate_subscripts(p_givers,1) s(i)
    where p_recipients[i]=p_givers[i] or p_recipients[i]=p_excluded[i]
  )
$$;
revoke all on function amigo.allowed_draw(uuid[],uuid[],uuid[]) from public, anon, authenticated;

create function amigo.draw_exclusion_inputs(p_event uuid)
returns table (givers uuid[], previous_recipients uuid[], exclusions uuid[])
language sql stable set search_path='' as $$
  select array_agg(m.id order by m.id), array_agg(m.recipient order by m.id),
    array_agg(x.excluded_id order by m.id)
  from amigo.members m
  left join amigo.draw_exclusions x on x.event_id=m.event_id and x.giver_id=m.id
  where m.event_id=p_event
$$;
revoke all on function amigo.draw_exclusion_inputs(uuid) from public, anon, authenticated;

create function amigo.draw_has_solution(p_givers uuid[],p_excluded uuid[])
returns boolean language sql immutable set search_path='' as $$
  select case cardinality(p_givers)
    when 3 then
      amigo.allowed_draw(p_givers,array[p_givers[2],p_givers[3],p_givers[1]],p_excluded)
      or amigo.allowed_draw(p_givers,array[p_givers[3],p_givers[1],p_givers[2]],p_excluded)
    else not exists (
      -- Con n>=4, cada emisor tiene al menos n-2 opciones. Cualquier
      -- conjunto de n-1 emisores alcanza al menos n-1 destinatarios,
      -- pues sus pares de vetos (incluidos ellos mismos) no son idénticos.
      -- Por Hall, solo falla si un destinatario queda sin ningún emisor.
      select 1 from unnest(p_excluded) as x(id)
      where id is not null group by id having count(*)=cardinality(p_givers)-1
    )
  end
$$;
revoke all on function amigo.draw_has_solution(uuid[],uuid[]) from public, anon, authenticated;

create function public.amigo_draw_exclusion_page(p_event uuid,p_offset integer default 0)
returns jsonb language sql stable security definer set search_path='' as $$
  with viewer as materialized (
    select m.id,m.event_id
    from amigo.members m join amigo.events e on e.id=m.event_id
    where auth.uid() is not null and m.email=amigo.verified_email()
      and e.id=p_event and e.drawn_at is null
      and exists (select 1 from amigo.members other where other.event_id=e.id offset 2)
  ), candidates as materialized (
    select m.id,m.full_name
    from viewer v join amigo.members m on m.event_id=v.event_id and m.id<>v.id
    order by lower(m.full_name),m.id limit 21 offset greatest(p_offset,0)
  )
  select jsonb_build_object(
    'selected', (select jsonb_build_object('id',m.id,'name',m.full_name)
      from viewer v join amigo.draw_exclusions x on x.event_id=v.event_id and x.giver_id=v.id
      join amigo.members m on m.event_id=x.event_id and m.id=x.excluded_id),
    'available',exists(select 1 from viewer),
    'has_more',(select count(*)>20 from candidates),
    'rows',coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'name',c.full_name)
      order by lower(c.full_name),c.id)
      from (select * from candidates order by lower(full_name),id limit 20) c),'[]'::jsonb)
  )
$$;
revoke all on function public.amigo_draw_exclusion_page(uuid,integer) from public, anon, authenticated;
grant execute on function public.amigo_draw_exclusion_page(uuid,integer) to authenticated;

create function public.amigo_save_draw_exclusion(p_event uuid,p_excluded uuid)
returns void language plpgsql security definer set search_path='' as $$
declare
  e amigo.events;
  giver uuid;
  inputs record;
begin
  if auth.uid() is null then raise exception 'Iniciá sesión.'; end if;
  select * into e from amigo.events where id=p_event for update;
  if not found or e.drawn_at is not null then raise exception 'La opción ya no está disponible.'; end if;
  select id into giver from amigo.members where event_id=e.id and email=amigo.verified_email();
  if giver is null then raise exception 'Tenés que estar inscripto para elegir.'; end if;
  if p_excluded is null then
    delete from amigo.draw_exclusions where event_id=e.id and giver_id=giver;
    return;
  end if;
  if not exists (select 1 from amigo.members where event_id=e.id offset 2) then
    raise exception 'Se necesitan al menos tres participantes.';
  end if;
  if p_excluded=giver or not exists (
    select 1 from amigo.members where event_id=e.id and id=p_excluded
  ) then raise exception 'Elegí otra persona inscripta.'; end if;
  insert into amigo.draw_exclusions(event_id,giver_id,excluded_id) values(e.id,giver,p_excluded)
    on conflict (event_id,giver_id) do update set excluded_id=excluded.excluded_id;
  select * into inputs from amigo.draw_exclusion_inputs(e.id);
  if not amigo.draw_has_solution(inputs.givers,inputs.exclusions) then
    raise exception 'Con esa elección no se puede completar el sorteo. Probá con otra persona.';
  end if;
end $$;
revoke all on function public.amigo_save_draw_exclusion(uuid,uuid) from public, anon, authenticated;
grant execute on function public.amigo_save_draw_exclusion(uuid,uuid) to authenticated;

create or replace function amigo.perform_draw(p_event uuid,p_redraw boolean,p_expected timestamptz)
returns void language plpgsql security definer set search_path='' as $$
declare
  e amigo.events;
  givers uuid[];
  previous_recipients uuid[];
  recipients uuid[];
  exclusions uuid[];
  n integer;
  attempts integer := 0;
begin
  if auth.uid() is null then raise exception 'Iniciá sesión.'; end if;
  select * into e from amigo.events where id=p_event for update;
  if not found or e.owner_id<>auth.uid() then raise exception 'Solo quien organiza puede sortear.'; end if;
  if amigo.today()<e.close_date then raise exception 'Todavía no llegó la fecha de cierre.'; end if;
  if p_redraw then
    if e.drawn_at is null or amigo.today()>=e.gift_date then raise exception 'Solo se puede volver a sortear mientras el sorteo esté vigente.'; end if;
    if e.drawn_at is distinct from p_expected then raise exception 'El resultado cambió. Actualizá el sorteo antes de volver a intentarlo.'; end if;
  elsif e.drawn_at is not null then raise exception 'El sorteo ya se hizo.'; end if;

  select i.givers,i.previous_recipients,i.exclusions
    into givers,previous_recipients,exclusions from amigo.draw_exclusion_inputs(e.id) i;
  n := coalesce(cardinality(givers),0);
  if n<2 then raise exception 'Necesitás al menos dos personas.'; end if;
  if n=2 then
    recipients := array[givers[2],givers[1]];
  elsif n=3 then
    select candidate into recipients
    from (values (array[givers[2],givers[3],givers[1]]),
                 (array[givers[3],givers[1],givers[2]])) as options(candidate)
    where amigo.allowed_draw(givers,candidate,exclusions)
      and (not p_redraw or candidate is distinct from previous_recipients)
    order by gen_random_uuid() limit 1;
    if recipients is null and p_redraw then
      raise exception 'No hay otro resultado posible para este sorteo.';
    end if;
  elsif amigo.draw_has_solution(givers,exclusions) then
    -- Con al menos dos opciones por emisor, todo resultado válido tiene
    -- un ciclo alternante y por lo tanto otro resultado posible.
    -- El rechazo conserva la misma probabilidad para cada combinación válida.
    loop
      select array_agg(id order by gen_random_uuid(),id) into recipients from unnest(givers) as u(id);
      exit when (not p_redraw or recipients is distinct from previous_recipients)
        and amigo.allowed_draw(givers,recipients,exclusions);
      attempts := attempts + 1;
      if attempts >= 4096 then
        raise exception 'No pudimos generar un resultado. Volvé a intentar.';
      end if;
    end loop;
  end if;
  if recipients is null then
    raise exception 'No se puede completar el sorteo. Pediles a los participantes que revisen sus exclusiones.';
  end if;
  if p_redraw then
    update amigo.members set recipient=null where event_id=e.id and recipient is not null;
  end if;
  update amigo.members m set recipient=recipients[s.i]
    from generate_subscripts(givers,1) s(i) where m.event_id=e.id and m.id=givers[s.i];
  update amigo.events set drawn_at=greatest(clock_timestamp(),e.drawn_at+interval '1 microsecond') where id=e.id;
end $$;

notify pgrst, 'reload schema';
