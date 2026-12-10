create or replace function public.amigo_claim_auth_email()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  old_email text;
  new_email text := nullif(lower(btrim(new.email)), '');
begin
  if tg_op = 'INSERT' then
    -- Read the final row, including metadata written later in the Auth transaction.
    select * into new from auth.users where id = new.id;
    if not found then return null; end if;
    new_email := nullif(lower(btrim(new.email)), '');
  end if;
  if tg_op = 'UPDATE' then
    old_email := nullif(lower(btrim(old.email)), '');
    if old_email like '%.invalid' then old_email := null; end if;
  end if;
  if new.raw_app_meta_data ->> 'amigo_auth' = 'username' and tg_op = 'INSERT' then
    insert into public.amigo_profiles (user_id, display_name, contact_email)
    values (new.id, coalesce(nullif(left(btrim(new.raw_user_meta_data ->> 'amigo_display_name'),100), ''), split_part(new.email, '@', 1)),
      nullif(lower(btrim(new.raw_user_meta_data ->> 'amigo_signup_email')), ''));
  elsif tg_op = 'INSERT' and (new_email is null or new_email like '%.invalid') then
    raise exception 'amigo_email_required' using errcode = '23514';
  end if;
  if new_email like '%.invalid' then new_email := null; end if;
  perform public.amigo_set_email_claim(new.id, old_email, new_email, true);
  return new;
end;
$$;

create function public.amigo_local_login_alias(p_email text) returns text
language sql stable security definer set search_path='' as $$
  select account.email
  from public.amigo_email_claims claim
  join auth.users account on account.id=claim.user_id
  where claim.email=lower(btrim(p_email)) and claim.contact_email
    and account.raw_app_meta_data->>'amigo_auth'='username'
    and account.email like '%@amigo-invisible.invalid'
$$;
revoke all on function public.amigo_local_login_alias(text) from public, anon, authenticated;
grant execute on function public.amigo_local_login_alias(text) to service_role;

alter function public.amigo_event_detail(uuid) rename to amigo_event_detail_previous;
revoke all on function public.amigo_event_detail_previous(uuid) from public, anon, authenticated;

create function public.amigo_event_detail(p_event uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select case when jsonb_typeof(detail->'participant_profiles')='array' then
    detail || jsonb_build_object('participant_profiles', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'name', coalesce(nullif(btrim(profile.display_name),''), member.full_name),
        'avatar', profile.avatar
      ) order by lower(coalesce(nullif(btrim(profile.display_name),''),member.full_name)), member.id), '[]'::jsonb)
      from amigo.members member
      left join auth.users account on lower(account.email)=member.email and account.email_confirmed_at is not null
      left join public.amigo_profiles profile on profile.user_id=account.id
      where member.event_id=p_event
    ))
    else detail end
  from public.amigo_event_detail_previous(p_event) as result(detail)
$$;
revoke all on function public.amigo_event_detail(uuid) from public, anon, authenticated;
grant execute on function public.amigo_event_detail(uuid) to authenticated;
notify pgrst,'reload schema';
