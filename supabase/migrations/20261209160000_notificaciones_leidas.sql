create table amigo.notification_reads (
  user_id uuid not null references auth.users(id) on delete cascade,
  event_id uuid not null references amigo.events(id) on delete cascade,
  kind text not null check (kind in ('joined','drawn','gift')),
  occurrence text not null check (char_length(occurrence) between 1 and 40),
  read_at timestamptz not null default now(),
  primary key (user_id,event_id,kind,occurrence)
);
create index notification_reads_by_event on amigo.notification_reads(event_id);
alter table amigo.notification_reads enable row level security;
revoke all on amigo.notification_reads from public,anon,authenticated;

-- Los avisos se presentan en JavaScript. Se filtran los hechos y las lecturas
-- en SQL para contar y paginar sin recorrer Mis sorteos desde el navegador.
create function amigo.notification_events(p_event uuid default null)
returns table(event_id uuid,title text,kind text,occurrence text,sort_day date)
language sql stable set search_path='' as $$
  with viewer as (
    select auth.uid() as id, amigo.verified_email() as email, amigo.today() as today
  )
  select e.id,e.title,n.kind,n.occurrence,n.sort_day
  from viewer v
  join amigo.members m on m.email=v.email
  join amigo.events e on e.id=m.event_id
  cross join lateral (values
    ('joined',m.id::text,e.close_date),
    ('drawn',to_char(e.drawn_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US'),
      (e.drawn_at at time zone 'America/Argentina/Buenos_Aires')::date),
    ('gift',to_char(e.gift_date,'YYYY-MM-DD'),e.gift_date)
  ) n(kind,occurrence,sort_day)
  where v.id is not null and (p_event is null or e.id=p_event)
    and n.occurrence is not null
    and (n.kind <> 'gift' or v.today >= e.gift_date)
$$;
revoke all on function amigo.notification_events(uuid) from public,anon,authenticated;

create function public.amigo_notification_page(p_offset integer default null)
returns jsonb language sql stable security definer set search_path='' as $$
  with pending as materialized (
    select n.* from amigo.notification_events() n
    where not exists (
      select 1 from amigo.notification_reads r
      where r.user_id=(select auth.uid()) and r.event_id=n.event_id
        and r.kind=n.kind and r.occurrence=n.occurrence
    )
  ), page as (
    select * from pending where p_offset is not null
    order by sort_day desc,event_id,kind
    limit 20 offset greatest(p_offset,0)
  )
  select jsonb_build_object('count',(select count(*) from pending),
    'rows',coalesce((select jsonb_agg(
      jsonb_build_object('event_id',event_id,'title',title,'kind',kind,'occurrence',occurrence)
      order by sort_day desc,event_id,kind) from page),'[]'::jsonb))
$$;

create function public.amigo_notification_read(p_event uuid,p_kind text,p_occurrence text)
returns void language sql security definer set search_path='' as $$
  insert into amigo.notification_reads(user_id,event_id,kind,occurrence)
  select auth.uid(),event_id,kind,occurrence
  from amigo.notification_events(p_event)
  where p_event is not null and kind=p_kind and occurrence=p_occurrence
  on conflict do nothing
$$;
revoke all on function public.amigo_notification_page(integer) from public,anon;
revoke all on function public.amigo_notification_read(uuid,text,text) from public,anon;
grant execute on function public.amigo_notification_page(integer) to authenticated;
grant execute on function public.amigo_notification_read(uuid,text,text) to authenticated;
