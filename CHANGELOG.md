# Changelog de Brixa

## v0.4.0 — Consolidación modular, identidad y experiencia de desarrollo

### Aplicaciones generadas

- **Extensión modular.** La guía de desarrollo explica cómo incorporar lógica de negocio, rutas, servicios, esquemas, permisos y pruebas. El frontend comparte transporte HTTP y compone la navegación fuera de Auth.
- **Identidad y acceso.** Fullstack con Auth permite elegir contraseña, Google mediante OpenID Connect o ambos. La vinculación es explícita. El registro público con Google requiere portada pública y confirmación del usuario. El alta inicia sesión sin permisos iniciales. El principal conserva su contraseña local.
- **Cuenta y recuperación.** Inicio de sesión y registro separados. Desde Account settings se gestionan los métodos de acceso y el segundo factor TOTP opcional, con QR local, clave manual y códigos de respaldo. La recuperación administrada revoca sesiones y conserva la identidad y los permisos.
- **Interfaz.** Mejoras de adaptación a pantallas pequeñas, foco, contraste y navegación. Una portada pública con origen HTTPS configurado incorpora URL canónica, Open Graph y sitemap. Sin ese origen o en aplicaciones privadas se indica que no se indexe.
- **PWA opcional.** Frontend y Fullstack pueden incorporar manifest, iconos locales y service worker de producción. La caché se limita a la pantalla genérica sin conexión y sus recursos públicos. Las actualizaciones respetan las ventanas abiertas.

### Seguridad, herramientas y compatibilidad

- Las escrituras sensibles revalidan sesión y autoridad dentro de la transacción. La auditoría permite registrar recursos de negocio. Se corrigieron inserciones con permisos por columna en PostgreSQL y la verificación de rutas y parámetros OpenAPI.
- El CLI valida el nombre y destino, compone en una carpeta temporal y mejora las instrucciones de setup, TLS y lockfiles. Prettier pasa a ser dependencia de ejecución para entregar el backend Auth formateado. Se aislaron los proyectos Compose de prueba y se corrigieron las pruebas de migraciones RBAC.
- **Adopción desde v0.3.0.** Los cambios se aplican a proyectos nuevos. No se actualizan aplicaciones existentes. Revisa los nuevos requisitos de configuración y migración antes de trasladar cambios. Se mantienen los requisitos de Node.js y el [inventario acreditado](src/verified-variants.ts). Consulta las [notas y límites de v0.4.0](docs/release-v040.md).

## v0.3.0 — Administración RBAC de aplicación

### Aplicaciones generadas

- **RBAC opcional con Auth y persistencia.** El CLI permite añadir roles, permisos definidos en código, asignaciones y delegación por ámbito. La API administrativa incorpora 19 operaciones, consultas paginadas de cuentas y proyecciones conjuntas para el directorio y la matriz. Swagger con RBAC requiere `swagger.read`.
- **Panel en Fullstack.** Desde el espacio de trabajo puedes gestionar cuentas, activaciones y roles según tu autoridad, comparar permisos y configurar la administración de otros roles. El catálogo es consultivo. El panel admite JavaScript y TypeScript, temas e internacionalización opcional.
- **Auth.** El espacio de trabajo permite cambiar la contraseña y cerrar sesión. El aviso de inactividad comprueba la vigencia sin renovar y ofrece una renovación explícita dentro del límite absoluto.

### Seguridad y compatibilidad

- El servidor comprueba la autoridad por petición y la revalida dentro de la transacción. Los cambios de permisos revocan las sesiones de los titulares del rol. Un delegado que no sea titular conserva la sesión ante un cambio operativo en un rol ordinario sin protección si todos sus ámbitos sobre el destino ya cubrían ese permiso.
- **Fullstack con Docker.** La imagen de Nginx sin privilegios pasa de 1.30.6 a 1.30.9 para corregir vulnerabilidades de TLS 1.3, entre ellas CVE-2026-118899. La construcción del frontend requiere acceso a Quay.
- Se corrigieron el cierre de conexiones en pruebas HTTP, los tiempos de espera de dos pruebas SQLite y el tratamiento de rutas temporales con alias en Windows.
- El CLI admite `--version`. La acreditación local incluye [cinco variantes RBAC](.agents/rules/TASKS_POST_MVP.md#t-014b1--motor-rbac-api-administrativa-y-auditoría-mínima). Las composiciones RBAC con i18n siguen siendo experimentales. Multitenancy y su integración con RBAC quedan para un hito posterior.

## v0.2.0

### Aplicaciones generadas

- **Autenticación opcional** para backend y Fullstack con persistencia. Incluye creación del administrador inicial, alta por invitación, activación de cuentas, sesiones revocables y cambio de contraseña. El backend independiente permite cookies o Bearer. Fullstack usa cookies e incorpora vistas de inicio de sesión y activación, además de un área protegida. Puedes elegir una aplicación privada o una landing pública con aplicación protegida.
- **Frontend renovado** con React, Vite, Tailwind CSS v4 y temas Sistema, Claro y Oscuro. La internacionalización opcional ofrece inglés y español con preferencia persistente, también en las vistas de Auth.
- **Preparación asistida** con `npm run setup` desde la raíz del proyecto generado. Según la composición, el asistente prepara el entorno, instala dependencias, aplica las migraciones incluidas y guía el alta del administrador. Los proyectos incluyen README y guía de desarrollo, con guías de despliegue o autenticación cuando corresponde. El procedimiento manual sigue documentado.
- **Docker y HTTPS local.** En Linux con daemon local, el asistente puede aprovisionar un PostgreSQL dedicado nuevo, construir las imágenes, aplicar las migraciones y comprobar la salud de los servicios. Fullstack con Auth y Docker requiere HTTPS. El operador prepara el acceso de Nginx a la clave y la confianza de la CA. En macOS y Windows se conserva el procedimiento manual. Docker Desktop, rootless y `userns-remap` requieren validar los permisos y el mapeo de identidades por separado.

### Persistencia y seguridad

- **SQLite local** pasa de libSQL a `better-sqlite3`. Las plantillas usan Drizzle para persistencia y migraciones. La protección de auditoría usa disparadores y permisos del archivo según el modelo de SQLite.
- **PostgreSQL** separa las credenciales de aprovisionamiento, migración (`table_owner`) y ejecución (`app_exec`). El backend comprueba la identidad y los privilegios efectivos. El operador conserva la responsabilidad sobre el aprovisionamiento de instancias externas.
- **Seguridad base y Auth.** Validación de configuración con Zod y tratamiento uniforme de errores, contraseñas con Argon2id, sesiones opacas verificadas en el servidor, protección CSRF con cookies, controles de abuso y auditoría de operaciones sensibles. En despliegues públicos, configura HTTPS, origen, proxies confiables y secretos según la guía generada.

### Compatibilidad y verificación

- El generador admite Node.js 24.x y 26.0.0 en adelante. CI verifica Node.js 24 y 26 en Ubuntu, macOS y Windows. El alcance portable verifica proyectos generados y audita sus dependencias. Full Scope, bajo demanda en Linux, incluye Docker y PostgreSQL. Los arneses de seguridad, contratos Auth y navegador aportan evidencia adicional para combinaciones concretas.
- **Auth UI A** acredita Fullstack TypeScript con PostgreSQL, cookies, aplicación privada, Docker, HTTPS local con Nginx, API Docs e i18n. **Auth UI B** acredita Fullstack JavaScript con SQLite, cookies y landing pública con aplicación protegida, sin Docker, API Docs ni i18n, con un proxy HTTPS local en el arnés. El CLI marca las demás combinaciones sin evidencia como experimentales. Consulta el [inventario de variantes](src/verified-variants.ts).
- La composición mediante overlays y la derivación TypeScript a JavaScript para los archivos cubiertos permiten comprobar la sincronización de ambas variantes. El README incorpora demos actualizadas de generación y preparación, una galería y enlaces a la documentación técnica.
- Estos cambios se aplican a nuevas generaciones. Los proyectos existentes se mantienen de forma independiente y no reciben una actualización automática. RBAC y multitenancy siguen planificados.

## v0.1.0 — Referencia histórica

El [tag anotado v0.1.0](https://github.com/acjoell/brixa/tree/v0.1.0) conserva el MVP del generador interactivo para frontend, backend y Fullstack en JavaScript o TypeScript, con persistencia, Docker, documentación de API e internacionalización opcionales. Esta versión precede a Auth, RBAC y multitenancy. D-060 documenta su preservación como publicación preliminar en GitHub y el bloqueo de npm por similitud del nombre.
