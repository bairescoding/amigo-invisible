begin;
create table if not exists amigo.global_admin_config (
 singleton boolean primary key default true check (singleton),
 email text not null check (email = lower(btrim(email)) and email not like '%.invalid')
);
alter table amigo.global_admin_config enable row level security;
revoke all on amigo.global_admin_config from public, anon, authenticated;
create or replace function public.amigo_is_admin() returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from auth.users u join amigo.global_admin_config c on lower(u.email)=c.email
 where u.id=auth.uid() and u.email_confirmed_at is not null and coalesce(u.raw_app_meta_data->>'amigo_auth','') <> 'username')
$$;
revoke all on function public.amigo_is_admin() from public, anon;
grant execute on function public.amigo_is_admin() to authenticated;
commit;
