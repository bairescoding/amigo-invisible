alter table amigo.password_policy
  add column idle_minutes integer not null default 30 check (idle_minutes between 5 and 120);

create or replace function public.amigo_password_policy() returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('min_length',min_length,'complex',complex,'idle_minutes',idle_minutes)
  from amigo.password_policy where singleton
$$;

create function public.amigo_admin_idle_policy(p_minutes integer) returns void
language plpgsql security definer set search_path='' as $$
begin
  if not public.amigo_is_admin() then raise exception 'Acceso reservado a administración.'; end if;
  if p_minutes is null or p_minutes not between 5 and 120 then
    raise exception 'Elegí entre 5 y 120 minutos de inactividad.';
  end if;
  update amigo.password_policy set idle_minutes=p_minutes where singleton;
  insert into amigo.audit(actor,action) values(auth.uid(),'auth.idle_policy_updated');
end $$;

revoke all on function public.amigo_admin_idle_policy(integer) from public,anon,authenticated;
grant execute on function public.amigo_admin_idle_policy(integer) to authenticated;
notify pgrst,'reload schema';
