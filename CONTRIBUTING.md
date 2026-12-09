# Cómo contribuir a Amigo Invisible

## Reportar un error o proponer una mejora

Buscá primero si el tema ya existe en **Issues**. Para abrir uno nuevo, elegí **Reportar un error** o **Proponer una mejora**. Usá datos ficticios en capturas y ejemplos. Para pedidos que incluyan información de tu cuenta o de un sorteo real, usá **Soporte** dentro de la aplicación.

## Preparar una copia local

Necesitás Git, Node.js 24 y Python 3. Trabajá desde una rama basada en `main`. Para probar los flujos autenticados, creá `config.js` en la raíz con la URL y la clave publicable de tu proyecto Supabase de desarrollo.

```js
export const supabaseUrl = "https://TU-PROYECTO.supabase.co";
export const supabasePublishableKey = "sb_publishable_REEMPLAZAR";
```

La [guía de implementación](docs/implementacion.md) cubre el alta de una instancia independiente.

Desde la raíz del repositorio, prepará una copia servible. Repetí el ensamblado si modificás `index.html` o cualquier archivo de `views/`. Las vistas se incluyen mediante marcadores `<!-- include: views/nombre.html -->` en líneas independientes; no se admiten duplicados ni inclusiones anidadas. El ensamblador conserva el HTML de cada vista y no requiere solicitudes adicionales en el navegador.

```sh
mkdir -p _site
python3 tools/ensamblar-sitio.py _site/index.html
cp privacidad.html manifest.webmanifest _site/
if [ -f config.js ]; then cp config.js _site/; fi
cp -R assets scripts styles _site/
python3 -m http.server 8000 --directory _site
```

Abrí [http://localhost:8000/](http://localhost:8000/). Si probás Google, configurá también el origen local y la URL de retorno. Revisá [AGENTS.md](AGENTS.md) para cambios que lean datos de Supabase y usá migraciones nuevas para los cambios del esquema.

## Abrir un pull request

1. Abrí un PR hacia `main` y vinculá el issue relacionado si existe.
2. Explicá el cambio y completá la sección de revisión de datos de la plantilla.
3. Documentá qué verificaste y el resultado. Para cambios visuales, incluí capturas de escritorio y móvil cuando ayuden a revisar.
4. Ejecutá las verificaciones existentes que correspondan y usá datos ficticios. Revisá los enlaces compartidos, los permisos y la instalación bajo una subruta de Pages si el cambio afecta esos flujos.

```sh
node --test tests/*.test.cjs
python3 -m unittest discover -s tests -p 'test_*.py'
```

Para preparar una publicación, consultá [Desarrollo y publicación](docs/implementacion.md#desarrollo-y-publicación).
