create table amigo.feedback_draws (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references amigo.events(id) on delete cascade,
  drawn_at timestamptz not null,
  unique (event_id, drawn_at)
);

create table amigo.feedback_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade
);

create table amigo.feedback_seen (
  user_id uuid not null references auth.users(id) on delete cascade,
  draw_id uuid not null references amigo.feedback_draws(id) on delete cascade,
  primary key (user_id, draw_id)
);

create table amigo.feedback_responses (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  draw_id uuid references amigo.feedback_draws(id) on delete set null,
  source text not null check (source in ('profile','draw')),
  rating smallint not null check (rating between 1 and 4),
  comment text check (char_length(comment) <= 1000),
  created_at timestamptz not null default now()
);
create unique index feedback_one_response_per_draw
  on amigo.feedback_responses(user_id,draw_id) where draw_id is not null;
create index feedback_answers_by_date on amigo.feedback_responses(created_at desc,id desc);
create index feedback_draws_by_date on amigo.feedback_draws(drawn_at,id);
create index feedback_seen_by_draw on amigo.feedback_seen(draw_id);
create index feedback_members_by_email on amigo.members(email,event_id);

alter table amigo.feedback_draws enable row level security;
alter table amigo.feedback_preferences enable row level security;
alter table amigo.feedback_seen enable row level security;
alter table amigo.feedback_responses enable row level security;

create function amigo.record_feedback_draw() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  insert into amigo.feedback_draws(event_id,drawn_at) values (new.id,new.drawn_at)
  on conflict (event_id,drawn_at) do nothing;
  return new;
end $$;
revoke all on function amigo.record_feedback_draw() from public,anon,authenticated;

create trigger record_feedback_draw after update of drawn_at on amigo.events
for each row when (new.drawn_at is not null and new.drawn_at is distinct from old.drawn_at)
execute function amigo.record_feedback_draw();

-- Reclama como máximo una invitación por llamada y la registra antes de devolverla.
create function public.amigo_feedback_next() returns jsonb
language sql volatile security definer set search_path='' as $$
  with viewer as materialized (
    select auth.uid() as id, amigo.verified_email() as email
  ), candidate as (
    select d.id,e.title,v.id as user_id
    from viewer v cross join amigo.feedback_draws d
    join amigo.events e on e.id=d.event_id
    where v.id is not null and e.drawn_at is not null
      and not exists (select 1 from amigo.feedback_preferences p where p.user_id=v.id)
      and (e.owner_id=v.id or exists (
        select 1 from amigo.members m where m.event_id=e.id and m.email=v.email
      ))
      and not exists (select 1 from amigo.feedback_seen s where s.user_id=v.id and s.draw_id=d.id)
    order by d.drawn_at,d.id
    limit 1
  ), claimed as (
    insert into amigo.feedback_seen(user_id,draw_id)
    select user_id,id from candidate on conflict do nothing
    returning draw_id
  )
  select jsonb_build_object('id',c.id,'title',c.title)
  from candidate c join claimed s on s.draw_id=c.id
$$;

create function public.amigo_feedback_opt_out() returns void
language sql security definer set search_path='' as $$
  insert into amigo.feedback_preferences(user_id)
  select auth.uid() where auth.uid() is not null on conflict do nothing
$$;

create function public.amigo_feedback_submit(
  p_id uuid,p_draw uuid,p_rating smallint,p_comment text
) returns void
language plpgsql security definer set search_path='' as $$
declare
  viewer uuid := auth.uid();
begin
  if viewer is null then raise exception 'Iniciá sesión.'; end if;
  if p_draw is not null and not exists (
    select 1 from amigo.feedback_seen s where s.draw_id=p_draw and s.user_id=viewer
  ) then
    raise exception 'La invitación ya no está disponible.';
  end if;
  insert into amigo.feedback_responses(id,user_id,draw_id,source,rating,comment)
  values (p_id,viewer,p_draw,case when p_draw is null then 'profile' else 'draw' end,
          p_rating,nullif(btrim(p_comment),''))
  on conflict do nothing;
end $$;

-- Administración recibe hasta 20 respuestas y un indicador de página siguiente.
create function public.amigo_feedback_admin_page(p_offset integer default 0) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not public.amigo_is_admin() then raise exception 'Acceso reservado a administración.'; end if;
  return (
    with batch as materialized (
      select r.id,r.created_at,r.rating,r.comment,r.source,e.title
      from amigo.feedback_responses r
      left join amigo.feedback_draws d on d.id=r.draw_id
      left join amigo.events e on e.id=d.event_id
      order by r.created_at desc,r.id desc
      limit 21 offset greatest(coalesce(p_offset,0),0)
    )
    select jsonb_build_object('has_more',(select count(*) > 20 from batch),
      'rows',coalesce(jsonb_agg(to_jsonb(r)-'id' order by r.created_at desc,r.id desc),'[]'::jsonb))
    from (select * from batch order by created_at desc,id desc limit 20) r
  );
end $$;

revoke all on function public.amigo_feedback_next(),public.amigo_feedback_opt_out(),
  public.amigo_feedback_submit(uuid,uuid,smallint,text),public.amigo_feedback_admin_page(integer)
  from public,anon,authenticated;
grant execute on function public.amigo_feedback_next(),public.amigo_feedback_opt_out(),
  public.amigo_feedback_submit(uuid,uuid,smallint,text),public.amigo_feedback_admin_page(integer)
  to authenticated;
notify pgrst,'reload schema';
