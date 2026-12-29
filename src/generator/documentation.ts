import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { UserOptions } from "../types.js";
import { DEFAULT_AUTH_TRANSPORT } from "../validation/options.js";

const code = (value: string) => "`" + value + "`";
const block = (language: string, ...lines: string[]) =>
  "```" + language + "\n" + lines.join("\n") + "\n```";
const shell = (...lines: string[]) => block("bash", ...lines);
const doc = (...sections: string[]) => sections.filter(Boolean).join("\n\n") + "\n";

function reservationExample({ language, database, modality, apiDocs }: UserOptions) {
  const postgres = database === "postgres";
  return doc(
    "## Ejemplo de módulo protegido",
    "El ejemplo permite crear, consultar y cancelar reservas propias. Crea los archivos del módulo en tu proyecto. Las rutas de archivos de los pasos siguientes son relativas al backend.",
    "### Declaraciones y migración",
    "En `src/rbac/catalog." +
      language +
      '`, añade a `modules` una lista con un recurso `reservations`. En `actions` incluye una entrada como `{ action: "cancel", description: "Cancelar reservas propias", principalOnly: false }` por acción (read, create y cancel). La sincronización registra los permisos. Comprueba la asignación efectiva antes de probar con una cuenta ordinaria.',
    "En `src/auth/business-events." +
      language +
      "`, añade a `modules` la lista " +
      code('["business.reservations.created", "business.reservations.cancelled"]') +
      ". Si retiras un evento, mueve su nombre a `retired` para conservar el historial.",
    "Exporta `reservations` desde `src/db/schema." +
      language +
      "`. Define `id` como clave primaria, `ownerId` como columna `owner_id` que referencia `users.id` y `state` como texto con DEFAULT 'active' y CHECK limitado a 'active' y 'cancelled'. Usa NOT NULL y UUID en minúsculas para ambos identificadores. " +
      (postgres
        ? "Usa uuid. Añade a la migración `GRANT SELECT, INSERT(id, owner_id), UPDATE(state) ON reservations TO app_exec;`. Revisa los CHECK de auditoría."
        : "Usa text para los UUID. Si Drizzle reconstruye audit_log_system, quita los PRAGMA que desactivan claves externas. Conserva WITHOUT ROWID, filas, índices, CHECK y claves externas. Repón los tres triggers de 0015_local_account.sql con sus separadores y comprueba foreign_key_check y el rechazo de UPDATE, DELETE y REPLACE."),
    "Ejecuta `npm run db:generate`, revisa y versiona la migración y aplica `npm run db:migrate` antes de arrancar. Este último comando también sincroniza permisos.",
    "### Rutas y reglas del recurso",
    "En `src/modules/reservations/routes." +
      language +
      '` crea dos routers de Express, exporta `api` y monta `api.use("/reservations", routes)`. En `src/app.' +
      language +
      '` importa el router y registra `app.use("/v1", api)` después de express.json y antes de los manejadores finales.',
    "Usa `routes.use(requireAuth())` y después `requirePermission(db, permiso)` en cada ruta. Importa requireAuth y executeSensitiveOperation de `../../auth/http-runtime.js`, requirePermission de `../../rbac/require-permission.js` y db de `../../db/client.js`. Fija el permiso en el servidor. Rechaza intentos de enviar propietario o estado.",
    "- GET / con `reservations.read` filtra por `req.auth.userId` y devuelve solo id y state.\n" +
      '- POST / con `reservations.create` usa executeSensitiveOperation con ese mismo permiso. Genera id con randomUUID de node:crypto, inserta en tx y espera `recordBusinessAudit("business.reservations.created", id)` antes de devolver el id. Responde 201 tras confirmar.\n' +
      "- POST /:id/cancel con `reservations.cancel` valida el UUID y cancela solo una reserva propia activa. Importa reservations como r desde `../../db/schema.js` y and, eq" +
      (postgres ? ", sql" : "") +
      " desde drizzle-orm.",
    "Dentro del callback de creación, omite state para aplicar el valor predeterminado del motor.",
    block(
      language,
      postgres
        ? "await tx.execute(sql`INSERT INTO reservations (id, owner_id) VALUES (${id}, ${actor.userId})`);"
        : "await tx.insert(r).values({ id, ownerId: actor.userId });",
    ),
    "En el handler de cancelación, después de validar `req.params.id` como cadena UUID en minúsculas y guardarla en id, aplica la transición de forma atómica.",
    block(
      language,
      'const result = await executeSensitiveOperation(req, "reservations.cancel",',
      "  async ({ actor, tx, recordBusinessAudit }) => {",
      '    const [changed] = await tx.update(r).set({ state: "cancelled" })',
      '      .where(and(eq(r.id, id), eq(r.ownerId, actor.userId), eq(r.state, "active")))',
      "      .returning({ id: r.id });",
      "    if (!changed) return 404;",
      '    await recordBusinessAudit("business.reservations.cancelled", id);',
      "    return 204;",
      "  },",
      ");",
      "res.sendStatus(result.status === 200 ? result.value : result.status);",
    ),
    "Selecciona esta utilidad cuando una escritura deba revalidar sesión y permiso tras esperar bloqueos. El ActorContext contiene userId y requestId del servidor. El registro usa ese actor, la correlación y la fecha del servidor. Pasa actor y tx explícitamente a tus reglas. Usa solo tx, propaga los errores para revertir y evita llamadas externas durante la transacción. " +
      (postgres
        ? "PostgreSQL bloquea cuenta y sesión."
        : "SQLite reserva la escritura con BEGIN IMMEDIATE y reintentos acotados.") +
      " El resultado distingue 401 por sesión inválida y 403 por permiso insuficiente. Con status 200, value contiene el resultado del callback. Una revocación posterior al cambio confirmado no lo deshace.",
    apiDocs
      ? "En `src/docs/openapi.json` documenta GET y POST en `/v1/reservations` y POST en `/v1/reservations/{id}/cancel` con id obligatorio en path. Si importas db al montar el router, configura DATABASE_URL para una base de prueba aislada. Ejecuta `npm test -- tests/docs.test." +
          language +
          "` y comprueba que quitar una operación hace fallar la cobertura."
      : "",
    modality === "fullstack"
      ? "### Vista y navegación\n\nEn el frontend crea la vista en `src/features/reservations/`. En `src/navigation." +
          (language === "ts" ? "tsx" : "jsx") +
          '` añade la Route de `/app/reservations` a protectedRoutes y un Link a workspaceLinks, conservando las entradas administrativas. Desde la vista importa apiRequest y readJson de `../../http.js`. Consulta con `apiRequest("/api/v1/reservations", "GET", [200])`. Si kind es ok, usa readJson con data y valida el resultado. Crea con POST y [201]. Cancela con POST en la URL del recurso seguida de /cancel y [204], sin leer JSON. Muestra errores y vuelve a consultar después de cada cambio.'
      : "",
    "Prueba dos cuentas. Sin sesión espera 401 y sin permiso 403. Con permiso, una reserva ajena debe quedar fuera de la lista. En este ejemplo cancelarla o repetir una cancelación devuelve 404 sin otro evento. Fuerza un fallo de auditoría en una base desechable y verifica que la reserva permanece activa.",
  ).trimEnd();
}

export async function writeProjectDocs(options: UserOptions): Promise<void> {
  const { outputDir, modality, language, auth, i18n, apiDocs } = options;
  const front = modality !== "backend";
  const back = modality !== "frontend";
  const full = modality === "fullstack";
  const docker = back && options.docker === true;
  const database = options.database ?? "none";
  const postgres = database === "postgres";
  const sqlite = database === "sqlite";
  const db = postgres || sqlite;
  const tls = full && auth && docker;
  const cookie = (options.authTransport ?? DEFAULT_AUTH_TRANSPORT) === "cookie";
  const backend = full ? "backend/" : "";
  const frontend = full ? "frontend/" : "";
  const jsx = language === "ts" ? "tsx" : "jsx";
  const frontApp = auth ? `src/features/auth/AuthApp.${jsx}` : `src/App.${jsx}`;
  const lang = language === "ts" ? "TypeScript" : "JavaScript";
  const dev = full && auth ? "npm run dev -- --strictPort" : "npm run dev";
  const api = full ? "/api" : "";
  const compose = tls
    ? "docker compose --env-file .env -f compose.yaml -f compose.tls.yaml"
    : "docker compose";
  const job =
    compose +
    " run --rm --no-deps " +
    (postgres ? "-e DATABASE_URL= -e MIGRATION_DATABASE_URL " : "");
  const entry = language === "ts" ? "dist/" : "src/";

  const readme = doc(
    "# " + path.basename(outputDir),
    [
      lang,
      front && "React, Vite y Tailwind CSS",
      back && "Express",
      postgres && "PostgreSQL y Drizzle",
      sqlite && "SQLite y Drizzle",
      options.rbac && "RBAC",
      options.google && "Google OIDC (experimental)",
      auth && "Auth por " + (cookie ? "cookies" : "Bearer"),
      options.totp && "MFA TOTP opcional",
      docker && "Docker Compose",
      i18n && "i18next",
      front && options.pwa && "PWA experimental (ver docs/development.md)",
      apiDocs && "OpenAPI y Swagger UI",
    ]
      .filter(Boolean)
      .join(" · ") + ".",
    "## Requisitos",
    "- Node.js 24.x o 26 en adelante y npm." +
      (docker ? "\n- Docker y el plugin Compose para el recorrido con contenedores." : "") +
      (tls ? "\n- Para HTTPS local: Docker Engine 28.0.0 y Compose 2.24.4 o posteriores." : "") +
      (postgres && !docker
        ? "\n- Una base PostgreSQL dedicada y acceso al operador que aprovisiona los roles."
        : ""),
    "## Inicio rápido",
    options.google
      ? "Configura un cliente web de Google y un proxy HTTPS antes de iniciar Auth. Consulta [Google](docs/authentication.md#google). El principal conserva el acceso local. Iniciar sesión nunca crea usuarios."
      : "",
    docker
      ? "Para fijar dependencias antes del primer setup o build, ejecuta `npm install --package-lock-only` " +
          (full ? "en `backend/` y en `frontend/`" : "en la raíz") +
          " y versiona cada `package-lock.json`. Docker usa `npm ci` cuando existe. Sin ese archivo ejecuta `npm install` dentro de la imagen, sin guardar la resolución en el host. Los builds posteriores pueden obtener versiones transitivas diferentes."
      : "",
    "Desde la raíz, ejecuta " +
      code("npm run setup") +
      ". En Linux es la vía recomendada. En macOS y Windows la automatización completa no está acreditada." +
      (docker
        ? " El recorrido con Compose se ofrece en una terminal Linux con daemon local. No instala dependencias npm en el host."
        : " Instala las dependencias de cada aplicación.") +
      (db ? " Aplica las migraciones ya presentes." : "") +
      (auth
        ? " Si falta el administrador, solicita sus credenciales en una terminal interactiva."
        : ""),
    "Continúa con el arranque solo cuando estén resueltos los requisitos de tu recorrido. Si setup informa una preparación parcial, completa las etapas pendientes o vuelve a ejecutarlo tras corregirlas. Puedes omitir setup y seguir la alternativa manual desde el principio. No repitas las operaciones que setup ya haya completado.",
    back
      ? "Para preparar los servicios a mano o completar los pasos pendientes, sigue la [guía de despliegue](docs/deployment.md#primera-inicialización-manual)."
      : "Alternativa manual: ejecuta " + code("npm install") + " en esta carpeta.",
    "## Desarrollo diario",
    docker
      ? "Los comandos de host requieren la preparación sin contenedores. Una inicialización con Compose prepara los servicios y sus recursos para Docker."
      : "",
    full
      ? "Sin contenedores, abre dos terminales desde la raíz del proyecto.\n\n" +
          shell("# Backend", "cd backend", "npm run dev") +
          "\n\n" +
          shell("# Frontend", "cd frontend", dev) +
          "\n\n" +
          (options.google
            ? "Entra por el proxy HTTPS de AUTH_PUBLIC_ORIGIN. Envía /api/ directamente a Express eliminando el prefijo y el resto a Vite. Consulta "
            : "Vite sirve la aplicación en http://localhost:5173 y reenvía ") +
          code("/api") +
          (options.google ? " solo por el proxy. " : " a Express en http://localhost:3000. ") +
          (auth ? "Usa exactamente el origen configurado para las cookies. " : "") +
          "El control de salud se consulta en " +
          code("/api/health") +
          "."
      : shell("npm run dev") +
          "\n\n" +
          (front
            ? "Frontend: http://localhost:5173."
            : "API: http://localhost:3000/health con el puerto predeterminado."),
    docker
      ? "Con Compose, consulta [arranque y mantenimiento](docs/deployment.md#operaciones-con-compose)." +
          (tls
            ? " El override HTTPS publica https://localhost:8443 por defecto."
            : auth
              ? " Prepara el proxy HTTPS externo antes de arrancar Auth."
              : " La publicación predeterminada es http://localhost:" +
                (full ? "8080." : "3000/health."))
      : "",
    "## Estructura",
    (full
      ? "- " +
        code("frontend/") +
        " y " +
        code("backend/") +
        ": aplicaciones y manifiestos independientes."
      : "- " + code("src/") + ": código de la aplicación.") +
      "\n- " +
      code("docs/") +
      ": guías de la configuración elegida." +
      "\n- " +
      code("scripts/setup.mjs") +
      ": asistente opcional.",
    "## Guías",
    "- [Desarrollo y extensión](docs/development.md)." +
      (auth ? "\n- [Autenticación](docs/authentication.md)." : "") +
      (back ? "\n- [Configuración, despliegue y mantenimiento](docs/deployment.md)." : ""),
  );

  const development = doc(
    "# Desarrollo y extensión",
    "## Preparar el entorno de desarrollo",
    back
      ? "Elige el recorrido descrito en [primera inicialización manual](deployment.md#primera-inicialización-manual). Instala las dependencias en cada aplicación que ejecutes en el host. Configura las variables de Express en el .env del backend y arranca desde los directorios indicados en el [README](../README.md#desarrollo-diario)."
      : "Desde la raíz instala con `npm install` y arranca Vite con `npm run dev`. Consulta la URL publicada por Vite.",
    tls && !options.google
      ? "En el host, Vite y Express pueden trabajar por HTTP en desarrollo local con el origen y proxy indicados en la guía. En la topología completa de Docker con Auth, Nginx es el punto de entrada HTTPS y Express y la base permanecen internos. Si aplazas HTTPS, queda pendiente la preparación con Docker. El procedimiento de host usa una base accesible desde el host; el servicio PostgreSQL de Compose no publica su puerto."
      : "",
    "## Estructura y primera funcionalidad",
    back
      ? "Agrupa cada funcionalidad en " +
          code(backend + "src/modules/") +
          ". Coloca el router en routes." +
          language +
          " y la lógica de negocio en service." +
          language +
          " dentro de cada módulo. Guarda sus pruebas en " +
          code(backend + "tests/") +
          " con sufijo " +
          code(".test." + language) +
          ". Separa validación, casos de uso o consultas cuando crezcan o se reutilicen. Mantén las decisiones de negocio en el módulo y la composición en app."
      : "",
    front
      ? "En " +
          code(frontend + "src/") +
          ", agrupa vistas y componentes por funcionalidad en features/." +
          (auth ? " Coloca las pruebas .test." + jsx + " junto a la vista. " : " ") +
          "Importa el componente desde " +
          code(frontend + (auth ? `src/navigation.${jsx}` : frontApp)) +
          (auth
            ? " y añade su Route de React Router a protectedRoutes y su enlace a workspaceLinks. Para combinar varias entradas, agrúpalas en un fragmento de React. Usa route-heading con tabIndex={-1} en el encabezado para recibir el foco"
            : "") +
          ". Ejecuta los scripts desde la carpeta del frontend. Por ejemplo, guarda este componente en " +
          code("Estado." + (language === "ts" ? "tsx" : "jsx")) +
          " e impórtalo donde vayas a renderizar " +
          code("<Estado />") +
          ":\n\n" +
          block(
            language === "ts" ? "tsx" : "jsx",
            "export default function Estado() {",
            "  return <p>Disponible</p>;",
            "}",
          )
      : "",
    full && auth
      ? "Agrupa las vistas y llamadas de cada funcionalidad en " +
          code("frontend/src/features/") +
          ". Importa " +
          code("apiRequest") +
          " y " +
          code("readJson") +
          " de " +
          code("frontend/src/http." + language) +
          ". Usa rutas del mismo origen bajo " +
          code("/api/") +
          ". La sesión y su renovación siguen en Auth. Verifica los permisos en el servidor aunque el enlace esté oculto."
      : "",
    back
      ? "Registra rutas en " +
          code(backend + "src/app." + language) +
          " antes de " +
          code("app.use(notFoundHandler)") +
          ". Por ejemplo, añade una ruta de lectura que devuelva JSON:" +
          "\n\n" +
          block(
            language,
            'app.get("/status", (_req, res) => {',
            "  res.json({ available: true });",
            "});",
          ) +
          (auth
            ? "\n\nPara recursos con sesión, sigue el [ejemplo de Auth](authentication.md#rutas-propias)."
            : "")
      : "",
    full
      ? "## Proxy de Vite\n\nEl cliente llama a rutas relativas como " +
          code("/api/health") +
          ". Vite elimina el prefijo " +
          code("/api") +
          " y reenvía a " +
          code("BACKEND_URL") +
          " (por defecto " +
          code("http://localhost:3000") +
          "). Define la variable en el entorno de Vite si cambia Express. " +
          "Este proxy es de desarrollo. En un despliegue configura el proxy inverso equivalente."
      : "",
    db
      ? "## Migraciones Drizzle\n\nDesde la carpeta del backend, modifica " +
          code("src/db/schema." + language) +
          " y revisa el SQL antes de aplicarlo. " +
          (auth
            ? "Las migraciones de Auth ya están incluidas. Genera nuevas solo al cambiar el esquema. "
            : "Define primero el esquema de negocio y genera su migración inicial. ") +
          (postgres
            ? "La generación de SQL funciona sin conexión a la base de datos. Para aplicar las migraciones, proporciona " +
              code("MIGRATION_DATABASE_URL") +
              " de " +
              code("table_owner") +
              " solo a la orden de migración. Añade al SQL las concesiones mínimas para " +
              code("app_exec") +
              ". "
            : "") +
          "\n\n" +
          shell("npm run db:generate", "npm run db:migrate") +
          "\n\nVersiona los archivos de " +
          code("drizzle/") +
          " y conserva el historial aplicado."
      : "",
    db
      ? "Las rutas de la API acceden a la base mediante el cliente de `src/db/client." +
          language +
          "`. Mantén las credenciales fuera del frontend y deja el cliente de migración fuera del proceso de Express."
      : "",
    postgres
      ? "### INSERT con privilegios por columna\n\nDrizzle puede incluir una columna omitida con " +
          code("DEFAULT") +
          ". PostgreSQL exige INSERT en cada columna nombrada. Si la tabla reserva columnas al servidor, usa la etiqueta " +
          code("sql") +
          " de " +
          code("drizzle-orm") +
          " con una lista fija de columnas permitidas y valores parametrizados dentro de la transacción. Por ejemplo, si solo puedes insertar id y name y leer id:\n\n" +
          block(
            language,
            "await tx.execute(sql`INSERT INTO public.items (id, name) VALUES (${id}, ${name}) RETURNING id`);",
          ) +
          "\n\nOmite RETURNING si no necesitas el resultado. Cada columna devuelta requiere SELECT. Conserva los privilegios mínimos de app_exec."
      : "",
    options.rbac ? reservationExample(options) : "",
    "## Comprobaciones",
    docker
      ? "Para ejecutar estos comandos en el host, instala primero las dependencias con `npm install` en cada aplicación. El setup de Compose las instala dentro de las imágenes."
      : "",
    front
      ? (full ? "Frontend: " : "") +
          code("npm run lint") +
          " y " +
          code("npm run build") +
          (auth ? ", además de " + code("npm test") : "") +
          "."
      : "",
    back
      ? (full ? "Backend: " : "") +
          code("npm test") +
          ", " +
          code("npm run lint") +
          " y " +
          code("npm run format:check") +
          (language === "ts"
            ? ", " + code("npm run typecheck") + " y " + code("npm run build")
            : "") +
          (db
            ? ". Para omitir la prueba de conexión usa " +
              code("npm run test:unit") +
              ". Para ejecutarla configura DATABASE_URL de prueba y usa " +
              code("npm run test:db")
            : "") +
          "."
      : "",
    front && options.pwa
      ? doc(
          "## Aplicación instalable (PWA)",
          "Desde la carpeta del frontend ejecuta `npm run build`. Sirve `dist/` en la raíz de un origen HTTPS propio, con rutas SPA y tipos MIME correctos para JavaScript y `.webmanifest`. Usa otro origen para desarrollo. Vite dev no registra el worker. Abre la aplicación con conexión y usa Instalar o Añadir a pantalla de inicio si el navegador lo ofrece. La disponibilidad y presentación varían según el dispositivo.",
          "Edita `public/manifest.webmanifest` para cambiar `name`, `short_name`, `theme_color`, `background_color` y otras propiedades. Sustituye `public/icon-192.png` y `public/icon-512.png` por PNG cuadrados de esos tamaños. Mantén `scope` y `start_url` en la raíz para este despliegue.",
          "Cuando el worker está activo, una navegación GET sin consulta a `/`, `/login`, `/app` o sus rutas bajo `/app/` usa la red. Si falla, aparece una pantalla genérica con Reintentar. No sustituye errores HTTP ni modifica una vista ya abierta. Se requiere conexión para trabajar y validar la sesión. La primera visita y la eliminación del almacenamiento por el navegador pueden dejar la pantalla sin disponibilidad.",
          "Solo se guardan en Cache Storage el HTML, CSS y JavaScript públicos de la pantalla sin conexión, incluido el tema. Mantén `offline.*` libres de datos privados. No se guardan respuestas de red, API, credenciales ni datos de sesión. No hay sincronización ni reenvío de escrituras.",
          "Vuelve a compilar y despliega todo `dist/` junto. Permite revalidar `/sw.js` e `index.html`. El navegador busca actualizaciones automáticamente. Al cambiar el worker o sus recursos se instala una versión nueva que espera a que se cierren todas las pestañas y ventanas de la aplicación. Al activarse elimina solo las versiones anteriores de su caché. No fuerza recargas.",
        )
      : "",
    i18n
      ? "## Internacionalización\n\nEdita el mismo conjunto de claves en " +
          code(frontend + "src/locales/en.json") +
          " y " +
          code(frontend + "src/locales/es.json") +
          ". Conserva los marcadores de interpolación y ejecuta " +
          code("npm run check:i18n") +
          " en la carpeta del frontend."
      : "",
    front
      ? "## Metadatos e indexación\n\nPersonaliza " +
          code(frontend + "index.html") +
          " y los textos de portada en " +
          code(frontend + (i18n ? "src/locales/" : "src/useAppContent." + jsx)) +
          " antes de publicar. " +
          (options.publicOrigin
            ? "Solo la portada en " +
              code(new URL(options.publicOrigin).origin + "/") +
              " figura en el sitemap. Revisa la URL canónica, Open Graph y los archivos robots.txt y sitemap.xml en " +
              code(frontend + "public/") +
              ". El servidor entrega el mismo HTML inicial en las rutas de la SPA. React aplica noindex fuera de la portada. Configura también X-Robots-Tag: noindex en el servidor para las rutas internas si un rastreador no ejecuta JavaScript."
            : "El HTML incluye noindex, nofollow. No se genera un sitemap.") +
          " Las directivas de indexación no controlan el acceso."
      : "",
    "## Diagnóstico y personalización",
    (full
      ? "Si falla una petición a /api, comprueba primero la salud de Express y después el destino del proxy Vite. Si el puerto está ocupado, detén el proceso que lo usa o ajusta los orígenes y los puertos de forma coherente."
      : "Si el servicio no inicia, comprueba el puerto, la versión de Node y el directorio desde el que ejecutas el comando.") +
      (db
        ? " Si falta una tabla, confirma el destino y el historial de migraciones antes de aplicar SQL."
        : "") +
      " Edita directamente el código y los manifiestos del proyecto. El desarrollo y el despliegue son independientes del generador.",
    sqlite
      ? "### Errores de carga de better-sqlite3\n\n" +
          "Si el backend informa que falta el archivo " +
          code(".node") +
          " o que el binario no es compatible, comprueba la versión de Node, el sistema y la arquitectura con " +
          code(`node -p "[process.version, process.platform, process.arch].join(' ')"`) +
          ". En Linux comprueba también si el entorno usa glibc o musl. Reinstala las dependencias en el entorno de destino si provienen de otro sistema o arquitectura.\n\n" +
          "La entrada " +
          code('"better-sqlite3": false') +
          " de " +
          code("allowScripts") +
          " impide la ejecución automática de scripts de instalación de ese paquete, incluido un " +
          code("node-gyp rebuild") +
          " implícito de npm. El paquete se instala normalmente y puede cargar el binario precompilado que incluye.\n\n" +
          "Si necesitas compilar better-sqlite3 13.2.0, usa la misma versión de Node y arquitectura con las que ejecutarás el backend. Node-gyp necesita los encabezados de esa versión de Node. Prepara las herramientas del sistema según la plataforma ([requisitos de node-gyp](https://github.com/nodejs/node-gyp#installation)).\n\n" +
          "- Linux. Python 3 compatible con node-gyp, make y un compilador C/C++ con soporte de C++20, como GCC y G++.\n" +
          "- macOS. Python 3 compatible y Xcode Command Line Tools, que proporcionan Clang, make y el SDK.\n" +
          "- Windows. Python 3 compatible y Visual Studio 2022 Build Tools con Desarrollo para el escritorio con C++ y el SDK de Windows. Usa las herramientas de destino correspondientes a la arquitectura de Node.\n\n" +
          "Con las dependencias instaladas, ejecuta desde la carpeta del backend" +
          (full ? " (" + code("backend/") + ")" : " (la raíz del proyecto)") +
          ":\n\n" +
          shell(
            "npm exec --yes --package=node-gyp@12.4.0 -- node-gyp rebuild --directory=node_modules/better-sqlite3 --force_build=1",
            `node -e "const assert = require('node:assert/strict'); const db = new (require('better-sqlite3'))(':memory:'); try { assert.equal(db.prepare('SELECT 1').pluck().get(), 1); const addon = Object.keys(require.cache).find(file => file.endsWith('better_sqlite3.node')); assert.ok(addon); console.log(addon); } finally { db.close(); } assert.equal(db.open, false);"`,
          ) +
          "\n\nLa comprobación debe mostrar el archivo compilado de " +
          code("node_modules/better-sqlite3/build/Release/") +
          ". La opción " +
          code("--force_build=1") +
          " fuerza la compilación aunque exista un precompilado. Cambiar la política y repetir " +
          code("npm install") +
          " no garantiza esa compilación. La orden manual puede ejecutarse con la política predeterminada.\n\n" +
          "Si necesitas autorizar el script de instalación del paquete para un diagnóstico, cambia solo su entrada a " +
          code('"better-sqlite3": true') +
          " en " +
          code(backend + "package.json") +
          ". Conserva las demás entradas y restaura " +
          code("false") +
          " al terminar. Una reinstalación limpia sustituye los archivos locales de " +
          code("node_modules") +
          "."
      : "",
    apiDocs
      ? "## OpenAPI\n\nMantén " +
          code(backend + "src/docs/openapi.json") +
          " sincronizado con métodos, rutas, cuerpos, códigos y transporte. Registra los routers de negocio al cargar src/app, antes de los manejadores finales. La prueba de cobertura sigue montajes use de Express, incluidos los anidados. Para /items/:id documenta /items/{id} con el mismo método. Usa prefijos de texto y parámetros simples. Los patrones no admitidos fallan. Las rutas creadas después de importar app o escondidas en middleware requieren una prueba explícita. Activa " +
          code("ENABLE_API_DOCS=true") +
          " en el entorno del backend para servir Swagger UI en " +
          code(api + "/docs/") +
          ". " +
          (auth
            ? (options.rbac
                ? "La página y sus recursos requieren una sesión con swagger.read. "
                : "La página y sus recursos requieren una sesión válida del administrador inicial. ") +
              "El acceso a estos recursos no genera eventos individuales de auditoría. " +
              (cookie
                ? "Inicia sesión en el mismo origen."
                : "Con Bearer, la navegación convencional del navegador no adjunta Authorization a la página ni a sus recursos. Utiliza un cliente HTTP que envíe esa cabecera en cada petición.")
            : "")
      : "",
  );

  const authentication = doc(
    "# Autenticación",
    options.totp
      ? doc(
          "## Segundo factor voluntario",
          "El alta requiere sesión, contraseña actual" +
            (options.google ? " o nueva acreditación Google para cuentas sin contraseña" : "") +
            " y confirmación del primer código. Configura el autenticador " +
            (options.modality === "fullstack" ? "escaneando el QR local o " : "") +
            "con la clave Base32 o la URI privada, SHA-1, seis cifras y 30 segundos. Sincroniza el reloj. Guarda los diez respaldos fuera del dispositivo, solo se muestran una vez. Cambiar el factor o los respaldos cierra las sesiones. Usa el siguiente código para volver a entrar.",
          options.modality === "fullstack"
            ? "En Account settings gestiona el autenticador. Para recuperar tras perderlo, inicia sesión y elige la opción de respaldo. Los enlaces administrados conservan el segundo factor. El principal inscrito debe aportar un código vigente al emitirlos."
            : "",
          "GET /auth/totp requiere sesión. POST /auth/totp recibe JSON con action. Para setup, replace, regenerate o disable envía confirmed=true y la prueba primaria. Salvo setup añade el code vigente. Ante 202 de inscripción usa confirm con el nuevo code. Ante login 202 usa verify con code. Para recuperar usa restore con el respaldo y después confirm con el nuevo TOTP. Cancelar con cancel. Cinco intentos y cinco minutos por desafío, diez intentos por cuenta en 15 minutos. El desafío nunca concede acceso. No registres cuerpos, cookies ni respuestas.",
          cookie
            ? "Usa el mismo origen y X-Requested-With como en login. El navegador recibe el desafío en una cookie HttpOnly Secure separada."
            : "Conserva challenge de la última respuesta 202 solo en memoria y envíalo en el JSON. Conserva Authorization de la sesión para confirmar el alta o sustitución desde una sesión. Solo verify emite el token de acceso tras un desafío de login.",
          "Si el principal pierde también sus respaldos, verifica su identidad por separado y ejecuta npm run auth:recover-admin -- --emergency-totp desde la terminal operativa. Confirma REINSCRIBIR y cambia la contraseña. El siguiente acceso exige action emergency y confirm, entrega nuevos respaldos y requiere volver a entrar. Sin excepción para terceros.",
          "### Custodia y rotación",
          "En Linux setup genera AUTH_TOTP_ENCRYPTION_KEY al crear .env para una base nueva. Son 32 bytes aleatorios en 64 caracteres hexadecimales minúsculos. Guárdala solo en backend y respáldala cifrada por separado. Al restaurar, recupera la clave de esa copia antes de arrancar. Una clave distinta bloquea el inicio con factores inscritos. No la sustituyas para recuperar un autenticador.",
          "Detén todos los procesos y respalda la BD y la clave. Desde el backend proporciona en el entorno privado la clave vigente y otra independiente en AUTH_TOTP_NEXT_KEY. Usa " +
            (options.database === "postgres"
              ? "MIGRATION_DATABASE_URL con table_owner"
              : "DATABASE_URL del archivo privado") +
            " y ejecuta npm run auth:rotate-totp-key. El comando recifra y cancela desafíos en una transacción auditada. Solo tras confirmar el éxito cambia AUTH_TOTP_ENCRYPTION_KEY, respalda la nueva, retira AUTH_TOTP_NEXT_KEY y reinicia. Ante un resultado incierto mantén el servicio detenido y verifica la pareja BD y clave antes de restaurar.",
        )
      : "",
    options.google
      ? "## Google\n\nCrea un cliente OAuth web y registra exactamente el origen HTTPS de AUTH_PUBLIC_ORIGIN seguido de /api/auth/google/callback. Usa el mismo origen para /activate. Configura GOOGLE_CLIENT_ID y GOOGLE_CLIENT_SECRET solo en el entorno del backend (con Compose, .env privado de raíz). No uses VITE_*. Limita AUTH_TRUSTED_PROXIES a las IP del proxy que sobrescribe X-Forwarded-Proto. Excluye consultas, cuerpos, cookies y respuestas de estas rutas de logs y telemetría. El retorno no debe cargar analítica. No uses el proxy HTTP de desarrollo para el canje.\n\nEl principal usa solo contraseña. Una invitación requiere la cuenta Google con el correo invitado. Para acreditar la dirección se solicita openid email y se exige correo verificado de Gmail o Workspace con dominio hd coincidente. El inicio de sesión usa issuer y sub. Nunca se vincula por correo. Prueba el recorrido real en un entorno aislado antes de desplegar." +
          (options.googleOnly
            ? " Los usuarios ordinarios se activan y recuperan exclusivamente con Google."
            : " El invitado elige su primer método. Para vincular o retirar Google confirma la contraseña. Para establecer la primera contraseña vuelve a acreditar la misma identidad Google. Cambiar los métodos cierra todas las sesiones. Cambiar la contraseña conserva Google. Recuperar una cuenta con contraseña retira Google.") +
          (options.publicRegistration
            ? "\n\nTras el bootstrap, Sign up en /login abre /signup. El registro explícito con Google crea la cuenta sin roles ni permisos y abre una sesión propia. La invitación y la recuperación requieren iniciar sesión después." +
              (options.rbac
                ? " Autoriza cada recurso explícitamente."
                : " Sin RBAC, las rutas que solo exigen autenticación son accesibles a todas las cuentas autenticadas. Comprueba propiedad y reglas de negocio en el servidor.")
            : " El alta requiere invitación.")
      : "",
    full
      ? "## Modos del frontend\n\nEl proyecto usa el modo " +
          code(options.authAppMode ?? "private") +
          ". El modo privado redirige la raíz al flujo de entrada. El público muestra una portada y enlaza a " +
          code("/login") +
          ". " +
          "La sesión se comprueba antes de presentar " +
          code("/app") +
          ". La consulta comienza al entrar y el indicador aparece si tarda unos 250 ms. Express autentica cada petición y el controlador autoriza el recurso. Inicio y la marca llevan a la portada pública o, en modo privado con sesión, al espacio de trabajo. Desde allí puedes cerrar sesión. En Account settings (/app/account) puedes consultar tus métodos y abrir " +
          code("/app/password") +
          " para cambiar tu contraseña si dispones de ella. Introduce la actual y confirma la nueva. Si se aplica el cambio, se cierran todas tus sesiones y debes volver a iniciar sesión. La recuperación de acceso sigue siendo una operación privilegiada."
      : "",
    "## Sesiones y transporte",
    "El servidor emite sesiones opacas y guarda un resumen del token. La inactividad caduca a los 30 minutos y la duración absoluta a las 12 horas por defecto. Una sesión revocada o caducada deja de autorizar peticiones.",
    "- " +
      code("POST " + api + "/auth/login") +
      " recibe `{email,password}`. Credenciales inválidas devuelven 401.\n" +
      "- " +
      code("GET " + api + "/auth/session") +
      " comprueba la vigencia sin registrar actividad. Devuelve `{userId}` o 401.\n" +
      "- " +
      code("POST " + api + "/auth/session/renew") +
      " sin cuerpo registra actividad explícita con la misma respuesta. No recupera sesiones caducadas o revocadas ni desplaza el límite absoluto.\n" +
      "- " +
      code("POST " + api + "/auth/logout") +
      " revoca la sesión actual y devuelve 204.\n" +
      "- " +
      code("POST " + api + "/auth/password") +
      " recibe `{currentPassword,newPassword}`. Si se aplica el cambio, revoca las sesiones y devuelve 204. Una sesión o contraseña actual inválida devuelve 401.",
    "Conserva en el proxy las cabeceras de ambas respuestas de sesión válidas. En milisegundos Unix, `X-Session-Now` indica la hora del servidor, `X-Session-Idle-Expires-At` el vencimiento efectivo y `X-Session-Absolute-Expires-At` el límite absoluto. La actividad se persiste con un umbral de 60 segundos.",
    ...(full
      ? [
          "Unos dos minutos antes del vencimiento por inactividad, la interfaz vuelve a comprobar la sesión sin renovarla. Si sigue vigente y el límite absoluto no llega primero, ofrece continuar o cerrar la sesión.",
        ]
      : []),
    cookie
      ? "El login devuelve 204 y fija una cookie HttpOnly, SameSite=Lax y Secure bajo HTTPS. Las mutaciones exigen origen válido y " +
          code("X-Requested-With: XMLHttpRequest") +
          ". El servidor comprueba Origin o Referer y rechaza incoherencias de Fetch Metadata cuando está presente. Conserva las cookies del mismo origen. Si el cliente usa " +
          code("mode: 'same-origin'") +
          " con una política global " +
          code("no-referrer") +
          ", incluye " +
          code("referrerPolicy: 'same-origin'") +
          " para que Fetch envíe el origen."
      : "El login devuelve " +
          code("{ token }") +
          ". Envía " +
          code("Authorization: Bearer <token>") +
          " en cada petición protegida. Guarda el token fuera de URLs, logs y repositorios.",
    "## Rutas propias",
    "Monta las rutas antes de " +
      code("app.use(notFoundHandler)") +
      " en " +
      code(backend + "src/app." + language) +
      ":",
    block(
      language,
      'import { requireAuth } from "./auth/http-runtime.js";',
      "",
      'app.get("/business/me", requireAuth(), (req, res) => {',
      "  if (!req.auth) {",
      "    res.sendStatus(401);",
      "    return;",
      "  }",
      "  res.json({ userId: req.auth.userId });",
      "});",
    ),
    code("requireAuth()") +
      " valida sin renovar actividad. Habilita " +
      code("intentionalActivity: true") +
      " solo en mutaciones que representen actividad real. GET, HEAD y OPTIONS validan sin renovar. " +
      "Cada controlador comprueba si el usuario puede leer o modificar el recurso solicitado. " +
      (options.rbac
        ? "Añade requirePermission(db, permiso) después de requireAuth() cuando la ruta exija un permiso declarado."
        : "Esta composición no incluye RBAC."),
    "Para escrituras sensibles, usa " +
      code(
        "executeSensitiveOperation(req, " + (options.rbac ? "permiso" : "null") + ", operación)",
      ) +
      " de " +
      code("src/auth/http-runtime." + language) +
      ". Comprueba el recurso con el actor y usa solo tx dentro del callback. Si el cambio exige auditoría, espera recordBusinessAudit(evento, id) en ese mismo callback. Declara el evento en src/auth/business-events, conserva nombres retirados en retired y revisa la migración antes de aplicarla." +
      (sqlite
        ? " Al reconstruir audit_log_system, conserva WITHOUT ROWID, índices, claves externas y los tres triggers contra UPDATE, DELETE y REPLACE."
        : ""),
    "## Administrador inicial y recuperación",
    "Aplica primero las migraciones. Sin contenedores, ejecuta " +
      code("npm run auth:bootstrap") +
      " o " +
      code("npm run auth:recover-admin") +
      " desde el backend en una terminal interactiva. " +
      "El bootstrap comprueba si ya existe el administrador antes de pedir credenciales. Muestra los límites configurados de la contraseña y permite corregir el correo, la contraseña o su confirmación en la misma ejecución. La contraseña se introduce de forma oculta. Los fallos de configuración o de base de datos detienen la operación. La recuperación revoca sus sesiones. " +
      (docker
        ? "Para Compose usa los [comandos de mantenimiento](deployment.md#operaciones-con-compose)."
        : postgres
          ? "Proporciona al comando la conexión de " +
            code("table_owner") +
            ", separada de Express."
          : ""),
    ...(options.rbac
      ? [
          "## Roles y permisos",
          ...(full
            ? [
                "Desde " +
                  code("/app") +
                  ", Administración abre la primera sección disponible en " +
                  code("/admin") +
                  ". Configura las rutas y el acceso en " +
                  code("frontend/src/features/admin/navigation." + language) +
                  ". El panel gestiona cuentas, activaciones y asignaciones individuales. Para copiar el UUID de una cuenta, abre Información técnica en el detalle. En Roles puedes crear, renombrar y eliminar roles según tu autoridad. El detalle enlaza al directorio filtrado y a Administración de otros roles. El servidor comprueba cada operación.",
                "La matriz compara los permisos de varios roles. Selecciona Editar en una columna y confirma cada cambio individual. El catálogo de Permisos es de solo lectura. En Administración de otros roles, usa Configurar para editar la cobertura de cada destino. Ampliarla no concede esos permisos al rol administrador.",
                "Comparte el enlace de activación solo por un canal seguro. Al cerrar el diálogo se pierde. Un alta repetida no genera otro enlace. Evita registrar las búsquedas por correo en el proxy.",
              ]
            : []),
          code("GET " + api + "/rbac/users?include=roles") +
            " requiere `users.read` y `roles.read`. Conserva búsqueda, filtros y cursor de cuentas. Cada cuenta incluye `roles` con todas sus asignaciones o una lista vacía. Sin la proyección se omite el campo y basta `users.read`, salvo si se filtra por `roleId`, que también exige `roles.read`.",
          "Añadir o retirar un permiso revoca todas las sesiones de los titulares del rol modificado. También las de sus administradores delegados, salvo si el rol no está protegido, el permiso es operativo y todos los ámbitos del delegado sobre ese destino ya cubrían ese permiso. Ser titular prevalece incluso con cobertura. La regla es independiente de quién hizo el cambio. Renombrar el rol o repetir una operación sin efecto conserva las sesiones.",
          "El principal administra roles en " +
            code(api + "/rbac/roles") +
            " y consulta el catálogo en " +
            code(api + "/rbac/permissions") +
            ". Declara permisos en src/rbac/catalog y ejecuta " +
            code("npm run db:migrate") +
            " antes del arranque. Protege rutas con requireAuth() y requirePermission(database, id). La recuperación local de una cuenta activa con contraseña usa " +
            code("npm run auth:recover-password") +
            " o " +
            code("npm run auth:change-email") +
            " en una terminal privilegiada del backend.",
        ]
      : []),
    full
      ? "## Recuperación administrada\n\nSolo el principal puede emitir el enlace desde su espacio" +
          (options.rbac
            ? " de administración con el permiso reservado users.recover."
            : " indicando el UUID del usuario.") +
          " Verifica al titular por un canal independiente y confirma con tu contraseña. Emitir bloquea la cuenta y revoca credenciales y sesiones de inmediato. Entrega el enlace mostrado una vez por un canal privado. Caduca en 15 minutos. Si se pierde o caduca, vuelve a verificar y reemite. La cuenta sigue pendiente y el enlace anterior queda invalidado. El titular completa el método autorizado y después inicia sesión. Nunca registres enlaces ni sus fragmentos. El principal conserva auth:recover-admin."
      : "",
    "## Alta y activación",
    "El administrador autenticado envía " +
      code("{email}") +
      " a " +
      code("POST " + api + "/auth/register") +
      ". Una cuenta nueva devuelve 201 con el enlace y la caducidad. El alta repetida devuelve 200 sin otro enlace. " +
      "Comparte el enlace solo por un canal privado. Los administradores gestionan enlaces pendientes mediante " +
      code(api + "/auth/activation/revoke") +
      " y " +
      code(api + "/auth/activation/regenerate") +
      " con " +
      code("{userId}") +
      ".",
    (full
      ? "La vista " + code("/activate") + " elimina el fragmento antes de validar el token."
      : "La API genera el enlace. Integra la vista en tu cliente: elimina el fragmento de la navegación, mantén el token en memoria y envíalo en el cuerpo JSON.") +
      " " +
      code("POST " + api + "/auth/activate/validate") +
      " recibe " +
      code("{token}") +
      (options.googleOnly
        ? " y valida el enlace antes de continuar con Google. La activación por contraseña queda deshabilitada."
        : " y devuelve 200 con los límites de contraseña para un enlace elegible. " +
          code("POST " + api + "/auth/activate") +
          " recibe " +
          code("{token,password}") +
          " y consume el enlace atómicamente al devolver 204, sin iniciar sesión. Un enlace inválido devuelve 400."),
    "## Política de contraseñas y límites",
    "El mínimo predeterminado es 10 puntos de código Unicode y el máximo 64. Configura " +
      code("AUTH_PASSWORD_MIN_LENGTH") +
      " y " +
      code("AUTH_PASSWORD_MAX_LENGTH") +
      " con enteros de 8 a 128 y mínimo menor o igual al máximo. Se rechazan coincidencias completas con el correo, su parte local o el nombre del proyecto. " +
      "La API limita las credenciales a 128 puntos de código y 512 bytes UTF-8, y rechaza sustitutos aislados. " +
      "Un rechazo de política al activar o cambiar una contraseña devuelve 400 con " +
      code("code: PASSWORD_POLICY") +
      ".",
    "Para autenticación de factor único, el requisito de longitud mínima de NIST SP 800-63B-4 es 15. Un máximo inferior a 64 se aparta de su recomendación. Auth v1 no incluye lista de bloqueo y puede aceptar contraseñas comunes que satisfagan las demás reglas.",
    "Los presupuestos persistentes de login, validación y confirmación de activación se configuran por separado. Respeta " +
      code("Retry-After") +
      " cuando la API responda 429 y cuando lo incluya en un 503. Consulta la [configuración de Auth](deployment.md#variables-de-auth).",
    "## Autoridad administrativa y auditoría",
    options.rbac
      ? "El alta, revocación y regeneración requieren users.register, activation.revoke y activation.regenerate respectivamente. Para deshabilitar o reactivar cuentas se requieren users.disable o users.reactivate. Solo el principal puede intervenir en cuentas administrativas. Las denegaciones comparten el presupuesto de la API RBAC."
      : "Las operaciones de alta, revocación y regeneración requieren el administrador inicial. Se rechazan con 403 cuando falta esa autoridad. El presupuesto por proceso y usuario comparte las tres operaciones y registra las denegaciones admitidas y el agotamiento. La cuota persistente de cambio de contraseña opera antes de Argon2id. Consulta [límites y variables](deployment.md#variables-de-auth).",
    apiDocs
      ? options.rbac
        ? "Swagger requiere swagger.read. Cada operación conserva su propia autorización."
        : "Swagger y sus recursos también exigen la sesión del administrador inicial, sin generar un evento por cada acceso. Consulta [OpenAPI](development.md#openapi)."
      : "",
    "Los eventos de seguridad se correlacionan mediante el identificador de petición. Cambios como la sustitución de una contraseña, la revocación de sesiones asociada y su evento de éxito se confirman en la misma transacción. La auditoría global es de solo anexado.",
    postgres
      ? "PostgreSQL separa la ejecución con app_exec de las migraciones con table_owner. Mantén los permisos e invariantes de auditoría que comprueba el backend al arrancar."
      : "",
    sqlite
      ? "La auditoría SQLite depende de sus triggers y del esquema incluido. Mantén esas protecciones al migrar y restringe el acceso al archivo."
      : "",
  );

  const deployment = back ? deploymentDoc() : "";
  await mkdir(path.join(outputDir, "docs"), { recursive: true });
  const write = (file: string, text: string) => writeFile(path.join(outputDir, file), text);
  await Promise.all([
    write("README.md", readme),
    write("docs/development.md", development),
    ...(auth ? [write("docs/authentication.md", authentication)] : []),
    ...(back ? [write("docs/deployment.md", deployment)] : []),
    ...(full
      ? [
          write(
            "frontend/README.md",
            doc(
              "# Frontend",
              lang +
                ", React, Vite y Tailwind CSS" +
                (i18n ? ", con i18next" : "") +
                ". Desde esta carpeta ejecuta `" +
                dev +
                "`, `npm run lint` y `npm run build`" +
                (auth ? "; las pruebas usan `npm test`" : "") +
                ". Consulta el [inicio rápido](../README.md) y la [guía de desarrollo](../docs/development.md).",
              "- " +
                code(`src/main.${jsx}`) +
                " monta React. " +
                code(frontApp) +
                " compone la interfaz. Coloca componentes y funcionalidades junto al código que los usa en `src/`." +
                (auth
                  ? "\n- `src/features/auth/` contiene rutas, formularios y sesión. " +
                    code(`src/features/auth/authClient.${language}`) +
                    " llama a la API Auth bajo /api. Consulta la [guía de autenticación](../docs/authentication.md)."
                  : "") +
                "\n- `vite.config." +
                language +
                "` reenvía las peticiones relativas bajo /api al backend durante el desarrollo." +
                (i18n
                  ? "\n- " +
                    code(`src/i18n.${language}`) +
                    " configura i18next con los catálogos de `src/locales/`."
                  : ""),
            ),
          ),
          write(
            "backend/README.md",
            doc(
              "# Backend",
              lang +
                " y Express" +
                (postgres ? " con PostgreSQL y Drizzle" : sqlite ? " con SQLite y Drizzle" : "") +
                (auth ? " y Auth" : "") +
                ". Desde esta carpeta ejecuta `npm run dev`, `npm test` y `npm run lint`" +
                (language === "ts" ? "; compila con `npm run build`" : "") +
                ". Consulta el [inicio rápido](../README.md) y la [configuración y operaciones](../docs/deployment.md)." +
                (postgres
                  ? " Consulta también el [aprovisionamiento PostgreSQL](ops/README.md)."
                  : ""),
              "- " +
                code(`src/index.${language}`) +
                " inicia el servidor. " +
                code(`src/config.${language}`) +
                " valida el entorno." +
                "\n- " +
                code(`src/app.${language}`) +
                " configura Express, monta rutas y middleware y delega el tratamiento de errores en " +
                code(`src/errors.${language}`) +
                "." +
                (auth
                  ? "\n- " +
                    code(`src/auth/http.${language}`) +
                    " define las rutas Auth. `src/auth/` contiene la lógica de sesión, transporte y administración. Consulta la [guía de autenticación](../docs/authentication.md)."
                  : "") +
                (db
                  ? "\n- " +
                    code(`src/db/client.${language}`) +
                    " abre la conexión de la aplicación. " +
                    code(`src/db/schema.${language}`) +
                    " define el esquema y " +
                    code(`src/db/migrate.${language}`) +
                    " aplica las migraciones versionadas en `drizzle/`."
                  : ""),
            ),
          ),
        ]
      : []),
  ]);

  function deploymentDoc(): string {
    return doc(
      "# Configuración, despliegue y mantenimiento",
      "## Primera inicialización manual",
      "### Desarrollo sin contenedores",
      "Instala dependencias con " +
        code("npm install") +
        (full ? " en " + code("backend/") + " y " + code("frontend/") : " en la raíz") +
        ". Crea " +
        code(backend + ".env") +
        " a partir de " +
        code(backend + ".env.example") +
        ". " +
        "Mantén permisos 0600 en Linux. En macOS y Windows restringe manualmente el acceso mediante los permisos y las ACL del sistema.",
      postgres
        ? "El operador aprovisiona la base y los roles con la [guía PostgreSQL](../" +
            backend +
            "ops/README.md). " +
            "En el .env local establece " +
            code("DATABASE_URL") +
            " de " +
            code("app_exec") +
            ". Proporciona " +
            code("MIGRATION_DATABASE_URL") +
            " de " +
            code("table_owner") +
            " solo desde una fuente protegida al aplicar migraciones." +
            (auth ? " Usa esa misma conexión para bootstrap y recuperación." : "") +
            (docker
              ? " Para desarrollo en el host, aprovisiona una instancia accesible desde el equipo local. Compose no publica PostgreSQL y la conexión interna al servicio postgres no funciona desde el host. Usar solo el contenedor de base con procesos en el host queda fuera del recorrido verificado."
              : "")
        : "",
      sqlite
        ? "Conserva " +
            code("DATABASE_URL=file:./data/app.db") +
            " o elige otro archivo persistente. " +
            "Usa el mismo destino para servidor y migraciones" +
            (auth ? ", así como para el bootstrap." : ".") +
            " db:migrate requiere un archivo persistente en un directorio privado. :memory: es privada por conexión. No se admiten memoria compartida ni URL remotas. En Linux y macOS, los directorios y archivos SQLite nuevos se crean con 0700 y 0600. En macOS, revisa las ACL heredadas con " +
            code("ls -lde") +
            ". En Windows, crea primero el directorio de datos y usa Propiedades → Seguridad para verificar que su ACL y la herencia de archivos permiten el acceso a la cuenta de ejecución y a las identidades autorizadas. Comprueba también la base y sus auxiliares existentes. Node no verifica la ACL efectiva. " +
            "Usa un directorio dedicado y protege WAL, SHM y journal con la misma política. Brixa conserva permisos y propietarios existentes. Si detecta un recurso incompatible, detén los procesos y corrige el recurso concreto o vuelve a configurar la ruta. Para un directorio POSIX dedicado y de tu propiedad, aplica " +
            code("chmod 700 <directorio>") +
            " y " +
            code("chmod 600 <archivo>") +
            " a cada base o auxiliar que exista. Evita aplicar estos modos a directorios compartidos. " +
            (docker
              ? "En Docker, comprueba el volumen montado en /app/data desde el usuario node. Los permisos de un volumen existente o un montaje vinculado dependen de su configuración. "
              : "") +
            "Los avisos sobre ACL, enlaces o permisos administrados externamente requieren revisión del operador."
        : "",
      auth
        ? "Genera 32 bytes aleatorios con un generador criptográfico y guarda su representación hexadecimal en " +
            code("LOGIN_ABUSE_HMAC_KEY") +
            " con un editor privado, sin imprimir ni registrar el valor. " +
            (options.totp
              ? "Configura también AUTH_TOTP_ENCRYPTION_KEY como se indica en Variables de Auth. "
              : "") +
            (options.google
              ? "Usa HTTPS también en desarrollo. Configura [Google](authentication.md#google) y ACTIVATION_PAGE_URL en el mismo origen."
              : "Para desarrollo local usa " +
                code("NODE_ENV=development") +
                ", deja vacía la lista AUTH_TRUSTED_PROXIES cuando no haya terminación TLS y ajusta AUTH_PUBLIC_ORIGIN a " +
                code(full ? "http://localhost:5173" : "http://localhost:3000") +
                ". Mantén los procesos en una red de desarrollo controlada. Express no fija una interfaz de loopback. " +
                (full
                  ? "Configura " +
                    code("ACTIVATION_PAGE_URL=http://localhost:5173/activate") +
                    " y ejecuta Vite con " +
                    code("--strictPort") +
                    " para conservar el origen."
                  : "Configura " +
                    code("ACTIVATION_PAGE_URL") +
                    " según el cliente que recibirá el enlace."))
        : "",
      db
        ? (auth
            ? "Aplica las migraciones incluidas."
            : "Define el esquema y genera la primera migración antes de aplicarla.") +
            " Desde el backend:\n\n" +
            shell(
              ...(!auth ? ["npm run db:generate"] : []),
              "npm run db:migrate",
              ...(auth ? ["npm run auth:bootstrap"] : []),
            )
        : "",
      "Arranca los procesos indicados en el [inicio rápido](../README.md#desarrollo-diario).",
      docker
        ? "### Preparación con Compose\n\n" +
            "Ejecuta Compose desde la raíz. Instala Docker Engine con el plugin Compose y comprueba que el daemon responde con `docker info`. " +
            (db || auth || apiDocs
              ? "Copia el .env.example raíz a un .env privado sin sobrescribir uno existente. Restringe su acceso al propietario (0600 en sistemas POSIX o ACL equivalente). Edita el archivo en privado y conserva los secretos fuera del repositorio. "
              : "Usa los valores suministrados en compose.yaml. ") +
            "El build instala las dependencias dentro de las imágenes. La preparación mediante Docker no las instala en el host. Instálalas localmente si el editor las necesita para el autocompletado o si vas a ejecutar comprobaciones estáticas, pruebas o generar migraciones. " +
            (auth ? "En Compose configura la clave HMAC en el .env raíz. " : "") +
            (options.totp
              ? "Incluye AUTH_TOTP_ENCRYPTION_KEY en ese mismo archivo privado. "
              : "") +
            (options.google
              ? "Completa GOOGLE_CLIENT_ID y GOOGLE_CLIENT_SECRET según la [guía de Google](authentication.md#google). "
              : "") +
            (postgres
              ? "Completa POSTGRES_USER y POSTGRES_DB si no usas postgres y app. Genera tres secretos independientes para la cuenta administrativa y los dos roles. El único .env raíz protege " +
                code("POSTGRES_PASSWORD") +
                ", " +
                code("DATABASE_URL") +
                " de app_exec y " +
                code("MIGRATION_DATABASE_URL") +
                " de table_owner. En ambas URLs usa el host " +
                code("postgres") +
                ". Codifica los caracteres reservados de las contraseñas como segmentos de URL. Aprovisiona según la [guía de roles](../" +
                backend +
                "ops/README.md). " +
                "Para consultar credenciales creadas por setup, abre el .env en un editor privado local. No pegues valores en comandos, tickets, historiales de terminal ni salidas de CI.\n\n" +
                "Compose entrega la contraseña administrativa a PostgreSQL y la URL app_exec al backend. Setup utiliza contenedores puntuales con variables explícitas para migrar y administrar Auth. Mantén la protección de archivos y no inyectes todo el .env al backend mediante " +
                code("env_file") +
                ". "
              : "") +
            (tls
              ? "Sigue primero [HTTPS local](#https-local-con-compose) y luego [operaciones con Compose](#operaciones-con-compose). No uses el override hasta completar sus requisitos."
              : auth
                ? "Antes de publicar el backend, prepara un terminador HTTPS externo y restringe el acceso directo al servicio."
                : "") +
            (!auth && db
              ? "\n\n#### Primera generación de migraciones\n\n" +
                "Antes de construir la imagen define tus tablas en " +
                code(backend + "src/db/schema." + language) +
                ". Desde la raíz, instala las dependencias del backend en el host y genera el SQL de " +
                code(backend + "drizzle/") +
                ":\n\n" +
                shell(
                  ...(full ? ["cd backend"] : []),
                  "npm install",
                  "npm run db:generate",
                  ...(full ? ["cd .."] : []),
                ) +
                "\n\nRevisa el SQL generado. Para reanudar la preparación asistida, ejecuta " +
                code("npm run setup") +
                " desde la raíz. Para la preparación manual sigue [operaciones con Compose](#operaciones-con-compose), que incluye la aplicación del SQL antes del arranque."
              : "")
        : "",
      tls
        ? "## HTTPS local con Compose\n\n" +
            "La topología completa con Auth y Docker requiere HTTPS. Aplazarlo deja esta preparación pendiente. Para HTTP local, sigue el recorrido separado con Vite y Express en el host. Usa Docker Engine 28.0.0 y Compose 2.24.4 o posteriores. " +
            "Coloca certificados y claves fuera del repositorio y de los contextos de build. Configura rutas absolutas " +
            code("TLS_CERT_PATH") +
            " y " +
            code("TLS_KEY_PATH") +
            ". El certificado debe cubrir el nombre del origen en su SAN. Monta la cadena con el certificado del sitio primero. " +
            "Usa una clave 0400 legible por la identidad efectiva de Nginx o, en Linux, una ACL limitada a una entrada nominal de solo lectura, sin permisos para grupo ni otros (setup la comprueba con getfacl). El certificado público también debe ser legible por ese UID. " +
            "\n\n### Resolver permisos de la clave TLS en Linux\n\n" +
            "#### 1. Localizar TLS_KEY_PATH\n\n" +
            "Desde otra terminal en la raíz del proyecto, abre el .env con un editor y localiza solo el valor de " +
            code("TLS_KEY_PATH") +
            ". Copia la ruta absoluta sin mostrar el contenido de la clave ni volcar el .env. Pega la ruta sin las comillas del .env cuando Bash te la pida.\n\n" +
            shell('read -r -p "Ruta absoluta de la clave TLS: " TLS_KEY_PATH') +
            "\n\n#### 2. Identificar la imagen frontend\n\n" +
            "Lista las imágenes locales e identifica la del frontend de tu proyecto. Su nombre suele ser el del proyecto seguido de " +
            code("-frontend") +
            ". Si la encuentras, introduce su etiqueta o ID y **continúa directamente al paso 3**.\n\n" +
            shell(
              'docker image ls --format "{{.Repository}}:{{.Tag}} {{.ID}}"',
              'read -r -p "Etiqueta o ID de la imagen frontend: " IMAGEN_FRONTEND',
            ) +
            "\n\n**Alternativa si ya existe un contenedor frontend y no has identificado su imagen.** Localiza el contenedor de tu proyecto, introduce su nombre o ID y continúa al paso 3.\n\n" +
            shell(
              "docker ps -a --filter label=com.docker.compose.service=frontend",
              'read -r -p "Nombre o ID del contenedor frontend: " CONTENEDOR_FRONTEND',
              `IMAGEN_FRONTEND=$(docker inspect --format '{{.Image}}' "$CONTENEDOR_FRONTEND")`,
            ) +
            "\n\n**Alternativa si todavía no existe la imagen.** Construye solo el frontend y continúa al paso 3 cuando termine el build. Estas órdenes funcionan sin interpolar " +
            code("DATABASE_URL") +
            " con Compose.\n\n" +
            shell(
              "docker build -t brixa-frontend-tls-local ./frontend",
              "IMAGEN_FRONTEND='brixa-frontend-tls-local'",
            ) +
            "\n\n#### 3. Obtener el UID efectivo y consultar los permisos\n\n" +
            shell(
              'UID_NGINX=$(docker run --rm --network none --entrypoint id "$IMAGEN_FRONTEND" -u)',
              'printf "UID del contenedor: %s\\n" "$UID_NGINX"',
              'getfacl -n -- "$TLS_KEY_PATH"',
            ) +
            "\n\nEl UID 101 es solo un ejemplo. El nombre asociado al mismo UID puede ser distinto en el host y en el contenedor.\n\n" +
            "#### 4. Aplicar la ACL si hace falta y comprobarla\n\n" +
            "Si la clave en modo 0400 ya es legible por Nginx, pasa al paso 5. En Docker Linux local sin remapeo, si la clave está en modo 0400, carece de ACL adicionales y necesita otro lector, verifica que el comando anterior devolvió un UID numérico distinto de 0 antes de ejecutar estas órdenes. Si hay entradas adicionales, revísalas antes de continuar. La ACL admitida concede lectura al propietario y a un único usuario nominal, con máscara de lectura y sin acceso para el grupo ni otros.\n\n" +
            shell(
              'setfacl -m "u:${UID_NGINX}:r--,g::---,m::r--,o::---" -- "$TLS_KEY_PATH"',
              'getfacl -n -- "$TLS_KEY_PATH"',
            ) +
            "\n\nComprueba también que el certificado público sea legible.\n\n" +
            "#### 5. Reanudar setup\n\n" +
            "Selecciona **Volver a comprobar** para repetir la validación con Nginx. Puedes aplazar el ajuste y retomar con " +
            code("npm run setup") +
            " usando los mismos certificados. Si necesitas editar las rutas del .env, aplaza primero.\n\n" +
            "### Casos especiales de permisos TLS\n\n" +
            "Con Docker rootless, userns-remap o Docker Desktop, no uses directamente el UID obtenido para modificar una ACL del host. Verifica la identidad efectiva y su mapeo al host. La asistencia no está acreditada en esas configuraciones. Gestiona tú los permisos y la confianza de la CA en el navegador.\n\n" +
            "### Preparar certificados manualmente\n\n" +
            "Para verificar una cadena con setup, indica " +
            code("TLS_CA_PATH") +
            " fuera del proyecto. Setup puede emitir con mkcert si ya dispone de una CA local. Para la alternativa manual, elige los archivos de destino en un directorio privado externo y el mismo nombre que usarás en el origen. Por ejemplo, desde ese directorio y con tu CA existente seleccionada:\n\n" +
            shell("mkcert -cert-file tls.crt -key-file tls.key localhost") +
            "\n\nAplica los permisos anteriores a la clave. Instala la confianza de la CA en tu navegador según las políticas del equipo. Setup no instala confianza. Si las tres rutas ya están configuradas, reanuda con setup: reutiliza los certificados y repite las comprobaciones. " +
            "\n\n### Configurar el origen HTTPS\n\nConfigura " +
            code("AUTH_PUBLIC_ORIGIN=https://localhost:8443") +
            " sin barra final y ajusta el origen si cambias " +
            code("TLS_PORT") +
            ". El override deriva la URL de activación, publica HTTPS en loopback y usa " +
            code("TLS_NGINX_IP") +
            " como proxy confiable.\n\n### Resolver conflictos de red\n\nSi la red se solapa, ajusta juntos " +
            code("TLS_SUBNET") +
            ", " +
            code("TLS_DYNAMIC_RANGE") +
            " y " +
            code("TLS_NGINX_IP") +
            " dejando la IP dentro de la subred y fuera del rango dinámico y de la puerta de enlace. " +
            "En proyectos nuevos, setup puede sugerir un rango si el predeterminado está ocupado. " +
            "La inspección de Docker local no detecta todas las rutas externas ni las VPN y no reserva el rango frente a otros procesos.\n\n" +
            "Docker Compose da prioridad a las variables exportadas frente a .env, incluso con " +
            code("--env-file") +
            ". Para que Compose manual lea el mismo trío TLS que setup, en Linux ejecuta el comando en una subshell: " +
            code(
              "(unset TLS_SUBNET TLS_DYNAMIC_RANGE TLS_NGINX_IP; docker compose --env-file .env -f compose.yaml -f compose.tls.yaml ps)",
            ) +
            ". Sustituye " +
            code("ps") +
            " por la operación que corresponda. Antes de seguir, usa una sesión sin variables del proyecto exportadas o retira las que sobrescriban el .env, incluidas las credenciales y el origen TLS. " +
            "Evita compartir la salida completa de " +
            code("docker compose config") +
            ": puede mostrar secretos.\n\n" +
            "Si una red existente diverge, inspecciona su configuración y la de Compose antes de intentar arrancar. Conserva contenedores, redes y volúmenes. Coordina por separado cualquier cambio de topología."
        : "",
      docker
        ? "## Operaciones con Compose\n\n" +
            "Ejecuta los pasos desde la raíz. Para una instalación nueva, usa los mismos archivos Compose y el mismo .env en todas las órdenes. Si la configuración o la red de un proyecto existente difieren, detente y revisa el cambio antes de ejecutar up.\n\n" +
            "### 1. Comprueba la configuración" +
            (postgres ? " e inicia PostgreSQL" : "") +
            "\n\n" +
            shell(
              compose + " config --quiet",
              ...(postgres ? [compose + " up -d --wait postgres"] : []),
            ) +
            (postgres
              ? "\n\n### 2. Aprovisiona los roles y asigna sus contraseñas\n\n" +
                "El ejemplo usa los valores predeterminados postgres y app. Sustitúyelos si cambiaste POSTGRES_USER o POSTGRES_DB. La primera orden usa redirección de un shell POSIX. En otro shell, envía el contenido del mismo archivo SQL por stdin a psql sin modificarlo.\n\n" +
                shell(
                  compose +
                    " exec -T postgres psql -X -U postgres -d app -v target=app -v ON_ERROR_STOP=1 -f - < " +
                    backend +
                    "ops/provision.sql",
                  compose + " exec postgres psql -X -U postgres -d app",
                ) +
                "\n\nEn la sesión interactiva de psql, usa los prompts ocultos para asignar los secretos nuevos que configuraste en las dos URLs del .env. Conserva las contraseñas de roles ya aprovisionados.\n\n" +
                block(
                  "sql",
                  "SET password_encryption = 'scram-sha-256';",
                  "\\password table_owner",
                  "\\password app_exec",
                  "\\q",
                ) +
                "\n\nPara los contenedores puntuales de migración y administración, Compose toma MIGRATION_DATABASE_URL del .env raíz si no está exportada. Los comandos la pasan por nombre y retiran DATABASE_URL del contenedor puntual. El backend en ejecución conserva únicamente DATABASE_URL de app_exec."
              : "") +
            "\n\n### " +
            (postgres ? "3" : "2") +
            ". Construye, prepara la aplicación y arranca\n\n" +
            (db
              ? "Si ya hay datos, comprueba que tienes una copia restaurable antes de aplicar migraciones. "
              : "") +
            (auth && !tls ? "Configura y verifica primero el terminador HTTPS externo. " : "") +
            "Ejecuta las órdenes en este orden. Si una falla, detente y revisa el error.\n\n" +
            shell(
              compose + " build",
              ...(db ? [job + "backend node " + entry + "db/migrate.js"] : []),
              ...(auth ? [job + "backend node " + entry + "auth/bootstrap-cli.js"] : []),
              compose + " up -d --wait",
              compose + " ps",
            ) +
            "\n\nComprueba " +
            code(
              tls
                ? "https://localhost:8443/api/health"
                : full
                  ? "http://localhost:8080/api/health"
                  : auth
                    ? "/health en el origen HTTPS configurado"
                    : "http://localhost:3000/health",
            ) +
            (tls
              ? " desde un cliente que confíe en la CA. Usa el puerto que configuraste si difiere de 8443."
              : ".") +
            (auth
              ? "\n\nPara recuperación, usa " +
                code(job + "backend node " + entry + "auth/recover-admin-cli.js") +
                " en una terminal."
              : "") +
            "\n\nDetén los servicios con " +
            code(compose + " stop") +
            " para conservar contenedores, redes y volúmenes" +
            ". " +
            (db
              ? "Haz copias de los datos antes de migraciones y comprueba que puedas restaurarlas."
              : "")
        : "",
      "## Variables de aplicación",
      "- " +
        code("PORT") +
        ": puerto de Express." +
        (docker ? " En Compose el backend usa 3000." : "") +
        "\n- " +
        code("CORS_ALLOWED_ORIGINS") +
        ": lista de orígenes permitidos separados por comas. Vacía o ausente, no se emiten cabeceras CORS." +
        (full ? " Usa el proxy de mismo origen en fullstack." : "") +
        (docker ? " El Compose generado no traspasa esta variable al backend." : "") +
        (db
          ? "\n- " +
            code("DATABASE_URL") +
            ": conexión en ejecución" +
            (sqlite ? " al archivo SQLite." : " del rol app_exec.")
          : "") +
        (postgres
          ? "\n- " + code("MIGRATION_DATABASE_URL") + ": conexión puntual de table_owner."
          : "") +
        (postgres && docker
          ? "\n- " +
            code("POSTGRES_USER") +
            ", " +
            code("POSTGRES_DB") +
            " y " +
            code("POSTGRES_PASSWORD") +
            ": identidad, base dedicada y contraseña administrativa del servicio."
          : "") +
        (apiDocs
          ? "\n- " +
            code("ENABLE_API_DOCS") +
            ": activa Swagger UI. Déjala deshabilitada cuando no la necesites."
          : "") +
        (full
          ? "\n- " +
            code("BACKEND_URL") +
            ": destino de Vite en desarrollo. Configúrala en el entorno del frontend."
          : ""),
      auth
        ? "## Variables de Auth\n\n" +
            (options.totp
              ? "- `AUTH_TOTP_ENCRYPTION_KEY` debe contener 32 bytes aleatorios en 64 caracteres hexadecimales minúsculos, independientes de LOGIN_ABUSE_HMAC_KEY. Para una base existente restaura la clave original desde tu copia cifrada. Consulta la [guía de Auth](authentication.md) antes de rotarla.\n"
              : "") +
            "- " +
            code("AUTH_PUBLIC_ORIGIN") +
            " y " +
            code("ACTIVATION_PAGE_URL") +
            ": origen canónico y URL del cliente, sin query ni fragmento. En modo cookie la activación comparte origen. " +
            (options.google
              ? "Google exige HTTPS y las variables GOOGLE_CLIENT_ID y GOOGLE_CLIENT_SECRET.\n"
              : "Solo se admite HTTP en desarrollo explícito con " +
                code("NODE_ENV=development") +
                ", origen y conexión locales.\n") +
            "- " +
            code("AUTH_TRUSTED_PROXIES") +
            ": solo IP literales de proxies controlados, separadas por comas. Vacía con conexión directa. " +
            "El proxy debe sanear las cabeceras reenviadas del cliente y emitir un único " +
            code("X-Forwarded-Proto: https") +
            " cuando termine TLS.\n" +
            "- " +
            code("SESSION_IDLE_TIMEOUT_MINUTES") +
            " y " +
            code("SESSION_MAX_LIFETIME_HOURS") +
            ": inactividad y duración absoluta.\n" +
            "- " +
            code("AUTH_PASSWORD_MIN_LENGTH") +
            " y " +
            code("AUTH_PASSWORD_MAX_LENGTH") +
            ": límites de contraseña nueva.\n" +
            "- " +
            code("ARGON2_MAX_CONCURRENT") +
            " y " +
            code("ARGON2_MAX_QUEUE") +
            ": concurrencia y cola de hashing. Una cola de cero desactiva la espera.\n" +
            "- " +
            code("LOGIN_ABUSE_HMAC_KEY") +
            ": clave hex de 32 bytes, compartida solo entre instancias que usan la misma base. Cambiarla reinicia efectivamente los presupuestos.\n" +
            "- " +
            code("LOGIN_IP_REQUEST_LIMIT") +
            ", " +
            code("LOGIN_IDENTIFIER_FAILURE_LIMIT") +
            " y " +
            code("LOGIN_ABUSE_WINDOW_MINUTES") +
            ": límites y ventana de login.\n" +
            "- " +
            code("AUTH_PASSWORD_CHANGE_USER_REQUEST_LIMIT") +
            " (5) y " +
            code("AUTH_PASSWORD_CHANGE_WINDOW_MINUTES") +
            " (15): presupuesto persistente por usuario autenticado antes de Argon2id. Configura la misma clave HMAC y los mismos límites en las réplicas que compartan base. El último intento admitido audita la detección junto al contador, y los 429 posteriores no añaden filas. El agotamiento indica uso de la cuota y por sí solo no prueba que se haya comprometido la cuenta.\n" +
            "- " +
            code("AUTH_ADMIN_DENIAL_LIMIT") +
            " (20, de 1 a 1000) y " +
            code("AUTH_ADMIN_DENIAL_WINDOW_MINUTES") +
            " (15, de 1 a 1440): presupuesto compartido de denegaciones de alta, reemisión y revocación por usuario autenticado. Los administradores autorizados no consumen cupos. Cada 403 admitido se audita y el último añade una detección de abuso en la misma transacción de auditoría. Los 429 posteriores conservan la correlación HTTP sin añadir filas. El límite vive en memoria por proceso, con hasta 1024 usuarios activos. Si se llena, se rechazan con 429 las nuevas denegaciones sin registrar una detección individual. Reinicios, réplicas y rotación de cuentas limitan su eficacia y no hay unicidad global del evento.\n" +
            "- " +
            code("ACTIVATION_TOKEN_EXPIRY_HOURS") +
            ": caducidad del enlace, 24 horas por defecto.\n" +
            "- " +
            code("ACTIVATION_IP_REQUEST_LIMIT") +
            " y " +
            code("ACTIVATION_ABUSE_WINDOW_MINUTES") +
            ": límite por IP y ventana de confirmación.\n" +
            "- " +
            code("ACTIVATION_VALIDATION_IP_REQUEST_LIMIT") +
            " y " +
            code("ACTIVATION_VALIDATION_ABUSE_WINDOW_MINUTES") +
            ": presupuesto independiente para la validación previa."
        : "",
      "## Recuperación y despliegue",
      "Si setup se interrumpe, lee la etapa pendiente y repite el comando con la misma configuración. No regeneres credenciales ni borres datos. " +
        "Si queda un bloqueo " +
        code(".brixa-setup") +
        ", confirma que el proceso haya terminado antes de retirarlo. Mantén protegido cualquier .env provisional. " +
        (docker
          ? "Inspecciona los servicios y trabajos pendientes con " +
            code(compose + " ps -a") +
            " y " +
            code("docker ps -a") +
            ". Nunca uses " +
            code("down -v") +
            " como paso de recuperación. "
          : "") +
        (postgres
          ? "Si PostgreSQL quedó a medio aprovisionar, revisa las credenciales y roles existentes con el operador antes de continuar. "
          : "") +
        "No publiques archivos .env, salidas de configuración interpolada ni credenciales.",
      (tls ? "El override TLS cubre HTTPS local. " : "") +
        "Configura NODE_ENV=production y suministra los secretos al servicio desde el entorno de despliegue. Restringe el acceso al puerto interno de Express: el proceso generado escucha sin fijar una interfaz de loopback. " +
        "Un despliegue público requiere DNS, un proxy de entrada apropiado, certificados confiables y renovables, aislamiento y operación de los servicios. " +
        (docker
          ? "Si ejecutas Express fuera de Compose, "
          : "Para ejecutar Express en producción, ") +
        (language === "ts" ? "compila con " + code("npm run build") + " y " : "") +
        "arranca con " +
        code("npm start") +
        " desde el backend, con el entorno de producción configurado. " +
        (full
          ? "Ejecuta npm run build en frontend/, sirve frontend/dist y enruta /api al backend sin ese prefijo. Cuando uses el router de la aplicación, dirige las rutas de la interfaz a index.html. "
          : "") +
        (auth
          ? "Mantén los controles de HTTPS y sesión, sanea las cabeceras reenviadas y valida en el origen público el enlace de activación y los flujos de Auth."
          : ""),
      sqlite
        ? "## Addon nativo de SQLite en despliegue\n\n" +
            "Verifica que better-sqlite3 cargue el addon en el entorno de ejecución mediante una apertura real y una consulta. Consulta el [diagnóstico del addon](development.md#errores-de-carga-de-better-sqlite3)." +
            (docker
              ? "\n\nLa imagen instala sus propias dependencias. Mantén la política " +
                code('"better-sqlite3": false') +
                " y evita copiar o montar " +
                code("node_modules") +
                " del host. El precompilado debe corresponder a la arquitectura y libc de la imagen. Si necesitas compilar para una imagen personalizada, hazlo en una etapa de construcción con el mismo destino de ejecución y verifica el addon dentro de la imagen final con el usuario previsto. Mantén Python, make y el compilador fuera de la imagen final."
              : "")
        : "",
      "## Protección HTTP general en producción",
      "Configura el control general en el proxy inverso, API gateway o WAF. Mantén Express inaccesible desde el exterior para impedir que se eludan las reglas del perímetro." +
        (auth
          ? " Los límites de Auth protegen operaciones concretas como login y activación. Conserva esos límites y sus claves aunque limites solicitudes en el perímetro."
          : ""),
      "Ejemplo para un Nginx que recibe directamente el tráfico del cliente. Declara la zona en el bloque `http` y aplica las dos directivas a la ubicación existente de la API. Los valores ilustran una API de bajo volumen y deben ajustarse con métricas y pruebas de carga.",
      block(
        "nginx",
        "# En http",
        "limit_req_zone $binary_remote_addr zone=api_por_ip:10m rate=5r/s;",
        "# En la location existente de la API",
        "limit_req zone=api_por_ip burst=10 nodelay;",
        "limit_req_status 429;",
      ),
      "En el primer proxy público, toma la IP de la conexión e ignora las cabeceras de identidad enviadas por el cliente. Si Nginx está detrás de un balanceador, restringe el acceso a las IP o redes controladas del balanceador, configura `set_real_ip_from` exclusivamente para esos saltos y usa `real_ip_header` para la cabecera que el balanceador sobrescribe o sanea. Comprueba que una cabecera falsificada no cambie la cuota. Mantén la confianza de Express separada y confía en el protocolo reenviado solo desde tu terminador TLS.",
      "En un gateway, puedes proteger rutas costosas por IP y asignar un presupuesto separado a clientes autenticados mediante una identidad verificada por el gateway. Varias personas detrás de NAT comparten la misma cuota por IP. Mide los 429 y ajusta las ráfagas con tráfico legítimo. Una zona de Nginx es local a su instancia. Para un límite agregado en varias réplicas usa un punto de control compartido o coordina las cuotas entre instancias. Estas medidas no bastan contra un DDoS que sature el enlace; contrata o configura protección aguas arriba acorde al riesgo.",
      "Referencias: [límites de Nginx](https://nginx.org/en/docs/http/ngx_http_limit_req_module.html) y [resolución de IP en Nginx](https://nginx.org/en/docs/http/ngx_http_realip_module.html).",
    );
  }
}
