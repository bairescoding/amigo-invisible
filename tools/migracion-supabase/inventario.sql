-- Ejecutar como operador PostgreSQL durante la misma ventana sin escrituras
-- que el respaldo de aplicación. Guardar el resultado como JSON privado.
-- En psql definir project_ref y usar salida -X -qAt, con ON_ERROR_STOP=1.
select jsonb_build_object(
  'format', 1,
  'project', :'project_ref',
  'accounts', coalesce(jsonb_agg(jsonb_build_object(
    'id', u.id,
    'email', lower(u.email),
    'verified', u.email_confirmed_at is not null,
    'username', coalesce(u.raw_app_meta_data->>'amigo_auth' = 'username', false),
    'restricted', coalesce(u.banned_until > now(), false)
      or u.deleted_at is not null or coalesce(u.is_anonymous, false),
    'identities', coalesce((
      select jsonb_agg(jsonb_build_object(
        'provider', i.provider,
        'subject', case when i.provider = 'google' then i.provider_id end
      ) order by i.provider, i.provider_id)
      from auth.identities i where i.user_id = u.id
    ), '[]'::jsonb)
  ) order by u.id), '[]'::jsonb)
)
from auth.users u;
