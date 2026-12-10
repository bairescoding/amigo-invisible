alter table amigo.support_requests drop constraint support_requests_source_check;
alter table amigo.support_requests add constraint support_requests_source_check
  check (source in ('app_error','guest_error','password_recovery'));

create index support_password_recovery_user_created
  on amigo.support_requests(user_id,created_at desc) where source='password_recovery';

-- Un solo registro limita todas las búsquedas públicas, incluso las que no crean un pedido.
create table amigo.password_recovery_quota (
  singleton boolean primary key default true check (singleton),
  minute_at timestamptz not null,
  minute_attempts integer not null,
  day_at timestamptz not null,
  day_attempts integer not null
);
alter table amigo.password_recovery_quota enable row level security;
revoke all on amigo.password_recovery_quota from public,anon,authenticated;

create function public.amigo_request_password_recovery(p_email text) returns text
language plpgsql security definer set search_path='' as $$
declare
  requested_email text := lower(btrim(p_email));
  minute_window timestamptz := date_trunc('minute',statement_timestamp());
  day_window timestamptz := date_trunc('day',statement_timestamp(),'UTC');
  account_id uuid;
  account_type text;
begin
  if coalesce(char_length(requested_email),0) not between 3 and 254
    or requested_email !~ '^[^[:space:][:cntrl:]@]+@[^[:space:][:cntrl:]@]+[.][^[:space:][:cntrl:]@]+$'
    or requested_email like '%.invalid' then
    return 'invalid_email';
  end if;

  insert into amigo.password_recovery_quota as quota (minute_at,minute_attempts,day_at,day_attempts)
  values (minute_window,1,day_window,1)
  on conflict (singleton) do update set
    minute_at=excluded.minute_at,
    minute_attempts=case when quota.minute_at=excluded.minute_at then quota.minute_attempts+1 else 1 end,
    day_at=excluded.day_at,
    day_attempts=case when quota.day_at=excluded.day_at then quota.day_attempts+1 else 1 end
  where (quota.minute_at<>excluded.minute_at or quota.minute_attempts<60)
    and (quota.day_at<>excluded.day_at or quota.day_attempts<600);
  if not found then return 'rate_limited'; end if;

  select u.id, case
    when claim.login_email and exists (
      select 1 from auth.identities i where i.user_id=u.id and i.provider='google'
    ) then 'google'
    when claim.contact_email and u.raw_app_meta_data->>'amigo_auth'='username'
      and u.email like '%@amigo-invisible.invalid' then 'local'
  end into account_id,account_type
  from public.amigo_email_claims claim
  join auth.users u on u.id=claim.user_id
  where claim.email=requested_email and u.deleted_at is null and u.email_confirmed_at is not null
  for key share of u;

  if account_type is null then return 'not_found'; end if;
  if account_type='google' then return 'google'; end if;

  if exists (select 1 from amigo.support_requests s where s.user_id=account_id
    and s.source='password_recovery'
    and (s.status<>'resuelto' or s.created_at>now()-interval '1 day')) then
    return 'pending';
  end if;

  insert into amigo.support_requests(user_id,source,subject,message)
  values (account_id,'password_recovery','Solicitud de restablecimiento de contraseña',
    'El usuario solicita el restablecimiento de su contraseña desde la pantalla de ingreso.'||
    E'\nCorreo solicitado: '||requested_email);
  return 'requested';
end $$;

revoke all on function public.amigo_request_password_recovery(text) from public,anon,authenticated;
grant execute on function public.amigo_request_password_recovery(text) to anon;
