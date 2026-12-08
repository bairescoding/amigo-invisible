# Publicación con el token de migraciones existente

No regeneres el token ni lo copies en logs. Un push a main empaqueta y prueba; no cambia Supabase ni Pages. La publicación se inicia manualmente para que no se dispare por un commit de documentación.

## Proyecto existente: modo manual_edges

1. Elegí el commit exacto de main y descargá su artefacto validado. Comprobá `SHA256SUMS`, `commit.txt` y que la URL del repositorio apunte al proyecto correcto. El modo requiere base ya instalada y administrador ya configurado. No auto-adoptes una base ajena.
2. Un operador autorizado despliega desde ese artefacto `registrar-usuario`, `compactar-base` y `restablecer-contrasena` por separado de GitHub Actions (sesión administrativa de Supabase). Conservá todos los imports y archivos compartidos; no pegues solo un archivo si hay dependencias. Antes de sobrescribir, conservá las versiones anteriores y su configuración para una eventual reversión. Confirmá en el proyecto que las tres estén activas, que `verify_jwt=false` solo en `registrar-usuario` y que `AMIGO_SITE_ORIGIN` sea el origen HTTPS del sitio. Registrá SHA, proyecto y versiones desplegadas; no incluyas secretos.
3. Ejecutá «Publicar en GitHub Pages» desde main con `supabase_mode=manual_edges` y el SHA exacto en `edge_verified_sha`. GitHub verifica Auth, el administrador y la respuesta real de cada función sin crear usuarios ni iniciar una compactación. Recién entonces aplica migraciones pendientes con el token actual; vuelve a verificar los permisos de la base y la API antes de habilitar Pages. La atestación del operador vincula el código desplegado con el SHA; las pruebas HTTP verifican comportamiento, no pueden identificar el hash del código alojado. Sin una atestación de ese mismo SHA o si falla una prueba, Pages no se publica.
4. Revisá la corrida y la versión publicada. Hacé el ensayo de alta local, Google y el sorteo completo primero en un entorno aislado con datos ficticios.

## Proyecto vacío: modo automated

Usá solo un destino vacío y separado para el ensayo. Este modo requiere la credencial aprobada para los permisos de instalación, configuración inicial y Edge Functions. El token limitado a Database y Migrations no alcanza para esa ruta. Este cambio no genera, guarda ni reemplaza tokens.
