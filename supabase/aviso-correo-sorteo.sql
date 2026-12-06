-- Aplicar después de sorteo-aleatorio-y-repeticion.sql.
begin;
create function public.amigo_draw_email_info(p_event uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare e amigo.events;
begin
  if auth.uid() is null then raise exception 'Iniciá sesión.'; end if;
  select * into e from amigo.events where id=p_event;
  if not found or e.owner_id<>auth.uid() then raise exception 'Solo quien organiza puede preparar el aviso.'; end if;
  if e.drawn_at is null then raise exception 'Primero hacé el sorteo.'; end if;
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
    select jsonb_build_object('title',e.title,'code',e.join_code,
      'emails',coalesce(jsonb_agg(distinct email order by email) filter(where email is not null),'[]'::jsonb),
      'missing',count(*) filter(where email is null))
    from validated
  );
end $$;
revoke all on function public.amigo_draw_email_info(uuid) from public,anon,authenticated;
grant execute on function public.amigo_draw_email_info(uuid) to authenticated;

create or replace function public.amigo_resolve_code(p_code text)
returns uuid language sql stable security definer set search_path='' as $$
  select e.id from amigo.events e
  where auth.uid() is not null
    and e.join_code=upper(regexp_replace(p_code,'[-[:space:]]','','g'))
    and (e.link_enrollment or e.owner_id=auth.uid() or exists (
      select 1 from amigo.members m where m.event_id=e.id and m.email=amigo.verified_email()
    ))
$$;
notify pgrst,'reload schema';
commit;
