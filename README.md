<p align="center">
  <img src="docs/assets/logo.png" alt="Logo de Brixa" width="120">
</p>

<h1 align="center">Brixa</h1>

<p align="center">
  Genera la base de tu aplicación web con React, Vite, Node.js y Express.
</p>

Brixa es un CLI interactivo para empezar un frontend, una API o una aplicación completa en JavaScript o TypeScript. Elige las capacidades que necesitas, revisa el resumen y recibe un proyecto que puedes editar, ejecutar y desplegar de forma independiente. El asistente opcional del proyecto prepara el entorno según la configuración elegida.

![Demostración del CLI de Brixa generando un proyecto con TypeScript y SQLite](docs/assets/demo.gif)

*Demostración de una versión anterior del CLI. Sirve como referencia del flujo de generación.*

## Inicio rápido

Desde este repositorio, con Git, npm y Node.js 24 o 26 en adelante:

```bash
git clone https://github.com/acjoell/brixa.git
cd brixa
npm ci
npm run build
node dist/cli.js
```

Para probar un recorrido sencillo, elige **Frontend** e indica `./mi-app` cuando el CLI pregunte por el directorio de destino. Después, desde el repositorio:

```bash
cd mi-app
npm run setup
npm run dev
```

Abre la URL que muestra Vite. Para una aplicación completa, sigue el README generado para iniciar frontend y backend o usar Compose. En desarrollo, Vite reenvía `/api` al backend.

Esta guía describe el código actual del repositorio. La versión histórica `0.1.0` no incluye Auth.

## Qué puedes generar

| Capacidad | Qué incluye |
|---|---|
| Frontend | React, Vite y Tailwind CSS v4, con temas Sistema, Claro y Oscuro. |
| Backend | Express, `/health`, configuración validada con Zod, errores uniformes y pruebas con Vitest. |
| Aplicación completa | Frontend y backend en carpetas independientes, con proxy `/api` en desarrollo. |
| Persistencia opcional | Drizzle ORM y Drizzle Kit, generación y aplicación de migraciones. SQLite local en archivo con `better-sqlite3` o PostgreSQL con credenciales separadas para aprovisionamiento, migraciones (`table_owner`) y ejecución (`app_exec`). |
| Auth opcional | Para backends y aplicaciones completas con persistencia. Incluye bootstrap del administrador, alta administrada, activación y gestión de sesiones. |
| Docker opcional | Dockerfiles y Compose para backend o aplicación completa. El frontend de Compose se sirve con Nginx y el backend queda en la red interna. |
| OpenAPI opcional | Swagger UI desactivada por defecto. Cuando se habilita con Auth, exige la sesión del administrador inicial. |
| Internacionalización opcional | Inglés y español en el frontend, selector accesible, persistencia de la preferencia y comprobación de coherencia con `check:i18n`. |

Cada proyecto incluye un README y una guía de desarrollo. Si hay backend se añade una guía de despliegue. Si se selecciona Auth, se añade su propia guía. Las instrucciones incluyen el recorrido manual y se adaptan a la composición.

### Autenticación

Una aplicación completa usa cookies y permite elegir entre **aplicación privada** y **landing pública con aplicación protegida**. Ambas incorporan inicio de sesión, activación y un área autenticada. El backend independiente permite elegir cookies o Bearer. La landing pública conserva el alta por invitación de un administrador.

Las sesiones son opacas y revocables. El servidor conserva un resumen del token y verifica expiración y autorización. El frontend no guarda credenciales en almacenamiento JavaScript. La configuración incluye Argon2id, controles de abuso específicos de Auth, auditoría de operaciones sensibles y protección CSRF para cookies. El despliegue público debe configurar HTTPS, origen y proxies confiables según la guía generada.

### Preparación asistida

`npm run setup` se ejecuta desde la raíz del proyecto generado. Según la composición, prepara el entorno, instala las dependencias que corresponden, ejecuta las migraciones disponibles y guía el alta del administrador inicial. En el recorrido Docker sobre Linux puede aprovisionar una instancia PostgreSQL dedicada nueva y completar la preparación con Compose. El aprovisionamiento de PostgreSQL externo queda a cargo del operador.

En Docker, las dependencias se instalan dentro de la imagen. Instálalas también en el host si las necesitas para el editor, las pruebas o para generar las primeras migraciones de un esquema nuevo. Si un paso queda pendiente, setup indica cómo retomarlo.

Una aplicación completa con Auth en Docker requiere HTTPS. Setup puede reutilizar certificados o emitirlos con mkcert y una CA local existente. El operador prepara el acceso de Nginx a la clave e instala la confianza de la CA. La asistencia Docker interactiva se ha comprobado en Linux con daemon local. En macOS y Windows se mantiene el procedimiento manual. Rootless, userns-remap y Docker Desktop requieren comprobar por separado permisos y mapeo de identidades. El HTTPS local sirve para desarrollo. La guía de despliegue explica los requisitos adicionales del entorno público.

## Verificación y compatibilidad

El CLI avisa cuando una combinación es experimental. Las verificaciones del generador y las acreditaciones de Auth cubren recorridos concretos. La matriz base comprueba instalación, auditoría, calidad y funcionamiento de los proyectos según sus capacidades. En la CI, el alcance portable se ejecuta en Ubuntu, macOS y Windows con Node 24 y 26. Full Scope se lanza bajo demanda en Linux e incluye Docker y PostgreSQL.

| Auth UI acreditada | Recorrido |
|---|---|
| A | Fullstack TS, PostgreSQL, Auth por cookies, aplicación privada, Docker, HTTPS local con Nginx, API Docs e i18n. |
| B | Fullstack JS, SQLite, Auth por cookies y landing pública, sin Docker. El arnés proporciona un proxy HTTPS local. |

Los recorridos de Auth backend tienen su propia selección. Consulta las [variantes declaradas por el CLI](src/verified-variants.ts) y el [alcance de acreditación](.agents/rules/DECISIONS.md#d-053--combinaciones-no-verificadas-marcadas-como-experimentales). El último CI integral aprobado del cierre fue el #57 sobre `c1e6e59`. La ejecución remota del commit de cierre queda pendiente para la integración.

## Desarrollo de Brixa

```bash
npm ci
npm run format:check
npm run lint
npm test
npm run typecheck
npm run verify:sync
npm run build
```

- `npm run check:sqlite-template -- ts` comprueba una muestra SQLite con Auth. `npm run verify:generated:functional` ejecuta los recorridos funcionales y `npm run verify:generated:audit` comprueba las dependencias de los proyectos generados.
- `npm run verify:security` ejecuta el arnés de mutaciones de seguridad. `npm run verify:all` combina la verificación de proyectos generados y ese arnés.
- `npm run verify:auth` comprueba los contratos de backend. `npm run verify:auth-ui -- A` y `npm run verify:auth-ui -- B` ejecutan los recorridos de navegador en Linux. Requieren Chromium disponible (o indicado en `BRIXA_CHROMIUM`), OpenSSL, Python 3 y `libnss3`. A requiere también Docker Compose.

La implementación y la aceptación de las vistas Auth están completadas. El siguiente objetivo es el motor RBAC, su API administrativa y auditoría mínima (T-014b1), seguido del panel de administración y del trabajo de multitenancy en PostgreSQL. Estas capacidades están planificadas. Consulta el [roadmap](.agents/rules/ROADMAP.md) para seguir su estado.

## Contribuir

Lee [CONTRIBUTING.md](CONTRIBUTING.md). Para comunicar una vulnerabilidad, sigue el canal privado descrito en [SECURITY.md](SECURITY.md).

## Licencia

El código de Brixa (el CLI y las plantillas) se distribuye bajo la licencia [AGPL-3.0](LICENSE.md).

**Código generado.** Los proyectos que genera Brixa son tuyos. Puedes usar, modificar, distribuir y licenciar libremente el código generado, incluso con fines comerciales y bajo la licencia que elijas. La AGPL-3.0 se aplica al código de Brixa, no al código que genera. Detalles en [GENERATED_CODE_LICENSE.md](GENERATED_CODE_LICENSE.md).

**Terceros.** Las plantillas de frontend derivan de `create-vite` (MIT). Ver [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
