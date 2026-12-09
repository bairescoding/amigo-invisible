create function public.amigo_admin_support_page(p_status text default 'open',p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  page_rows jsonb;
  has_more boolean;
begin
  if not public.amigo_is_admin() then raise exception 'Acceso reservado a administración.'; end if;
  if p_status is null or p_status not in ('open','pendiente','en revision','resuelto','all') then
    raise exception 'Estado de soporte inválido.';
  end if;

  select coalesce(jsonb_agg(to_jsonb(r) order by (r.status='resuelto'),r.created_at desc,r.id desc),'[]'::jsonb)
  into page_rows
  from (
    select s.id,s.subject,s.status,s.created_at
    from amigo.support_requests s
    where p_status='all' or (p_status='open' and s.status in ('pendiente','en revision')) or s.status=p_status
    order by (s.status='resuelto'),s.created_at desc,s.id desc
    limit 21 offset greatest(coalesce(p_offset,0),0)
  ) r;
  has_more := jsonb_array_length(page_rows)>20;
  if has_more then page_rows := page_rows - 20; end if;
  return jsonb_build_object('rows',page_rows,'has_more',has_more);
end $$;

create function public.amigo_admin_support_detail(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  detail jsonb;
begin
  if not public.amigo_is_admin() then raise exception 'Acceso reservado a administración.'; end if;
  select jsonb_build_object(
    'status',s.status,'message',s.message,'event',e.title,'has_attachment',s.attachment is not null,
    'author',case when s.source='guest_error' then 'Sin iniciar sesión'
      else coalesce(p.display_name,split_part(u.email,'@',1),'Cuenta eliminada') end,
    'author_avatar',p.avatar
  ) into detail
  from amigo.support_requests s
  left join amigo.events e on e.id=s.event_id
  left join auth.users u on u.id=s.user_id
  left join public.amigo_profiles p on p.user_id=u.id
  where s.id=p_id;
  if not found then raise exception 'No encontramos el pedido.'; end if;
  return detail;
end $$;

revoke all on function public.amigo_admin_support_page(text,integer),public.amigo_admin_support_detail(uuid)
  from public,anon,authenticated;
grant execute on function public.amigo_admin_support_page(text,integer),public.amigo_admin_support_detail(uuid)
  to authenticated;
notify pgrst,'reload schema';
