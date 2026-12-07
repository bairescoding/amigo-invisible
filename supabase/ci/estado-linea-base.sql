with objects as (
  select to_regclass('amigo.global_admin_config') is not null as admin_config,
    to_regnamespace('amigo') is not null or to_regclass('public.amigo_profiles') is not null as existing
)
select existing, admin_config,
  admin_config
    and to_regclass('public.amigo_email_claims') is not null
    and to_regclass('amigo.support_replies') is not null
    and to_regclass('amigo.password_policy') is not null
    and to_regclass('amigo.password_resets') is not null
    and to_regprocedure('public.amigo_panel_page(text,integer)') is not null
    and to_regprocedure('public.amigo_list_page(text,integer)') is not null
    and to_regprocedure('public.amigo_admin_issue_password(uuid)') is not null
    and to_regprocedure('public.amigo_registration_password_hash(text)') is not null
    and to_regprocedure('public.amigo_admin_export_backup()') is not null
    and coalesce(position('log.entry_id,log.at,log.action,log.target' in
      pg_get_functiondef(to_regprocedure('public.amigo_admin_data(text,integer)'))),0)>0
    and coalesce(position('delete from amigo.members where id is not null' in
      pg_get_functiondef(to_regprocedure('public.amigo_admin_restore_backup(text,text,boolean)'))),0)>0
    and not exists(select 1 from pg_constraint where conrelid=to_regclass('amigo.members') and conname='members_phone_required')
    and exists(select 1 from pg_trigger where tgrelid=to_regclass('auth.users') and tgname='amigo_local_password_policy' and tgenabled<>'D')
    as verified
from objects;
