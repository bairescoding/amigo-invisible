# Revisión de PostgreSQL e inyección SQL

Revisión de solo lectura realizada el **8 de diciembre de 2026 (Argentina)** sobre el proyecto Supabase de producción de BairesCoding y el [commit `ad560f8`](https://github.com/BairesCoding/amigo-invisible/commit/ad560f8a5194d17fd5d95917bd092baffdcf8049).

## Métricas de producción

PostgreSQL estimaba 1 sorteo, 14 participantes y 34 registros de auditoría. Las métricas de `pg_stat_statements` se acumularon desde el 6 de diciembre de 2026 a las 16:14 UTC. Los tiempos corresponden a la ejecución en la base y excluyen la red y el navegador.

| Consulta | Llamadas | Promedio | Máximo |
| --- | ---: | ---: | ---: |
| Listado de sorteos (`amigo_list_page`) | 173 | 8,42 ms | 76,80 ms |
| Detalle del sorteo (`amigo_event_detail`) | 101 | 9,10 ms | 49,28 ms |
| Búsqueda por código (`amigo_resolve_code`) | 18 | 3,84 ms | 9,75 ms |

El listado devuelve hasta 20 sorteos y consulta una fila adicional para indicar si hay otra página. Producción tiene un índice único para el código del sorteo y un índice compuesto sobre `amigo.members(email, event_id)` para búsquedas por correo. Con el volumen observado y estos tiempos, se recomienda mantener los índices y las consultas actuales.

## Cuándo volver a evaluar

- Tras un crecimiento sostenido de sorteos y participantes, o si se empieza a recorrer con frecuencia un historial de varias páginas. El costo de `OFFSET` aumenta a medida que se recorren páginas más profundas.
- Si el listado o el detalle muestran un aumento sostenido del tiempo promedio frente a esta referencia. Como criterio inicial, investigar si el promedio se duplica en dos ventanas semanales consecutivas con tráfico comparable. Usar diferencias de llamadas y tiempo acumulado entre mediciones para comparar cada ventana y registrar cualquier reinicio de estadísticas.
- Si cambia el filtrado, el ordenamiento o la paginación de una consulta, o si aumentan los tiempos de espera en la aplicación. Comparar primero el tiempo de PostgreSQL con la latencia de la API para ubicar el origen.

Empezar por `amigo_list_page`, que combina la búsqueda por propietario y por participante. Comparar los planes de la primera página y de una página profunda con datos representativos. Si se confirma que el filtro por propietario concentra el costo, evaluar separar ambas búsquedas y probar un índice que empiece por `amigo.events(owner_id)`. Verificar que se conserven el orden, los permisos y el resultado para quienes son propietarios y participantes del mismo sorteo. Si el costo se concentra en páginas profundas, evaluar paginación por cursor. Comparar tiempos y buffers antes de decidir si conviene una migración.

## Revisión de inyección SQL

- Los flujos revisados del navegador y de las Edge Functions envían valores como argumentos de RPC o mediante filtros del SDK. La función de compactación ejecuta sentencias fijas.
- El SQL dinámico identificado en la restauración usa nombres de tablas fijos y un valor `bigint` calculado en PostgreSQL para reiniciar identificadores. La restauración exige permisos de administración.
- De las 50 RPC de la aplicación en producción, dos tenían permiso de ejecución para `anon`: la consulta de política de contraseñas y la finalización del restablecimiento. Las RPC con `SECURITY DEFINER` tenían `search_path` vacío. Los roles de la API carecían de `USAGE` sobre el esquema interno `amigo` y la tabla pública de perfiles tenía seguridad por fila habilitada.

La revisión de código y de metadatos de producción no identificó una vía de inyección SQL en los flujos revisados. Volver a revisar el manejo de parámetros y los permisos efectivos cuando se agreguen RPC públicas, SQL dinámico o funciones con privilegios elevados.

- [Optimización de consultas en Supabase](https://supabase.com/docs/guides/database/query-optimization)
- [Seguimiento de consultas con `pg_stat_statements`](https://supabase.com/docs/guides/database/postgres/configuration#statement-optimization)
