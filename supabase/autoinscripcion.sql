-- Aplicar después de usuario-participantes.sql y antes de publicar v1.18.6.
begin;

-- El perfil no guarda celular. Las inscripciones por enlace pueden omitirlo.
alter table amigo.members drop constraint if exists members_phone_required;

-- La cuenta local se vincula por su identidad verificada. Solo su titular puede
-- usar esa dirección interna para agregarse como participante manual.
create or replace function public.amigo_save_manual_member(
  p_event uuid, p_member uuid, p_name text, p_email text, p_phone text
) returns void language plpgsql security definer set search_path='' as $$
declare
  e amigo.events;
  address text := lower(btrim(p_email));
  member_name text := btrim(regexp_replace(p_name,'[[:space:]]+',' ','g'));
  member_phone text := nullif(btrim(p_phone),'');
begin
  if auth.uid() is null then raise exception 'Iniciá sesión.'; end if;
  select * into e from amigo.events where id=p_event for update;
  if not found or e.owner_id <> auth.uid() then raise exception 'Solo quien organiza puede gestionar las altas manuales.'; end if;
  if e.drawn_at is not null or amigo.today() >= e.close_date then raise exception 'La inscripción está cerrada.'; end if;
  if address is null or length(address)>254 or address !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
    or (address like '%.invalid' and
      (address not like '%@amigo-invisible.invalid' or address is distinct from amigo.verified_email()))
    then raise exception 'Ingresá un correo electrónico válido.'; end if;
  if member_name is null or length(member_name)>120 or member_name = '' then
    raise exception 'Ingresá un usuario de hasta 120 caracteres.';
  end if;
  if member_phone is not null and (member_phone !~ '^[+0-9 ().-]{6,35}$'
    or length(regexp_replace(member_phone,'[^0-9]','','g')) not between 6 and 20) then
    raise exception 'Ingresá un celular válido o dejalo vacío.';
  end if;
  if exists(select 1 from amigo.members m where m.event_id=e.id and lower(m.email)=address
    and m.id is distinct from p_member) then raise exception 'Ese correo ya está inscripto.'; end if;

  if p_member is null then
    if e.capacity is not null and (select count(*) from amigo.members where event_id=e.id)>=e.capacity then
      raise exception 'El cupo ya se completó.';
    end if;
    insert into amigo.members(event_id,full_name,phone,email,added_manually)
      values(e.id,member_name,member_phone,address,true);
  else
    update amigo.members set full_name=member_name,phone=member_phone,email=address
      where event_id=e.id and id=p_member and added_manually;
    if not found then raise exception 'No encontramos ese participante agregado manualmente.'; end if;
    insert into amigo.audit(actor,action,target) values(auth.uid(),'members.manual_update',p_member);
  end if;
end $$;

commit;
