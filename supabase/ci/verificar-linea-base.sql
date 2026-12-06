-- Comprobaciones de la instalación manual v1.18.10 antes de registrar su línea base.
do $$
begin
  if to_regclass('public.amigo_profiles') is null
     or to_regclass('public.amigo_email_claims') is null
     or to_regclass('amigo.members') is null
     or to_regclass('amigo.support_replies') is null
     or to_regclass('amigo.password_policy') is null
     or to_regclass('amigo.password_resets') is null
     or to_regclass('amigo.global_admin_config') is null
     or to_regprocedure('public.amigo_panel_page(text,integer)') is null
     or to_regprocedure('public.amigo_list_page(text,integer)') is null
     or to_regprocedure('public.amigo_create_with_people(text,date,date,integer,boolean,jsonb)') is null
     or to_regprocedure('public.amigo_admin_issue_password(uuid)') is null
     or to_regprocedure('public.amigo_registration_password_hash(text)') is null
     or to_regprocedure('public.amigo_admin_export_backup()') is null
     or to_regprocedure('public.amigo_admin_restore_backup(text,text,boolean)') is null
     or to_regprocedure('public.amigo_admin_data(text,integer)') is null
  then raise exception 'Faltan objetos requeridos por la línea base v1.18.10.'; end if;
  if position('log.entry_id,log.at,log.action,log.target' in
      pg_get_functiondef('public.amigo_admin_data(text,integer)'::regprocedure))=0
     or position('delete from amigo.members where id is not null' in
      pg_get_functiondef('public.amigo_admin_restore_backup(text,text,boolean)'::regprocedure))=0
     or exists(select 1 from pg_constraint where conrelid='amigo.members'::regclass and conname='members_phone_required')
     or not exists(select 1 from pg_trigger where tgrelid='auth.users'::regclass and tgname='amigo_local_password_policy' and tgenabled<>'D')
  then raise exception 'La instalación manual no coincide con los controles de la línea base.'; end if;
end $$;
