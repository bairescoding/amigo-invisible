create table amigo.personal_data_deliveries (
  ticket_id uuid primary key references amigo.support_requests(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  delivered_at timestamptz not null default now(),
  report jsonb not null
);
alter table amigo.personal_data_deliveries enable row level security;
revoke all on amigo.personal_data_deliveries from public,anon,authenticated;

create function amigo.personal_data_report(p_user uuid)
returns jsonb language sql stable set search_path='' as $$
  select jsonb_build_object(
    'cuenta',jsonb_build_object(
      'nombre_visible',p.display_name,'correo_de_contacto',p.contact_email,'fecha_de_alta',u.created_at,
      'proveedor',u.raw_app_meta_data->>'provider'
    ),
    'sorteos_organizados',coalesce((
      select jsonb_agg(jsonb_build_object('titulo',e.title,'cierre',e.close_date,'entrega',e.gift_date)
        order by e.gift_date,e.id)
      from amigo.events e where e.owner_id=u.id
    ),'[]'::jsonb),
    'pedidos_de_soporte',coalesce((
      select jsonb_agg(jsonb_build_object('fecha',s.created_at,'estado',s.status) order by s.created_at,s.id)
      from amigo.support_requests s where s.user_id=u.id
    ),'[]'::jsonb),
    'opiniones',coalesce((
      select jsonb_agg(jsonb_build_object('fecha',f.created_at,'reaccion',f.rating) order by f.created_at,f.id)
      from amigo.feedback_responses f where f.user_id=u.id
    ),'[]'::jsonb),
    'avisos_leidos',coalesce((
      select jsonb_agg(jsonb_build_object('tipo',n.kind,'fecha_de_lectura',n.read_at)
        order by n.read_at,n.event_id,n.kind,n.occurrence)
      from amigo.notification_reads n where n.user_id=u.id
    ),'[]'::jsonb)
  )
  from auth.users u left join public.amigo_profiles p on p.user_id=u.id
  where u.id=p_user and u.deleted_at is null
$$;
revoke all on function amigo.personal_data_report(uuid) from public,anon,authenticated;

create function public.amigo_support_personal_data(p_id uuid,p_action text,p_review text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  ticket amigo.support_requests;
  individual_report jsonb;
  review text;
begin
  if auth.uid() is null or not exists (
    select 1 from auth.users u where u.id=auth.uid() and u.deleted_at is null
      and not coalesce(u.banned_until>now(),false)
  ) then raise exception 'Iniciá sesión para continuar.'; end if;

  if p_action='download' then
    select d.report || jsonb_build_object('fecha_de_entrega',d.delivered_at) into individual_report
      from amigo.personal_data_deliveries d join amigo.support_requests s on s.id=d.ticket_id
      where d.ticket_id=p_id and d.user_id=auth.uid() and s.user_id=d.user_id;
    return individual_report;
  end if;

  if not public.amigo_is_admin() or p_action is null or p_action not in ('preview','deliver') then
    raise exception 'Acceso reservado a administración.';
  end if;
  select * into ticket from amigo.support_requests s
    where s.id=p_id and s.user_id is not null and s.source is null and s.event_id is null
      and s.subject='Solicitud de datos personales' and s.message='Solicito una copia de mis datos personales.'
    for update;
  if not found then raise exception 'No encontramos una solicitud de datos válida.'; end if;
  if exists (select 1 from amigo.personal_data_deliveries d where d.ticket_id=p_id) then
    return jsonb_build_object('delivered',true);
  end if;

  -- La cuenta se toma del pedido y nunca de un parámetro enviado por el navegador.
  individual_report := amigo.personal_data_report(ticket.user_id);
  if individual_report is null then raise exception 'La cuenta solicitante ya no está disponible.'; end if;
  review := encode(sha256(convert_to(individual_report::text,'UTF8')),'hex');
  if p_action='preview' then
    return jsonb_build_object('report',individual_report,'review',review);
  end if;
  if p_review is distinct from review then
    raise exception 'Los datos cambiaron. Volvé a generar la vista previa antes de entregar la copia.';
  end if;
  insert into amigo.personal_data_deliveries(ticket_id,user_id,report) values(p_id,ticket.user_id,individual_report);
  perform public.amigo_admin_support(p_id,'resuelto','Tu copia de datos personales está disponible para descargar desde este pedido.');
  return jsonb_build_object('delivered',true);
end $$;
revoke all on function public.amigo_support_personal_data(uuid,text,text) from public,anon,authenticated;
grant execute on function public.amigo_support_personal_data(uuid,text,text) to authenticated;
notify pgrst,'reload schema';
