<p align="center">
  <img src="docs/assets/logo.png" alt="Logo de Brixa, tres capas violetas" width="104">
</p>

<h1 align="center">Brixa</h1>

<h3 align="center">Build what matters.</h3>

<h4 align="center">Una base sólida para tu próximo proyecto web.</h4>

<p align="center">
  Genera aplicaciones adaptadas a tus necesidades, con una arquitectura modular,
  configuración segura y las herramientas necesarias para concentrarte en la lógica de tu negocio.
</p>

<p align="center">
  <a href="https://github.com/acjoell/brixa/actions/workflows/ci.yml"><img src="https://github.com/acjoell/brixa/actions/workflows/ci.yml/badge.svg?branch=main" alt="Estado del workflow CI en main"></a>
  <a href="https://github.com/acjoell/brixa/releases"><img src="https://img.shields.io/github/v/release/acjoell/brixa?include_prereleases&amp;sort=semver&amp;label=Versi%C3%B3n&amp;color=6945C6" alt="Última versión de Brixa en GitHub, incluidas las preliminares"></a>
  <a href="package.json"><img src="https://img.shields.io/badge/Node.js-24%20%2F%2026-6945C6" alt="Node.js 24 y 26 en la matriz de CI"></a>
  <a href="LICENSE.md"><img src="https://img.shields.io/badge/Licencia-AGPL--3.0-6945C6" alt="Licencia AGPL-3.0"></a>
</p>

<p align="center">
  <a href="#inicio-rápido">Inicio rápido</a> ·
  <a href="#características">Características</a> ·
  <a href="#seguridad-y-arquitectura">Arquitectura</a> ·
  <a href="#documentación-y-contribuciones">Documentación</a> ·
  <a href="#roadmap">Roadmap</a>
</p>

## ¿Por qué Brixa?

Dedica tu tiempo a construir tu producto en vez de resolver una y otra vez los mismos problemas de infraestructura.

| Modular                                                                       | Seguridad                                                                                                                                                      |
| ----------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Elige las capacidades que necesita tu proyecto.                               | Empieza con controles incorporados y una configuración validada.                                                                                               |
| **Experiencia de desarrollo**                                                 | **Tu código**                                                                                                                                                  |
| Genera y prepara el proyecto con asistentes y guías adaptadas a tus opciones. | Personaliza, ejecuta y despliega tu proyecto de forma independiente. Elige su licencia según las [condiciones del código generado](GENERATED_CODE_LICENSE.md). |

## Inicio rápido

Necesitas Git, npm y Node.js **24.x o 26.0.0 en adelante**, según `engines` en [package.json](package.json). La matriz de CI cubre Node.js **24 y 26**.

```bash
git clone https://github.com/acjoell/brixa.git
cd brixa
npm ci
npm run build
node dist/cli.js --version
node dist/cli.js
```

![CLI de Brixa generando my-app con JavaScript, SQLite y autenticación](docs/assets/demo.gif)

_La demo genera una aplicación Fullstack con JavaScript, SQLite, Auth y una landing pública con aplicación protegida._

Usa una carpeta nueva o vacía, sin enlace simbólico final. El nombre debe empezar por una letra o un número y solo puede contener letras, números, espacios, puntos, guiones y guiones bajos. Para facilitar el uso con npm y Compose, elige un nombre breve en minúsculas como `mi-app`.

Para empezar con un solo proceso, elige **Frontend** y usa `./my-app` como destino. Desde el repositorio, entra al proyecto generado y abre la URL que indique Vite:

```bash
cd my-app
npm run setup
npm run dev
```

Para **Fullstack**, sigue el README generado. Sin Docker, arranca el backend y el frontend desde sus respectivas carpetas. Vite reenvía `/api` al backend en desarrollo. Con Docker, usa el recorrido de Compose indicado para tu composición.

> Estos comandos usan la versión disponible en `main`. Comprueba la salida de `--version` antes de generar. Consulta [GitHub Releases](https://github.com/acjoell/brixa/releases) y el [CHANGELOG.md](https://github.com/acjoell/brixa/blob/main/CHANGELOG.md) para conocer las versiones y sus cambios. Brixa todavía no está disponible oficialmente en npm.

## Construye a tu manera

| Frontend                            | Backend                         | Fullstack                                                                     |
| ----------------------------------- | ------------------------------- | ----------------------------------------------------------------------------- |
| React y Vite para una interfaz web. | Node.js y Express para una API. | Frontend y backend en carpetas independientes, con integración en desarrollo. |

Elige JavaScript o TypeScript y añade las capacidades compatibles con la modalidad que necesitas.

## Características

| Base del proyecto                                                                                                                                                             | Capacidades opcionales                                                                                                                                              |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Arquitectura modular.** Plantillas base con módulos que se incorporan según la composición.                                                                                 | **Persistencia.** Drizzle ORM y Drizzle Kit para migraciones con SQLite local en archivo mediante `better-sqlite3` o PostgreSQL. Disponible en Backend y Fullstack. |
| **Configuración validada.** Zod valida el entorno del backend, que incluye `/health` y respuestas de error uniformes.                                                         | **Autenticación.** Disponible en Backend y Fullstack con persistencia. Incluye administrador inicial, alta por invitación, activación y gestión de sesiones.        |
| **Interfaz y calidad.** React, Tailwind CSS v4 y temas Sistema, Claro y Oscuro. Las plantillas incluyen herramientas de desarrollo y el backend incorpora pruebas con Vitest. | **Docker y HTTPS local.** Dockerfiles y Compose para Backend y Fullstack. En Fullstack, Nginx sirve el frontend y el backend queda en la red interna.               |
| **Internacionalización.** Inglés y español como opción en Frontend y Fullstack, con selector accesible, preferencia persistente y `check:i18n`.                               | **OpenAPI.** Opción para Backend y Fullstack. Swagger UI está desactivada por defecto. Con Auth exige al administrador inicial o, con RBAC, el permiso `swagger.read`.        |

Con Auth, Fullstack permite elegir **aplicación privada** o **landing pública con aplicación protegida**. Ambas incluyen inicio de sesión, activación y un espacio de trabajo. En **Account settings** cada usuario gestiona sus métodos de acceso sin necesitar permisos de administración. El cambio de contraseña cierra todas las sesiones de la cuenta. La activación por invitación y la recuperación requieren iniciar sesión después.

**[PWA opcional](docs/t032.md).** Frontend y Fullstack pueden generar una aplicación instalable en navegadores compatibles. La opción está desactivada por defecto. Requiere HTTPS y despliegue en la raíz. Sin conexión, las navegaciones cubiertas muestran una pantalla de reintento. El service worker solo guarda los tres recursos públicos de esa pantalla. Las combinaciones con PWA son experimentales.

**Indexación de la portada.** En Frontend y Fullstack con portada pública puedes indicar un origen HTTPS como `https://example.org`. El generador añade URL canónica, Open Graph, `robots.txt` y un sitemap con la raíz. Esta configuración sigue siendo experimental. Si dejas el origen vacío o eliges aplicación privada, el HTML incluye `noindex, nofollow`. Consulta `docs/development.md` del proyecto para configurar las rutas internas al desplegar la SPA.

**Segundo factor opcional.** Con Auth puedes seleccionar TOTP (por defecto desactivado). Cada usuario decide si lo inscribe. En Fullstack se gestiona en **Account settings** con QR generado localmente o clave manual. Backend independiente conserva cookies o Bearer. Guarda los respaldos fuera del dispositivo y protege la clave de cifrado del backend por separado. Lee [el procedimiento y los límites de T-028](docs/t028.md) antes de desplegar.

**Auth Fullstack.** Elige contraseña (predeterminada), Google o ambos para usuarios ordinarios. El principal conserva acceso local y puede emitir enlaces privados de recuperación de 15 minutos tras verificar al titular. La emisión corta el acceso de inmediato. Google exige cookies, HTTPS del mismo origen y cliente web en el backend. Solo con portada pública y Google se ofrece autorregistro Google, desactivado por defecto. Si se selecciona, el enlace **Sign up** lleva al alta separada con Google y, tras confirmar, al espacio de trabajo con sesión propia y sin permisos iniciales. Sin RBAC, cualquier cuenta autenticada puede alcanzar rutas que solo exijan sesión. Protege cada recurso. Consulta la guía generada `docs/authentication.md` y [los límites de verificación](docs/t026-t027.md). Las nuevas variantes son experimentales.

**RBAC opcional.** Tras activar Auth con PostgreSQL o SQLite puedes elegir control de acceso por roles. Backend admite cookies o Bearer y Fullstack utiliza cookies. El asistente deja RBAC desactivado por defecto. Si lo seleccionas, el backend incluye la API administrativa de 19 operaciones y la guía de autenticación explica cómo sincronizar permisos mediante `npm run db:migrate`. En Fullstack, el área autenticada ofrece Administración según los permisos efectivos. Desde allí se gestionan cuentas, roles, permisos individuales y ámbitos de administración. La matriz permite comparar roles y el catálogo es de solo lectura.

## De cero a un entorno funcional

Desde la raíz del proyecto generado, `npm run setup` prepara el entorno, instala las dependencias, ejecuta las migraciones disponibles y guía el alta del administrador inicial según la composición. El asistente es opcional. El README generado incluye el procedimiento manual y, si queda un paso pendiente, el asistente indica cómo retomarlo.

![Asistente de Brixa instalando dependencias, aplicando migraciones SQLite y creando el administrador inicial](docs/assets/setup.gif)

<details>
<summary>Ver preparación avanzada con Docker y HTTPS</summary>

![Asistente de Brixa aprovisionando PostgreSQL en Docker y verificando la salud de la aplicación por HTTPS](docs/assets/setup-docker.gif)

- **Dependencias.** Antes del primer setup o build puedes ejecutar `npm install --package-lock-only` en cada aplicación (en Fullstack, en `backend/` y `frontend/`). Versiona los lockfiles para que Docker use `npm ci`. Sin ellos, `npm install` resuelve las dependencias dentro de cada imagen y las transitivas pueden variar. Para el editor, pruebas o nuevas migraciones, instala también las dependencias en el host.
- **PostgreSQL.** El asistente puede aprovisionar una instancia local dedicada y nueva. El aprovisionamiento de una instancia externa queda a cargo del operador.
- **HTTPS local.** Es obligatorio para Fullstack con Auth y Docker. El asistente admite certificados existentes o puede emitirlos con `mkcert` y una CA local existente. El operador prepara el acceso de Nginx a la clave y configura la confianza de la CA.
- **Entornos.** La preparación interactiva con Docker se acreditó en Linux con daemon local. En macOS y Windows se mantiene el procedimiento manual. Rootless, `userns-remap` y Docker Desktop requieren comprobar por separado los permisos y el mapeo de identidades.
- **Despliegue público.** El HTTPS local sirve para desarrollo. La guía de despliegue generada cubre los requisitos de HTTPS, origen y proxies confiables para ese entorno.

</details>

_Las esperas prolongadas se han abreviado. Los tiempos mostrados por Brixa corresponden a la ejecución original._

## Mira lo que genera Brixa

Las capturas muestran el frontend de una composición Fullstack con Auth, landing pública e internacionalización. La activación aparece en inglés para mostrar el cambio de idioma.

|                                          Landing clara                                           |                                             Landing oscura                                              |
| :----------------------------------------------------------------------------------------------: | :-----------------------------------------------------------------------------------------------------: |
|     ![Landing pública en español con tema claro](docs/assets/screenshots/landing-light.webp)     |        ![Landing pública en español con tema oscuro](docs/assets/screenshots/landing-dark.webp)         |
|                                       **Inicio de sesión**                                       |                                        **Activación de cuenta**                                         |
| ![Formulario de inicio de sesión en español con tema oscuro](docs/assets/screenshots/login.webp) | ![Formulario de activación de cuenta en inglés con tema claro](docs/assets/screenshots/activation.webp) |

**Administración con RBAC.** El recorrido muestra el directorio de usuarios, la comparación de roles, la configuración de Soporte y el catálogo. Se grabó con datos de ejemplo en una combinación experimental con TypeScript, SQLite e i18n.

![Panel de administración de Brixa en español con usuarios, roles, matriz y catálogo de permisos](docs/assets/admin.gif)

## Stack tecnológico

- **Interfaz** · React · Vite · Tailwind CSS
- **Servidor y lenguajes** · Node.js · Express · TypeScript · JavaScript
- **Datos** · Drizzle ORM · PostgreSQL · SQLite
- **Entorno y pruebas** · Docker · Vitest

## Seguridad y arquitectura

- **Sesiones y credenciales.** Auth emite sesiones opacas y revocables. El servidor almacena un resumen del token y comprueba la vigencia y la autorización en cada petición autenticada. Antes de que la sesión venza por inactividad, puedes renovarla sin superar el límite absoluto. Las contraseñas se procesan con Argon2id.
- **Transporte.** Fullstack usa cookies y el frontend mantiene las credenciales fuera del almacenamiento de JavaScript. El backend independiente ofrece cookies o Bearer. Los recorridos con cookies incluyen protección CSRF.
- **Operaciones sensibles.** Auth limita abusos en el inicio de sesión y la activación. Las escrituras sensibles revalidan la sesión y la autoridad en la transacción. La guía de desarrollo muestra cómo extender la auditoría a recursos de negocio.
- **Autorización.** El servidor comprueba cada operación. Puedes delegar la administración de un rol sin conceder sus permisos al administrador delegado. El gobierno de los roles administrativos queda reservado al principal.
- **Persistencia.** PostgreSQL separa aprovisionamiento, migraciones (`table_owner`) y ejecución (`app_exec`). SQLite usa controles propios de una base en archivo, incluidos disparadores que protegen la auditoría frente a cambios y borrados. Su modelo de permisos es el del archivo.
- **Operación.** El backend valida su configuración al arrancar. En un despliegue público, el operador configura HTTPS, origen y proxies confiables y gestiona los secretos según la guía generada.

Consulta la [arquitectura del generador](.agents/rules/ARCHITECTURE.md) y los [criterios de diseño de seguridad](.agents/rules/SECURITY.md).

## Calidad y compatibilidad

Consulta la [acreditación local de v0.4.0](docs/acreditacion-v040.md) y el [ejercicio de estabilidad](docs/t033.md) para distinguir los recorridos comprobados de las variantes acreditadas.

|     Ubuntu      |      macOS      |            Windows             |
| :-------------: | :-------------: | :----------------------------: |
| Node.js 24 y 26 | Node.js 24 y 26 | Node.js 24 y 26 · grupos A y B |

La [CI general](.github/workflows/ci.yml) ejecuta pruebas del generador, formato, lint, comprobación de tipos, compilación y verificación de sincronización TS/JS. Cuando se activa la verificación de proyectos generados, el alcance **portable** comprueba su instalación, calidad y funcionamiento y audita sus dependencias. **Full Scope** se ejecuta bajo demanda en Linux e incluye Docker y PostgreSQL. Hay arneses específicos para seguridad y autenticación, con un [workflow separado para los contratos de Auth](.github/workflows/verify-auth.yml).

**Auth UI acreditada.** Ambas variantes son Fullstack y usan cookies.

- **A** · TypeScript, PostgreSQL, aplicación privada, Docker, HTTPS local con Nginx, API Docs e i18n.
- **B** · JavaScript, SQLite y landing pública con aplicación protegida. Docker, API Docs e i18n quedan desactivados. El arnés aporta un proxy HTTPS local.

**RBAC acreditado.** Las [cinco configuraciones exactas](.agents/rules/TASKS_POST_MVP.md#t-014b1--motor-rbac-api-administrativa-y-auditoría-mínima) incluyen Auth y API Docs, sin i18n ni multitenancy. Las dos Fullstack usan aplicación privada. El panel cuenta con aceptación funcional y visual y acreditación integral local. Consulta el [alcance y las excepciones de la CI](.agents/rules/TASKS_POST_MVP.md#t-014b2--panel-de-administración).

El CLI identifica como **experimentales** las combinaciones que carecen de acreditación. Auth de backend tiene sus propios recorridos. Consulta las [variantes verificadas](src/verified-variants.ts) y el [alcance de la acreditación](.agents/rules/DECISIONS.md#d-053--combinaciones-no-verificadas-marcadas-como-experimentales).

## Roadmap

- **Implementado** · Generador interactivo, Frontend, Backend y Fullstack, persistencia y migraciones, Docker y preparación asistida, Auth de backend, vistas de Auth, API y panel de administración de usuarios, roles, permisos y delegación.
- **Hito v0.3.0** · [Administración RBAC de aplicación](https://github.com/acjoell/brixa/releases/tag/v0.3.0).
- **[Candidato v0.4.0](docs/release-v040.md)** · Modularidad, identidad, recuperación, MFA, PWA y mejoras de interfaz y desarrollo. Acreditación local aceptada con limitaciones. CI del candidato y publicación pendientes. Multitenancy en PostgreSQL y su integración con RBAC quedan pospuestas hasta que exista una necesidad justificada y se apruebe retomarlas.

Consulta el [roadmap](.agents/rules/ROADMAP.md) y el [seguimiento posterior al MVP](.agents/rules/TASKS_POST_MVP.md).

## Documentación y contribuciones

- **Diseño y evolución** · [Arquitectura](.agents/rules/ARCHITECTURE.md), [decisiones técnicas](.agents/rules/DECISIONS.md) y [roadmap](.agents/rules/ROADMAP.md).
- **Contribuciones** · [Guía de contribución](CONTRIBUTING.md) y [canal privado para reportar vulnerabilidades](SECURITY.md).

Para empezar a programar, abre el README generado y `docs/development.md`. Allí encontrarás dónde añadir módulos, rutas, servicios, esquemas, funcionalidades de interfaz y pruebas según tu composición. Las composiciones con backend añaden una guía de despliegue y las que incorporan Auth incluyen su guía de autenticación.

<details>
<summary>Desarrollo y verificación de Brixa</summary>

```bash
npm ci
npm run format:check
npm run lint
npm test
npm run typecheck
npm run verify:sync
npm run build
```

- `npm run check:sqlite-template -- ts` comprueba una muestra SQLite con Auth.
- `npm run verify:generated:functional` verifica los recorridos funcionales y `npm run verify:generated:audit` audita las dependencias de los proyectos generados. El alcance completo requiere Docker disponible para PostgreSQL y las variantes Docker.
- Para las comprobaciones integrales usa Node 24 y `npm ci`. Con `VERIFY_SCOPE=portable` se incluyen las dos variantes RBAC de SQLite. Con `VERIFY_SCOPE=full` se añaden las tres de PostgreSQL. El alcance completo requiere Linux, Docker con Compose v2, los puertos 3000 y 8080 libres y `docker pull postgres:17.4-alpine` antes de ejecutar los arneses. Ambos alcances requieren acceso al registro npm y su auditoría.
- `npm run verify:security` ejecuta el arnés de mutaciones de seguridad. `npm run verify:all` combina la verificación de proyectos generados y ese arnés.
- `npm run verify:auth` comprueba los contratos de backend y requiere Docker para sus recorridos con PostgreSQL.
- `npm run verify:auth-ui -- A` y `npm run verify:auth-ui -- B` ejecutan los recorridos de navegador en Linux. Requieren Chromium disponible (o indicado en `BRIXA_CHROMIUM`), OpenSSL, Python 3 y `libnss3`. La variante A requiere Docker Engine 28.0.0 o posterior y Docker Compose 2.24.4 o posterior para TLS.

</details>

## Licencia

- **CLI y plantillas** · [AGPL-3.0](LICENSE.md).
- **Código generado** · Puede usarse, copiarse, modificarse, distribuirse y licenciarse para proyectos personales o comerciales bajo las condiciones de [GENERATED_CODE_LICENSE.md](GENERATED_CODE_LICENSE.md).
- **Terceros** · Las plantillas de frontend derivan de `create-vite` (MIT). Consulta [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

<hr>
<p align="center">
  <img src="docs/assets/logo-transparent.png" alt="Logo de Brixa, tres capas violetas" width="44"><br>
  <strong>Build what matters.</strong><br>
  Construye tu producto. Brixa te ayuda con la base.
</p>
