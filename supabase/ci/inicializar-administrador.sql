insert into amigo.global_admin_config (singleton, email)
values (true, $1::text)
on conflict (singleton) do nothing;
