begin;

alter table public.amigo_profiles
  drop constraint amigo_profiles_avatar_check,
  add constraint amigo_profiles_avatar_check
    check (char_length(avatar) <= 45000 and avatar ~ '^data:image/(webp|jpeg);base64,[A-Za-z0-9+/]+={0,2}$');

commit;
