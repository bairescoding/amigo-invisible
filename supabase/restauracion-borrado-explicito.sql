-- Aplicar después de respaldo-aplicacion.sql.
begin;
create or replace function public.amigo_admin_restore_backup(p_snapshot text,p_confirmation text,p_preview boolean) returns jsonb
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
  delete from amigo.support_replies where id is not null;
  delete from amigo.support_requests where id is not null;
  delete from amigo.members where id is not null;
  delete from amigo.events where id is not null;
  delete from public.amigo_profiles where user_id is not null;
  insert into public.amigo_profiles select * from jsonb_populate_recordset(null::public.amigo_profiles,snapshot->'profiles');
  insert into amigo.events select * from jsonb_populate_recordset(null::amigo.events,snapshot->'events');
  insert into amigo.members select * from jsonb_populate_recordset(null::amigo.members,snapshot->'members');
  insert into amigo.support_requests select * from jsonb_populate_recordset(null::amigo.support_requests,snapshot->'support_requests');
  insert into amigo.support_replies overriding system value
    select * from jsonb_populate_recordset(null::amigo.support_replies,snapshot->'support_replies');
  delete from amigo.audit where id is not null;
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
notify pgrst,'reload schema';
commit;
