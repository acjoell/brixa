
# Architecture Guidelines

## 1. Objetivo

Definir criterios arquitectónicos para los proyectos generados por el CLI.

La arquitectura debe facilitar la comprensión, las pruebas, la evolución y el mantenimiento del código, sin introducir complejidad que no esté justificada por los requisitos.

Estas directrices son principios generales. La estructura concreta dependerá de las tecnologías y capacidades seleccionadas.

## 2. Principios fundamentales

### Separación de responsabilidades

Cada módulo y componente debe tener una responsabilidad clara.

La lógica de negocio no debe depender innecesariamente de detalles de infraestructura, como Express, una base de datos específica o un proveedor externo.

### Dirección de dependencias

Cuando se aplique una arquitectura por capas, las dependencias deben orientarse de forma que la lógica central no quede acoplada a los detalles externos.

Las dependencias entre módulos deben ser explícitas y justificadas.

### Simplicidad pragmática

No se deben crear capas, interfaces, servicios, fábricas, repositorios o adaptadores solo para cumplir un patrón.

Cada abstracción debe resolver una necesidad real, como aislar una dependencia, facilitar las pruebas, encapsular una regla de negocio o permitir sustituir una implementación.

### Cohesión y bajo acoplamiento

Los componentes relacionados deben permanecer juntos cuando eso facilite su comprensión.

Los módulos no deben depender de detalles internos de otros módulos si existe una interfaz de integración más apropiada.

## 3. Organización por módulos

La base común es un monolito modular evolutivo (bloque A, D-129). Organizar las aplicaciones por responsabilidades funcionales y separar explícitamente la infraestructura transversal de la lógica de negocio. Mantener límites coherentes aunque la profundidad de cada módulo varíe. La lógica de negocio debe utilizar los controles de autorización y auditoría aplicables sin duplicarlos ni eludirlos.

Aplicar puertos y adaptadores de forma selectiva cuando el aislamiento, las pruebas o la sustitución de una dependencia aporten beneficios demostrables. Reutilizar la composición existente y corregir limitaciones comprobadas. Evitar imponer una arquitectura hexagonal estricta, carpetas uniformes o interfaces sin uso concreto.

Mantener una sola arquitectura para JS y TS, sin selector en el CLI (D-098 y D-130). Los bloques B, C y D de T-030 estudiaron la estructura concreta, las fronteras, los contratos de extensión y la integración práctica. Siguen vigentes los mecanismos ya aprobados, incluido el catálogo de permisos de §7.

### Incorporación de una funcionalidad (T-030)

El recorrido reproducible está en `docs/development.md` de los proyectos con RBAC. Comenzar con `backend/src/modules/<nombre>/` y `frontend/src/features/<nombre>/` en fullstack. En backend independiente se omite el prefijo de aplicación. Separar reglas, consultas o validaciones cuando su tamaño o reutilización lo justifiquen.

En el ejercicio de reservas se modificaron seis puntos de composición bajo los respectivos directorios `src`, además de versionar la migración y sus metadatos.

- El backend monta el router en `app`, incorpora permisos en `rbac/catalog`, nombres de eventos en `auth/business-events` y tablas en `db/schema`. Con API Docs declara los métodos y rutas en `docs/openapi.json`.
- El frontend compone enlaces y rutas privadas en `navigation`. La vista consume `http` y usa el encabezado de foco de la aplicación. El proxy elimina `/api` antes de Express.

Frente al bloque D, la revalidación y el registro se resuelven con §7. La vista deja de importar el cliente de Auth y el registro de rutas deja de requerir cambios en AuthApp. Persisten la revisión manual del SQL por motor y la declaración explícita de los catálogos. El ciclo entre esquemas no bloqueó el ejercicio y sigue pospuesto.

Ejemplos de módulos potenciales:

- `users`
- `auth`
- `organizations`
- `services`
- `vehicles`

Estos nombres son ilustrativos. Solo deben existir los módulos que correspondan a las capacidades seleccionadas.

Cada módulo debe tener una responsabilidad definida y límites comprensibles.

No se deben crear módulos vacíos para anticipar funcionalidades futuras.

## 4. Capas y responsabilidades

Cuando la complejidad lo justifique, podrán distinguirse las siguientes responsabilidades.

### Presentación o interfaz

Gestiona la interacción con el exterior.

En un backend HTTP puede incluir rutas, controladores, validación de entrada y transformación de respuestas.

No debe concentrar reglas de negocio complejas.

### Aplicación

Coordina casos de uso y operaciones del sistema.

Puede encargarse de verificar precondiciones, coordinar componentes y definir el flujo de una operación.

No debe convertirse en una capa de delegación sin lógica ni valor.

### Dominio

Contiene las reglas y conceptos de negocio que requieren independencia de los detalles técnicos.

No es obligatorio crear una capa de dominio extensa cuando la aplicación es pequeña y sus reglas son sencillas.

### Infraestructura

Contiene integraciones con tecnologías externas, como bases de datos, servicios de terceros, sistemas de archivos y mecanismos de comunicación.

Los detalles específicos de infraestructura no deben filtrarse innecesariamente hacia las reglas de negocio.

## 5. Persistencia y repositorios

La persistencia debe implementarse de acuerdo con las necesidades reales de la aplicación.

Un repositorio es apropiado cuando permite aislar consultas, operaciones de persistencia o detalles de una base de datos.

No es obligatorio crear una interfaz y una implementación separadas para cada entidad.

Cuando se utilicen abstracciones de persistencia, deben tener un propósito claro y facilitar la sustitución de implementaciones o las pruebas cuando sea necesario.

Las consultas y modificaciones de datos deben respetar las reglas de autorización y el aislamiento entre usuarios u organizaciones.


## 6. Integración de tecnologías y capacidades

El generador debe permitir seleccionar frontend, backend o aplicación completa.

Las combinaciones disponibles deben estar definidas y verificadas explícitamente.

### Frontend

La base inicial será React con Vite.

El usuario podrá seleccionar JavaScript o TypeScript.

No se mantendrán dos arquitecturas independientes si las mismas plantillas y componentes pueden compartirse de manera clara y segura.

En Fullstack con Auth, `src/navigation.tsx` o `.jsx` compone la bienvenida pública cuando procede, los enlaces del espacio de trabajo (`workspaceLinks`) y las rutas privadas (`protectedRoutes`). Cada funcionalidad aporta sus elementos de React Router. `AuthApp` conserva el proveedor de sesión, la entrada, la protección de las rutas, títulos y foco. Administración aporta el panel y sus controles cuando se selecciona RBAC. El servidor sigue autorizando cada operación.

El transporte del overlay se comparte en `src/http.ts` o `.js`. `apiRequest` usa el mismo origen, cookies, cabecera de mutación, redirecciones rechazadas y cancelación. `readJson` comprueba el tipo de contenido y la lectura. Auth conserva la política de contraseña, el significado de 401 y los plazos y renovación de sesión. Los imports anteriores desde `authClient` siguen disponibles. El frontend sin Auth no recibe estos archivos.

### Backend

La base inicial será Node.js con Express.

El usuario podrá seleccionar JavaScript o TypeScript.

Las responsabilidades de rutas, validación, lógica de aplicación y persistencia deben organizarse de acuerdo con la complejidad real del proyecto.

Con OpenAPI, registrar explícitamente los routers en `src/app` antes del manejador 404. La prueba de Express 5 observa `use` durante la importación, recorre los routers montados y coteja métodos y parámetros simples (`:id` equivale a `{id}`). Rechaza prefijos no representables como texto simple y montajes detectados sin prefijo verificable. Depende de la estructura interna de Express. No infiere rutas ocultas tras middleware ni inicializadas más tarde, como las que requieren inicializar Auth. Estas requieren sus propios contratos. La prueba no valida cuerpos ni respuestas.

### Persistencia

La persistencia utiliza Drizzle ORM (D-035) con PostgreSQL o SQLite local mediante `better-sqlite3` (D-120).

La elección de un ORM no garantiza que todas las bases de datos sean intercambiables sin modificaciones.

Las particularidades de las bases de datos, sus migraciones, consultas y transacciones deben tenerse en cuenta.

Con permisos PostgreSQL de INSERT por columna, revisar la lista emitida por Drizzle. Una columna nombrada con DEFAULT también exige INSERT. Cuando esa lista incluya columnas reservadas, usar `tx.execute` con la etiqueta `sql` de Drizzle, identificadores fijos y valores parametrizados, siguiendo el precedente de `rbac-write`. Limitar RETURNING a las columnas con SELECT que se necesiten. El tipo de la transacción de D-134 expone execute solo en PostgreSQL. Se conservan las ACL y la transacción raíz.

### Capacidades opcionales

Auth y RBAC cuentan con variantes acreditadas según D-053. Multitenancy sigue pendiente.

Con Google opcional (D-136 y D-137), el generador compone en Fullstack HTTPS con cookies las declaraciones de `google-schema`, las migraciones de `external_identities` y `oidc_attempts`, el cliente OIDC del backend y las vistas de acceso y gestión. La pregunta aparece solo con Auth y se desactiva por defecto. Sin Google se omiten sus artefactos y dependencia. Las combinaciones nuevas son experimentales.

En el backend, `google-http` gestiona el transporte, `google` consume el intento y acredita el subject fuera de la transacción de identidad, y `external-identity` revalida la cuenta y, al cambiar métodos, la sesión concreta. El UUID local sigue siendo la referencia para ActorContext, RBAC y auditoría. Solo tras acreditar el método y revalidar al titular se emite la sesión local. El estado de cuenta es explícito. La exigencia actual de contraseña para cuentas activas es temporal para usuarios ordinarios. El principal conserva acceso exclusivamente local.

Docker y Docker Compose son opcionales.

Las capacidades futuras no deben introducir dependencias ni archivos innecesarios en los proyectos que no las seleccionen.

## 7. Contratos entre módulos

Las integraciones entre módulos deben ser explícitas.

Un módulo no debe acceder indiscriminadamente a los detalles internos de otro.

Los contratos compartidos deben limitarse a los tipos, funciones o interfaces que realmente necesiten varios módulos.

No se deben crear directorios de código compartido que terminen convirtiéndose en un depósito de utilidades sin cohesión.

### Escritura y auditoría de negocio (T-030 ①)

Tras `requireAuth()` y, con RBAC, `requirePermission(db, permiso)`, importar `executeSensitiveOperation` de `auth/http-runtime`. El permiso es una constante de servidor, o `null` en Auth solo. Ejemplo ilustrativo dentro de un handler con RBAC:

```ts
const result = await executeSensitiveOperation(req, "sales.approve", async ({ actor, tx, recordBusinessAudit }) => {
  const sale = await approveIfAllowed(tx, actor, saleId);
  if (sale.changed) await recordBusinessAudit("business.sales.approved", sale.id);
  return sale;
});
```

El handler traduce `status` 401/403 con los errores HTTP vigentes. Con 200 recibe `value` y elige la respuesta de negocio. El módulo aplica titularidad, ámbito, estado, disponibilidad e integridad dentro de `tx`. Debe esperar cada escritura y propagar fallos para revertir. Las excepciones salen como `SENSITIVE_OPERATION_FAILED`. No abrir otra transacción, retener el callback ni hacer E/S externa bajo bloqueo. El adaptador interno `businessAudit(tx, actor)` de `auth/system-audit` liga el registro a un ActorContext de confianza en una transacción existente.

Para extender el catálogo, importar listas estáticas en `auth/business-events` y agregarlas a `modules`. Usar dos segmentos de letras ASCII minúsculas o dígitos con guiones interiores simples tras `business.` y un máximo total de 128 caracteres. Mover las bajas a `retired`. El historial ordenado alimenta el esquema y solo los nombres activos habilitan el registro. La migración base 0011 (Auth) o 0016 (RBAC) añade la columna con el catálogo de negocio vacío.

Ejecutar `npm run db:generate`, revisar y versionar el SQL y snapshot antes de `npm run db:migrate`. En PostgreSQL revisar ambos CHECK y aplicar como `table_owner`. Si Drizzle reconstruye SQLite, eliminar los PRAGMA que desactivan claves externas, conservar `WITHOUT ROWID`, copiar todas las columnas, índices y FK y reponer los tres triggers con sus separadores desde 0010 (Auth) o 0015 (RBAC). El migrador detecta la reconstrucción estándar de Drizzle sin esas marcas. Es una comprobación textual. Revisar el SQL y probar sobre una copia desechable con historial sigue siendo necesario.

### RBAC de aplicación (T-014b1, implementada y aceptada)

El CLI ofrece RBAC desactivado por defecto con Auth y persistencia (D-127). Sin selección, el generador omite los overlays, tablas, rutas y permisos RBAC. Con RBAC, `npm run db:migrate` sincroniza el catálogo incluso sin cambios de esquema. El arranque solo comprueba compatibilidad. Auth acredita la identidad y propaga `ActorContext`. El evaluador resuelve por petición la unión de permisos activos de los roles asignados. Las mutaciones revalidan la autoridad tras bloquear y confirman revocaciones y auditoría en la misma transacción (D-124 a D-126).

En cambios de permisos, el servicio selecciona afectados bajo el bloqueo institucional previo a la escritura (D-125). Incluye a todos los titulares y a los usuarios con al menos un origen afectado. Solo para permisos operativos en destinos sin protección descarta orígenes con cobertura previa de la terna exacta de origen, destino y permiso. El actor se bloquea y revalida aunque conserve su sesión.

**Persistencia de D-123.** Las migraciones 0011–0015 reutilizan `users`, `initial_administrator` y `audit_log_system`. Añaden `rbac_roles`, `rbac_permissions`, `rbac_user_roles`, `rbac_role_permissions`, `rbac_admin_scopes` y `rbac_scope_permissions`.

1. Usuarios de Auth con su UUID y estados. Una cuenta inactiva carece de autoridad efectiva. Deshabilitar conserva asignaciones y reactivar solo habilita las aún vigentes.
2. Roles con identidad estable y nombre único en aplicación. Solo el principal podrá renombrar los ordinarios. Sin estados adicionales, archivado ni suspensión.
3. Permisos del catálogo activo o inactivo de D-122.
4. Usuario–Rol, con cero o más roles por usuario y roles compartidos.
5. Rol–Permiso, con roles vacíos permitidos y materialización completa para el principal.
6. Ámbito administrativo que vincula un rol administrador a un rol administrado concreto.
7. Permisos delegables concretos de cada ámbito, conservando origen y destino.

Exigir integridad referencial y unicidad de relaciones en BD además de validación de aplicación. Para eliminar físicamente un rol ordinario retirar antes las relaciones correspondientes, sin asignaciones de usuarios ni referencias administrativas impeditivas. Preservar trazabilidad en auditoría. Sin tabla independiente de administradores, tablas por acción, políticas JSON arbitrarias ni persistencia organizacional. La relación de D-085 identifica al titular permanente del rol principal.

**API administrativa de D-126.** Las 19 operaciones reutilizan Express 5, Zod, OpenAPI y los contratos de Auth.

| Función | Operaciones HTTP |
|---|---|
| Actor autenticado | `GET /rbac/me/permissions` |
| Directorio y cuenta | `GET /rbac/users`, `GET /rbac/users/:userId` |
| Catálogo | `GET /rbac/permissions` |
| Roles | `GET` y `POST /rbac/roles`, `GET`, `PATCH` y `DELETE /rbac/roles/:roleId` |
| Permiso individual | `PUT` y `DELETE /rbac/roles/:roleId/permissions/:permissionId` |
| Asignación | `GET /rbac/users/:userId/roles`, `PUT` y `DELETE /rbac/users/:userId/roles/:roleId` |
| Delegación | `GET /rbac/roles/:roleId/delegation`, `PUT` y `DELETE /rbac/roles/:roleId/delegation/:targetRoleId` |
| Cobertura de la delegación | `PUT` y `DELETE /rbac/roles/:roleId/delegation/:targetRoleId/permissions/:permissionId` |

El catálogo de `src/rbac/catalog.ts` del backend define las consultas y mutaciones. El gobierno reservado comprende `roles.create`, `roles.rename`, `roles.delete`, `roles.manage-delegation` y `roles.manage-admin`. El principal necesita sus permisos materializados. Para delegar se exige una concesión completa por rol de origen (D-123). La API no admite permisos directos por usuario.

**Panel de aplicación (T-014b2, implementado y aceptado).** Solo Fullstack con RBAC compone `admin-ui` sobre `auth-ui`. El espacio de trabajo ofrece la entrada según los permisos efectivos. El módulo monta sus propias vistas bajo `/admin` y centraliza las rutas en `features/admin/navigation`. Reutiliza la sesión y el cliente HTTP de Auth. La API sigue siendo responsable de autorizar cada operación.

**Lecturas de T-014b2 ①.** La consulta propia devuelve los identificadores efectivos del actor de Auth. No acepta una identidad alternativa. La API RBAC responde con `Cache-Control: no-store`.

- `users.read` habilita el directorio y el detalle básicos (`id`, `email`, `status`), también para cuentas protegidas. El directorio admite `q` (fragmento literal de correo canonicalizado), `status`, `roleId`, `limit` (1–100, por defecto 25) y `after` (UUID exclusivo). Devuelve `items` por UUID ascendente y `next` (último UUID o null al terminar). Evitar registrar la búsqueda en proxies.
- `GET /rbac/users?include=roles` exige también `roles.read`. Una sola consulta adicional agrupa las asignaciones de la página por cuenta, incluso al filtrar por rol. Se conserva el orden y el cursor de cuentas. Sin asignaciones devuelve `roles: []`. Sin proyección omite el campo.
- `roleId` exige además `roles.read`. Filtra titulares en el directorio y contextualiza asignar o retirar ese rol en el detalle. La consulta de asignaciones por UUID conserva `roles.read`. El detalle indica en `actions` las transiciones disponibles. Solo en cuentas pendientes y con autoridad de activación sobre el destino incluye `activation` con vigencia y vencimiento, nunca enlaces ni material de autenticación.
- `GET /rbac/roles?include=permissions` exige `roles.read` y `permissions.read`. Un LEFT JOIN incorpora los identificadores de permisos sin perder roles vacíos. El detalle de rol conserva `roles.read`. Con `context=true`, `actions` indica renombrado, eliminación y, para quien pueda gestionar el borrado, impedimentos por asignaciones o referencias de delegación. Las listas de permisos que se pueden añadir o retirar requieren lectura del catálogo. El gobierno autorizado recibe los destinos y permisos admisibles para configurar ámbitos. La consulta de delegación existente aporta las relaciones vigentes.
- Los indicadores son informativos. La operación vuelve a resolver los permisos, la procedencia de la cobertura y la protección bajo los bloqueos de D-124.

## 8. Configuración y variables de entorno

La configuración debe mantenerse separada del código fuente.

Los valores sensibles no deben estar codificados directamente en el código ni incluirse en el repositorio.

El proyecto generado debe proporcionar:

- Un archivo de ejemplo para las variables de entorno.
- Validación de la configuración requerida al iniciar.
- Mensajes de error comprensibles cuando falte una variable necesaria.
- Documentación sobre las variables utilizadas.

Los secretos reales deben quedar fuera de los archivos de ejemplo.

## 9. Manejo de errores y observabilidad

Los errores deben manejarse de forma consistente.

La aplicación debe distinguir entre errores esperados y fallos inesperados cuando esa distinción sea relevante.

Las respuestas HTTP no deben exponer trazas internas, secretos, consultas sensibles ni detalles innecesarios de infraestructura.

Los registros deben facilitar el diagnóstico sin almacenar información sensible de forma indiscriminada.

No se debe añadir una plataforma compleja de observabilidad si el proyecto no la necesita.

## 10. Pruebas y testabilidad

La arquitectura debe permitir probar las reglas de negocio y los flujos críticos sin depender siempre de servicios externos.

Se priorizarán pruebas para:

- Casos de uso relevantes.
- Validaciones y reglas de negocio.
- Autorización.
- Aislamiento entre organizaciones, si existe multitenancy.
- Integraciones críticas.
- Comportamiento de las capacidades seleccionadas.

Las pruebas deben comprobar comportamientos reales, no limitarse a verificar que una función fue llamada.

## 11. Criterio para elegir una estructura

La estructura debe responder a la complejidad real del proyecto.

Para aplicaciones pequeñas se preferirá una organización sencilla con límites claros.

Para aplicaciones con varios módulos, reglas de negocio importantes o múltiples adaptadores, podrá justificarse una separación más estricta de capas.

No se debe imponer una estructura extensa por el solo hecho de que el generador aspire a producir proyectos profesionales.

## 12. Revisión arquitectónica

Antes de añadir una abstracción o cambiar la estructura, debe responderse:

1. ¿Qué problema concreto resuelve?
2. ¿Existe una alternativa más sencilla?
3. ¿Mejora la separación de responsabilidades o la testabilidad?
4. ¿Introduce nuevas dependencias o complejidad?
5. ¿Es necesaria para los requisitos actuales?

Si el beneficio no está claro, se debe preferir la solución más sencilla.


## 13. Matriz de combinaciones soportadas

El generador debe mantener una definición explícita de las combinaciones que puede generar.

Como mínimo, la matriz tendrá en cuenta:

- Modalidad: frontend, backend o aplicación completa.
- Lenguaje: JavaScript o TypeScript.
- Persistencia: ninguna, PostgreSQL o SQLite, cuando corresponda.
- Capacidades opcionales disponibles.
- Dependencias entre capacidades.
- Herramientas y versiones compatibles.
- Pruebas de generación, instalación y ejecución.

Una combinación no debe anunciarse como soportada solo porque sus plantillas existan.

Debe poder generarse, instalarse y ejecutarse siguiendo las instrucciones documentadas, y superar las comprobaciones definidas para esa combinación.

Las combinaciones no verificadas deben permanecer deshabilitadas o identificarse claramente como experimentales.

### Ciclo de credenciales (D-138 y D-139)

El UUID y el estado de users son independientes de password_hash. recovery_method conserva la vía autorizada incluso si una suspensión interrumpe la recuperación. activation_tokens distingue propósito, emisor y método. oidc_attempts liga la invitación al UUID y al resumen del enlace. La prueba para añadir contraseña queda ligada a la sesión y caduca con el intento original. Antes de activar se inserta el vínculo y antes de retirarlo por recuperación se bloquea la cuenta. PostgreSQL comprueba el método bajo bloqueo de fila y SQLite mediante triggers en la escritura inmediata. Al migrar se descartan intentos OIDC transitorios. Se mantienen los registros de auditoría.

D-140 compone el alta únicamente en Fullstack público con Google y selección explícita. El servidor distingue el alta de una invitación ligada a enlace. Ambos caminos comparten el canje OIDC y la activación transaccional. Solo el alta pública añade insertSession y login_succeeded tras acreditar la identidad, con entrega posterior mediante el transporte de login (204). Invitación y recuperación conservan el retorno 201 a login.

En Fullstack con Auth, navigation aporta la entrada alternativa /signup solo con registro seleccionado. La ruta protegida /app/account agrupa los métodos disponibles y enlaza el cambio de contraseña local. El retorno Google 202 vuelve allí para completar la primera contraseña. Workspace conserva las entradas de negocio y administración. Sin RBAC la emisión de enlaces se presenta al principal en la sección de cuenta, con autorización en servidor.

### T-028 · Segundo factor opcional

El generador compone el overlay TOTP únicamente con Auth y selección expresa. Tanto contraseña como Google consultan el factor bajo bloqueo de cuenta antes de emitir sesión. Los desafíos, factores y resúmenes de respaldo usan las transacciones y auditoría existentes. Un desafío no produce ActorContext. Account settings administra el factor propio sin permisos RBAC y la ruta de verificación queda fuera del espacio protegido. La emergencia del principal reside en la consola operativa. Véanse [D-141 y D-142](../../docs/t028.md).

### D-144 · PWA opcional

El generador resuelve en una pasada el proxy Fullstack y los plugins de Vite. El overlay común a JS y TS solo se copia con PWA. El build emite un worker con recursos offline independientes de React y del backend. La identidad de caché combina paquete, ámbito y versión del contenido. [Contrato de despliegue](../../docs/t032.md).

### D-145 · Generación y entrega

Se valida el destino antes de componer las plantillas en una carpeta temporal local con el mismo nombre final de proyecto. Con Auth, el CLI carga Prettier bajo demanda y aplica las opciones de la plantilla del backend. Solo escribe archivos cuyo formato cambia. El traslado de un destino nuevo usa rename. En directorios vacíos existentes la copia exclusiva por entrada conserva el directorio y sus permisos. La limpieza ordinaria se limita al espacio temporal creado por la ejecución. [Límites ante interrupciones](../../docs/t033.md).
