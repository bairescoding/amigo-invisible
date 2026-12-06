-- Aplicar después de seguridad-cuentas.sql.
begin;
-- El control diferido de correos verifica las altas cuando Auth ya guardó
-- app_metadata. El control de contraseña aplica solo a modificaciones.
drop trigger amigo_local_password_policy on auth.users;
create trigger amigo_local_password_policy before update of encrypted_password on auth.users
for each row execute function amigo.local_password_policy();

alter table amigo.password_policy drop constraint password_policy_min_length_check;
alter table amigo.password_policy add constraint password_policy_min_length_check check (min_length between 4 and 64);

create or replace function public.amigo_admin_password_policy(p_min_length integer,p_complex boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
  if not public.amigo_is_admin() then raise exception 'No tenés permiso.'; end if;
  if p_min_length is null or p_min_length not between 4 and 64 or p_complex is null then
    raise exception 'Elegí un mínimo de 4 a 64 caracteres.';
  end if;
  update amigo.password_policy set min_length=p_min_length,complex=p_complex where singleton;
  insert into amigo.audit(actor,action) values(auth.uid(),'auth.password_policy_updated');
end $$;

create function public.amigo_registration_password_hash(p_password text) returns text
language sql volatile security definer set search_path='' as $$
  select case when amigo.password_is_valid(p_password)
    then extensions.crypt(p_password,extensions.gen_salt('bf',10)) end
$$;
revoke all on function public.amigo_registration_password_hash(text) from public,anon,authenticated;
grant execute on function public.amigo_registration_password_hash(text) to service_role;

-- Los roles y credenciales de Auth, los secretos, las sesiones y los datos
-- transitorios quedan fuera. Las cuentas asociadas deben existir en destino.
create function public.amigo_admin_export_backup() returns text
language plpgsql stable security definer set search_path='' as $$
begin
  if not public.amigo_is_admin() then raise exception 'No tenés permiso.'; end if;
  return jsonb_build_object(
    'format',1,
    'created_at',now(),
    'events',coalesce((select jsonb_agg(e order by e.id) from amigo.events e),'[]'),
    'members',coalesce((select jsonb_agg(m order by m.event_id,m.id) from amigo.members m),'[]'),
    'profiles',coalesce((select jsonb_agg(p order by p.user_id) from public.amigo_profiles p),'[]'),
    'support_requests',coalesce((select jsonb_agg(s order by s.id) from amigo.support_requests s),'[]'),
    'support_replies',coalesce((select jsonb_agg(r order by r.id) from amigo.support_replies r),'[]'),
    'audit',coalesce((select jsonb_agg(a order by a.id) from amigo.audit a),'[]'),
    'password_policy',(select to_jsonb(p) from amigo.password_policy p where singleton)
  )::text;
end $$;

create function public.amigo_admin_restore_backup(p_snapshot text,p_confirmation text,p_preview boolean) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  snapshot jsonb;
  key text;
  summary jsonb := '{}'::jsonb;
  next_id bigint;
begin
  if not public.amigo_is_admin() then raise exception 'No tenés permiso.'; end if;
  if p_snapshot is null or p_preview is null then raise exception 'Respaldo inválido.'; end if;
  snapshot := p_snapshot::jsonb;
  if (snapshot->'format') is distinct from '1'::jsonb then raise exception 'Formato de respaldo incompatible.'; end if;
  foreach key in array array['events','members','profiles','support_requests','support_replies','audit'] loop
    if jsonb_typeof(snapshot->key) is distinct from 'array' then raise exception 'El respaldo está incompleto.'; end if;
    summary := summary || jsonb_build_object(key,jsonb_array_length(snapshot->key));
  end loop;
  if jsonb_typeof(snapshot->'password_policy') is distinct from 'object'
    or not exists(select 1 from jsonb_populate_record(null::amigo.password_policy,snapshot->'password_policy') p
      where p.singleton and p.min_length between 4 and 64 and p.complex is not null) then
    raise exception 'El respaldo no contiene una política válida.';
  end if;
  if exists (
    select 1 from (
      select e.owner_id id from jsonb_populate_recordset(null::amigo.events,snapshot->'events') e
      union select p.user_id from jsonb_populate_recordset(null::public.amigo_profiles,snapshot->'profiles') p
      union select s.user_id from jsonb_populate_recordset(null::amigo.support_requests,snapshot->'support_requests') s
    ) required where required.id is not null and not exists(select 1 from auth.users u where u.id=required.id)
  ) then raise exception 'Hay cuentas del respaldo que no existen con el mismo ID en este proyecto.'; end if;
  if p_preview then return summary; end if;
  if p_confirmation is distinct from 'RESTAURAR' then raise exception 'Escribí RESTAURAR para confirmar.'; end if;

  set local lock_timeout = '5s';
  lock table amigo.events,amigo.members,amigo.support_requests,amigo.support_replies,
    public.amigo_profiles,amigo.audit,amigo.password_policy in exclusive mode;
  delete from amigo.support_replies;
  delete from amigo.support_requests;
  delete from amigo.members;
  delete from amigo.events;
  delete from public.amigo_profiles;
  insert into public.amigo_profiles select * from jsonb_populate_recordset(null::public.amigo_profiles,snapshot->'profiles');
  insert into amigo.events select * from jsonb_populate_recordset(null::amigo.events,snapshot->'events');
  insert into amigo.members select * from jsonb_populate_recordset(null::amigo.members,snapshot->'members');
  insert into amigo.support_requests select * from jsonb_populate_recordset(null::amigo.support_requests,snapshot->'support_requests');
  insert into amigo.support_replies overriding system value
    select * from jsonb_populate_recordset(null::amigo.support_replies,snapshot->'support_replies');
  delete from amigo.audit;
  insert into amigo.audit overriding system value
    select * from jsonb_populate_recordset(null::amigo.audit,snapshot->'audit');
  select greatest(coalesce(max(id),0)+1,1) into next_id from amigo.audit;
  execute format('alter table amigo.audit alter column id restart with %s',next_id);
  select greatest(coalesce(max(id),0)+1,1) into next_id from amigo.support_replies;
  execute format('alter table amigo.support_replies alter column id restart with %s',next_id);
  update amigo.password_policy original set min_length=p.min_length,complex=p.complex
    from jsonb_populate_record(null::amigo.password_policy,snapshot->'password_policy') p
    where original.singleton;
  insert into amigo.audit(actor,action) values(auth.uid(),'database.restored');
  return summary;
end $$;

revoke all on function public.amigo_admin_export_backup(), public.amigo_admin_restore_backup(text,text,boolean)
  from public,anon,authenticated;
grant execute on function public.amigo_admin_export_backup(), public.amigo_admin_restore_backup(text,text,boolean)
  to authenticated;
notify pgrst,'reload schema';
commit;
