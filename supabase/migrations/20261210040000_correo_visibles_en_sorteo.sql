create or replace function public.amigo_event_detail(p_event uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select (case when jsonb_typeof(detail->'participant_profiles')='array' then
    detail || jsonb_build_object('participant_profiles', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'name', coalesce(nullif(btrim(profile.display_name),''), member.full_name),
        'avatar', profile.avatar,
        'email', case when member.email like '%.invalid' then profile.contact_email else member.email end
      ) order by lower(coalesce(nullif(btrim(profile.display_name),''),member.full_name)), member.id), '[]'::jsonb)
      from amigo.members member
      left join auth.users account on lower(account.email)=member.email and account.email_confirmed_at is not null
      left join public.amigo_profiles profile on profile.user_id=account.id
      where member.event_id=p_event
    ))
    else detail end)
  || case when jsonb_typeof(detail->'manual_members')='array' then
    jsonb_build_object('manual_members', (
      select coalesce(jsonb_agg(entry.value || jsonb_build_object(
        'display_name', coalesce(nullif(btrim(profile.display_name),''), entry.value->>'name'),
        'display_email', case when member.email like '%.invalid' then profile.contact_email else member.email end
      ) order by entry.ordinality), '[]'::jsonb)
      from jsonb_array_elements(detail->'manual_members') with ordinality as entry(value, ordinality)
      left join amigo.members member on member.id=(entry.value->>'id')::uuid and member.event_id=p_event
      left join auth.users account on lower(account.email)=member.email and account.email_confirmed_at is not null
      left join public.amigo_profiles profile on profile.user_id=account.id
    ))
    else '{}'::jsonb end
  from public.amigo_event_detail_previous(p_event) as result(detail)
$$;
