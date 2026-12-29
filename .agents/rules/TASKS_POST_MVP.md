# Brixa — Tasks post-MVP

**Antecedente del documento:** actualizado el 2026-11-07 tras crear el tag `v0.1.0`, incorporar la inspección estática de Antigravity (HEAD `fc1949068373220cc1048deb6f0f6eb0ac88870f`) y contrastarlo con la propuesta de revisión v3. Las decisiones aprobadas están registradas en `DECISIONS.md` (D-060 a D-065). Lo marcado «propuesto» o «pendiente» no debe copiarse a `DECISIONS.md` como confirmado.
**Base:** `TASKS.md`, `DECISIONS.md` (hasta D-065 y P-017), `ROADMAP.md`, el modelo de amenazas de T-014 (borrador, aún fuera del repositorio), las respuestas del responsable del 2026-11-04 y 2026-11-07, y los informes INV-01 a INV-06 (resultados reportados por Antigravity; no reproducidos).
**Ubicación y nombre:** junto a `TASKS.md`, en `.agents/rules/`. El nombre sigue la convención de los documentos existentes (mayúsculas con guion bajo: `AI_RULES`, `CODE_STANDARDS`, `CHANGE_POLICY`, `PROJECT_VISION`). Si prefieres otro nombre, hay que cambiar las referencias.

**Leyenda de procedencia:** **[L]** consta en el listado del paquete npm; **[INSP]** confirmado por la inspección estática de Antigravity del 2026-11-07 (no demuestra comportamiento en ejecución); **[I]** lo afirmó una auditoría anterior de Antigravity y la inspección no lo ha reconfirmado; **[REP]** resultado reportado por una investigación INV-xx, no reproducido; **por determinar** no se ha comprobado y no se inventa.

---

## 1. Propósito y relación con otros documentos

- `TASKS.md` conserva el historial del MVP y de la etapa hasta 0.1.0 (T-001 a T-016).
- Este archivo recoge las tareas, investigaciones y fases posteriores. Es la continuación, no una copia.
- `DECISIONS.md` sigue siendo el único registro de decisiones. No hay archivos de decisiones por versión.
- `ROADMAP.md` resume el producto y enlazará a este archivo.
- **Numeración global.** Los identificadores `T-xxx` no se reinician. Las subtareas usan sufijo (`T-014a`, `T-017a-ui`).
- **Investigaciones.** Se identifican como `INV-xx`. No se usa `P-xxx` porque ese prefijo ya identifica las cuestiones pendientes de `DECISIONS.md` (P-001 a P-007).
- **Correspondencia con la propuesta v3.** Los identificadores `TP-nn` y `DP-nn` de la propuesta son provisionales; su equivalencia con los identificadores de este archivo está en la sección 13. Las decisiones pendientes se registran como `P-008` a `P-017` en `DECISIONS.md`.
- **Los prompts de investigación no se guardan en el repositorio.** Este archivo conserva solo la ficha de cada investigación (pregunta, evidencia, decisión). Los resultados relevantes se resumen en `DECISIONS.md` cuando se apruebe la decisión que fundamentan.

## 2. Estados y aprobación

**Hito de publicación v0.4.0 (D-143).** Agrupa la consolidación desarrollada durante v0.3.x. Se mantienen las exclusiones de la etapa y el aplazamiento de T-014c y T-014d sin versión asignada.

Se mantienen los estados de `TASKS.md` (`PENDIENTE`, `EN PROGRESO`, `BLOQUEADA`, `COMPLETADA`), como exige su sección 2. Para distinguir el nivel de acuerdo se añade el campo **Aprobación**:

| Aprobación | Significado |
|---|---|
| **Aprobado (alcance)** | El responsable confirmó el objetivo y el alcance funcional el 2026-11-04. Aún no está registrado en `DECISIONS.md`. |
| **Propuesto** | Sugerencia de diseño no aprobada. |
| **Pendiente de evidencia** | Depende del resultado de una investigación. No se decide sin ella. |
| **Pendiente de decisión** | Necesita decisión del responsable. |

Una tarea aprobada en alcance conserva detalles propuestos o pendientes de evidencia. Se indican dentro de cada tarea.

En v0.3.x, **aprobado** indica qué se autorizó, **implementado** exige código existente y **acreditado** exige evidencia para la combinación exacta (D-053). El trabajo **planificado** o **pendiente de investigación** sigue PENDIENTE. **Pospuesto** conserva su alcance futuro sin cambiar dependencias técnicas. **Descartado** identifica una alternativa excluida del alcance indicado.

## 3. Reglas específicas de esta etapa

- Ninguna capacidad se considera segura porque compile, genere archivos o pase `verify:generated`. Solo cuenta lo comprobado por pruebas negativas.
- Cada capacidad de seguridad llega con sus pruebas positivas y negativas. No se añaden después.
- Las combinaciones sin la evidencia exigida se marcan EXPERIMENTALES (D-053). Para Auth v1 se exige la evidencia especializada más los controles generales focalizados. RBAC y multitenancy conservan la exigencia de `verify:security`.
- Las mutaciones y los controles negativos viven en el arnés de Brixa sobre copias temporales. No forman parte del proyecto que recibe el usuario (ver sección 6).
- Brixa no promete proteger código que el desarrollador escriba sin usar los mecanismos que genera.
- Las rutas de archivos solo se citan con su procedencia. Lo demás figura como «por determinar».
- Multitenancy **no** depende de RBAC.
- La referencia de T-019 ya existe (tag `v0.1.0`, D-060): los cambios de plantillas y del generador pueden avanzar en `main`. El tag nunca se mueve ni se reutiliza, y la publicación en npm solo se hace desde un checkout limpio del tag.
- Una versión declarada en un `package.json` no es la que npm resolverá: las plantillas no tienen lockfile [INSP] (P-008). Ningún resultado se presenta como «versión resuelta» sin que lo haya medido una prueba.
- La promesa de generar JavaScript y TypeScript se mantiene. Ninguna capacidad se declara «solo TypeScript» sin aprobación.

---

## 4. Mapa de dependencias

| Elemento | Estado (T-018 actualizado a 2026-11-17) | Depende de |
|---|---|---|
| T-019 | COMPLETADA | — |
| T-020 | PENDIENTE | T-019 |
| T-021 | EN PROGRESO | T-019 (parcialmente T-020 para cifras) |
| INV-01 a INV-06 (incluidas 04a, 04b, 05a y 05b) | Ejecutadas por Antigravity; resultados reportados. Ver sección 5 | — |
| INV-07 | COMPLETADA | — |
| INV-08 | COMPLETADA | Piloto técnico realizado; decisión P-013 aprobada en D-098 (límites técnicos en Docker y PostgreSQL real pendientes en etapas de integración) |
| T-023 | COMPLETADA | D-098 implementada y verificada en ambas variantes de lenguaje y en CI |
| T-014-0 | COMPLETADA (DISEÑO) | Decisiones consolidadas en D-080 a D-107; modelo integral de amenazas en SECURITY.md §14 y contratos de arquitectura en §15; diseño completado sin código; validaciones técnicas de implementación diferidas a T-014a/c |
| T-017a | COMPLETADA | Decisiones D-069, D-077 y D-078 (composición de archivos compartidos de overlays actuales cerrada) |
| T-017a-ui | COMPLETADA | T-017a, D-079 (composición de main, App y vite.config cerrada) |
| T-017b | COMPLETADA (2026-11-17; D-070, D-071, D-073, D-074, D-075 y D-076/T-022) | T-017a, INV-02 |
| T-013e | PENDIENTE | D-052 y cobertura existente de T-013d |
| T-018 | COMPLETADA | Implementación e integración completadas; CI normal aprobado y CI Full con SV-5, Docker y PostgreSQL aprobado según confirmación del desarrollador |
| T-014a | COMPLETADA (backend y generador; ①–⑤, CLI público y verificación final acreditados) | T-014-0 (diseño completado), T-017b (completada), T-018 y T-023 (derivador y verify:sync verificados antes de implementar Auth en ambas variantes; composición backend disponible vía D-069; D-080 a D-103 y D-107 consolidadas) |
| T-029 | COMPLETADA | T-017a-ui y T-023 (completadas); D-112 |
| T-014a-ui | COMPLETADA (2026-12-05) | T-014a, T-017a-ui y T-029 |
| T-014b1 | COMPLETADA (①–⑦ aceptados) | T-014a, T-014-0 (diseño completado), T-018, T-023 (composición backend disponible vía D-069; D-105 y D-106 consolidadas) |
| T-014b2 | COMPLETADA | T-014b1, T-014a-ui |
| T-014c | HABILITADA (sin iniciar) | T-014a, T-014-0 (diseño completado), T-018; decisiones de arquitectura RLS consolidadas en D-094 a D-097 y D-104 (comprobación de sintaxis Drizzle Kit pendiente en implementación) |
| T-014d | BLOQUEADA | T-014b1, T-014c |
| INV-09 e INV-10 | COMPLETADAS | Revisión de v0.3.0 y comparación con Better Auth 1.7.31 |
| T-024 | COMPLETADA | Identidad y vinculación aceptadas (D-136). Evidencia focalizada en §7 |
| T-025 | COMPLETADA | Aceptado el alcance inicial (D-137). Prueba real focalizada con límites (§7). Las variantes Google siguen siendo experimentales |
| T-026 y T-027 | COMPLETADAS | Aceptación definitiva. Verificación focalizada y límites en §7 |
| T-028 | COMPLETADA | Cierre funcional aceptado. Alcance y límites en §7 |
| T-030 | COMPLETADA | A–D e incrementos ①–③ aceptados dentro del alcance verificado |
| T-031 | COMPLETADA | T-029 completada. Independiente de las extensiones de Auth |
| T-032 | COMPLETADA | Cierre funcional aceptado con límites de acreditación |
| T-033 | COMPLETADA | Cierre definitivo de estabilidad y DX aceptado. [Acreditación de v0.4.0](../../docs/acreditacion-v040.md) |

**Prioridad vigente tras v0.3.0 (D-128 a D-133).** Consolidación y validación con productos reales antes de multitenancy. T-014c y T-014d quedan diferidas por prioridad. Se mantienen los estados técnicos y dependencias de la tabla. T-030 fue aceptada por el responsable. El [roadmap](ROADMAP.md#consolidación-v03x) agrupa el alcance y los criterios de cierre.

**Orden propuesto anterior a D-128 (histórico):**

T-019 ✔ → T-020 y T-021 (en paralelo, sin tocar código) → decisiones P-008, P-012 y P-013 (aprobada en D-098 tras INV-08) → T-017a ✔ → T-017a-ui ✔ → T-017b ✔ → T-018 y T-023 (derivador JS/TS y verify:sync en verde antes de implementar plantillas de Auth/RBAC) → T-014-0 (diseño de identidad, organización y modelo de amenazas sin código) → T-014a ✔ → T-029 ✔ → T-014a-ui ✔ → T-014b1 ✔ → T-014b2 ✔ → T-014c → T-014d.

- T-014c y T-014b1 no dependen entre sí. El orden lineal es de conveniencia, no una restricción técnica.
- T-017a y T-017a-ui ya están completadas; la incorporación de T-023 no altera ni reabre la composición de overlays existente, sino que se integra con el mecanismo existente.
- La implementación de T-023 debe completarse y verificarse (`verify:sync` en CI) antes de implementar los módulos Auth y RBAC (T-014a, T-014b1) en ambas variantes.
- T-014-0 es una tarea de diseño arquitectónico sin código; su avance no se detiene por la implementación de T-023, pero su cierre definitivo requiere completar el modelo integral de amenazas y las especificaciones pendientes.
- **Diferencia con la propuesta v3:** la v3 ordena el endurecimiento del backend (redacción, Zod, Nginx) antes de las decisiones de composición. Este archivo mantiene composición antes de seguridad base porque la composición actual reemplaza `app`, `index` y `tsconfig` completos [INSP]: añadir Zod o redacción antes obligaría a repetir el cambio en cada overlay que reemplaza esos archivos. Las partes que no tocan archivos compartidos (por ejemplo, extraer `redact` de los cuatro overlays de base de datos o endurecer `nginx.conf`) podrían adelantarse. Es una decisión pendiente (cuestión abierta 8).

---

## 5. Investigaciones

Cada ficha indica qué pregunta resuelve, qué condiciona, qué evidencia debe entregar Antigravity, si requiere ejecutar proyectos temporales y qué decisión permite.

**Estado a 2026-11-07:** INV-01 a INV-06 fueron ejecutadas y entregaron informes y anexos. Sus resultados son **reportados**, no reproducidos. Los informes originales de INV-01, 02, 03, 04a, 05a, 05b y 06 no estaban disponibles en la revisión de la propuesta v3 (solo anexos y complementos). La tabla siguiente conserva la ficha original; el seguimiento está después de ella.

| ID | Pregunta | Condiciona | Evidencia que debe entregar | Ejecución temporal | Decisión que permite |
|---|---|---|---|---|---|
| INV-05a | ¿Qué mecanismo mínimo permite que varias capacidades modifiquen los mismos archivos del backend y del frontend? | T-017a, T-017a-ui | Inventario real de overlays y archivos compartidos; prototipos por archivo con casos negativos; coste | Sí | Estrategia de composición por archivo |
| INV-05b | ¿Cómo se mantienen JavaScript y TypeScript con el volumen futuro sin reducir JavaScript? | T-017a, T-014-0 | Métricas de duplicación; comparación de dos o tres enfoques sobre módulos reales con diffs | Sí | Estrategia JS/TS (resuelta en D-098 tras INV-08) |
| INV-04a | ¿Se puede garantizar aislamiento con RLS, roles y contexto por transacción en el stack fijado? | T-014-0, T-014c | Pruebas negativas reproducibles en PostgreSQL; soporte de Drizzle; fugas indirectas; consulta de auditoría | Sí (PostgreSQL) | Modelo de roles de base de datos y contexto por transacción |
| INV-04b | ¿Qué modelo de identidad y organización conviene y cómo viaja el contexto del actor? | T-014-0, T-014b1, T-014c | Esquemas comparados, pruebas de inicio de sesión y cambio de organización, comparación de paso explícito frente a `AsyncLocalStorage`, catálogo de permisos | Sí (PostgreSQL) | Modelo de identidad, forma del contexto, catálogo persistido o no |
| INV-01 | ¿Qué hash resiste carga real sin agotar memoria? | T-014a | Disponibilidad por versión de Node, parámetros de OWASP citados, mediciones con servidor real y límites de contenedor | Sí | Algoritmo y parámetros |
| INV-03 | ¿Credencial opaca o JWT? ¿Bearer seguro en fullstack? ¿CSRF y cookies en cada topología? | T-014-0, T-014a, T-017a-ui | Fuentes oficiales, prototipos, matriz de compatibilidad, opciones de router con peso medido | Sí | Tipo de credencial, renovación, matriz de soporte, CSRF, router |
| INV-02 | ¿Qué Zod, cómo validar y dónde guardar, qué cabeceras y CORS, y qué almacén de abuso es sostenible? | T-017b, T-014a | Pruebas con Express 5, errores reales de Zod, cabeceras y CORS, concurrencia y contención de contadores | Sí | Versión de Zod, política de propiedades, cabeceras, almacén de contadores |
| INV-06 | ¿Cómo se construye un arnés de mutaciones sostenible y cómo se prueba el frontend? | T-018, T-014a-ui | Análisis del arnés actual, prototipo de mutaciones, presupuesto de CI, opciones de pruebas de componentes | Sí | Diseño de `verify:security`, nombres de scripts, pruebas del frontend |
| INV-07 | ¿`crypto.argon2` es estable en cada versión del rango de Node admitido? ¿Qué formato PHC produce o consume la alternativa externa? | T-014a | Páginas oficiales de Node por versión (con URL y fecha), especificación PHC, salida real de la librería candidata | Ligera | Hash: API nativa con `engines` propio o librería externa |
| INV-08 | ¿Se puede derivar JavaScript de TypeScript con diffs legibles y sin dependencias frágiles? | T-023, T-014a | Piloto sobre un overlay (por ejemplo base de datos), comparación contra el JavaScript existente, `check:sync`, lint del JavaScript derivado | Sí | Completada (D-098) |
| INV-09 | ¿Qué consolidar tras v0.3.0 para acelerar el desarrollo de aplicaciones reales y extensibles sin perder garantías? | Priorización previa a T-014c y T-014d | Contraste estático del tag, contratos, plantillas, derivación, matriz y evidencia histórica | No | Análisis completado. D-128 aprobó la prioridad. La revisión posterior aprobó el bloque A y el alcance de consolidación (D-129 a D-133). |
| INV-10 | ¿Conservar o sustituir Auth y RBAC, o reutilizar componentes de Better Auth? | Estrategia de seguridad y T-024 a T-028 | Comparación estática de Brixa v0.3.0 con Better Auth 1.7.31, documentación, código, pruebas publicadas y avisos. Evidencia y límites en D-131 | No | COMPLETADA. A + D aprobadas. B y C descartadas para v0.3.x. Sin dependencia seleccionada. |
| INV-11 | ¿Cómo admitir altas y recuperación sin correo automatizado ni pérdida de identidad? | T-026 y T-027 | [Contrato y evidencia](../../docs/t026-t027.md) | D-138 a D-140 | Investigación cerrada y contratos aprobados |
| INV-12 | ¿Cómo interponer TOTP sin eludir MFA al recuperar? | T-028 | [Contrato, fuentes y evidencia](../../docs/t028.md) | D-141 y D-142 | Contratos aprobados |
| INV-13 | ¿Cómo ofrecer instalación y reintento sin guardar respuestas privadas? | T-032 | [Fuentes, contrato y pruebas](../../docs/t032.md) | D-144 | Investigación completada |

### Seguimiento tras las investigaciones ejecutadas

| ID | Qué queda abierto |
|---|---|
| INV-05a | Compose: fusión estructurada o composición nativa (sin versión mínima de Compose verificada). OpenAPI: el test actual depende de `app.router.stack` de Express 5.3.0 y la prueba de subrouters sigue pendiente (T-020, prueba 4). El informe usó Express 4 en parte de sus pruebas: esos resultados no aplican. Su propuesta de `en.json` siempre presente contradice D-052 y no se adopta por defecto |
| INV-05b | Resuelta formalmente mediante D-098 tras su complemento e INV-08. Se aprueba la estrategia de híbrido versionado con derivación determinista mediante Babel/AST |
| INV-08 | Completada. Piloto técnico realizado sobre overlays y código aplicativo demostrando derivación limpia por AST con Babel, preservando comentarios, JSX, marcadores de overlays e imports (disciplina `import type`). Límites conocidos: el piloto no prueba compatibilidad integral con Docker ni con PostgreSQL real (pendientes en la verificación de implementación). La herramienta de derivación y `verify:sync` se implementarán en T-023 antes de codificar Auth/RBAC |
| INV-04a | Decisiones arquitectónicas aprobadas y consolidadas en D-094 a D-097: roles `app_exec`/`table_owner` con credenciales separadas (D-094), contexto organizacional transaccional mediante `set_config` local sin ALS (D-095), políticas RLS, clasificación de tablas y FKs compuestas (D-096), y verificación estructural, benchmarks en laboratorio y auditoría de seguridad y acciones (D-097). Pendiente de comprobación técnica en implementación: soporte de sintaxis de políticas RLS en Drizzle 0.45.x y Drizzle Kit 0.31.x |
| INV-04b | Corregir al adoptarlo: no usar `is_active` universal; «membresía» pasa a «concesión de acceso» (D-063); las políticas RLS necesitan `NULLIF(...)::uuid` (INV-04a). Falta el diagrama de flujo del informe |
| INV-01 | Cerrada mediante INV-07 y decisiones D-091 a D-093 (Argon2id con `@node-rs/argon2` 2.2.2, formato PHC estándar con Base64 sin padding, rehash y controles defensivos). Benchmarks originales considerados definitivos para v1 |
| INV-07 | Completada. Resuelta P-009 en D-091 a D-093: adoptado `@node-rs/argon2` versión 2.2.2 manteniendo `engines.node: "^24.0.0 || >=26.0.0"` sin alternativas en `node:crypto`, formato PHC canónico con Base64 sin padding (no Base64URL), rehash tras login y controles de seguridad (asincronía estricta, validación defensiva previa de parámetros, dummy hash y limitador de concurrencia). Quedan como pendientes técnicos de diseño/implementación los límites numéricos defensivos exactos, capacidad del limitador y pruebas en Docker / sin dependencias opcionales |
| INV-03 | Solo se dispone del complemento INV-03b (Chromium 156, Firefox 157; Safari no verificado). React Router no está instalado en Brixa [INSP]: sus conclusiones de accesibilidad aplican al router que se elija |
| INV-02 | Versión de Zod sin fuente registrada. La fuga de credenciales de `@libsql/client` depende de qué URLs acepta el cliente de la plantilla (T-020, prueba 3). Las versiones de `pg` y `@libsql/client` de las plantillas coinciden con las usadas en el anexo |
| INV-06 | Decisión de D-062 (caché compartida, instalaciones independientes, symlinks aplazados). La reutilización por symlink y el motor de mutaciones están sin verificar en Windows y macOS |

Orden recomendado para las investigaciones restantes: Todas las investigaciones clave (INV-01 a INV-08) están completadas o resueltas con decisiones aprobadas.

---

## 6. Distinción de pruebas y matriz de verificación

### 6.1 Quién ejecuta qué

| Tipo | Quién lo ejecuta | Se entrega al usuario | Ejemplos |
|---|---|---|---|
| **Pruebas del proyecto generado** | El desarrollador (`npm test` y, si procede, un script de seguridad con base de datos) | Sí | Contrato de errores, validación, flujo de autenticación, ayudas reutilizables de aislamiento, auditoría estructural de tablas registradas |
| **Verificación de plantillas por Brixa** | `verify:generated` y `verify:security` | No | Generación, instalación, lint, arranque, topología real con nginx |
| **Mutaciones y controles negativos** | `verify:security`, sobre copias temporales | No | Quitar un middleware, cambiar un atributo de cookie, eliminar una política RLS, conectar con un rol privilegiado |

Las mutaciones no son una dependencia del proyecto generado. Los nombres de los scripts del proyecto se deciden con INV-06.

### 6.2 Comandos

- `verify:generated`: matriz base (generación, instalación y funcionamiento básico).
- `verify:security`: pruebas profundas de las capacidades de seguridad.
- `verify:all`: ambas baterías. Una publicación exige `verify:all` en verde. Los cambios ejecutan las baterías que tocan.
- `verify:auth`: ciclo especializado de Auth v1. T-014a registra los contratos adicionales y los resultados de los controles generales aplicados de forma focalizada.

### 6.3 Matriz provisional de `verify:security`

Calculada con una comprobación por pares: con estas 7 variantes quedan cubiertos los **82 pares válidos** entre las siete dimensiones (modalidad, lenguaje, base de datos, transporte, RBAC, multitenancy, Docker), con dos restricciones: multitenancy exige PostgreSQL y fullstack con Bearer queda excluido (confirmado por D-089: fullstack utiliza exclusivamente cookies en v1).

| # | Modalidad | Lenguaje | Base de datos | Transporte | RBAC | Multitenancy | Docker |
|---|---|---|---|---|---|---|---|
| SV-1 | backend | TS | PostgreSQL | Bearer | sí | sí | sí |
| SV-2 | backend | JS | PostgreSQL | Bearer | no | no | no |
| SV-3 | backend | TS | SQLite | Bearer | no | no | no |
| SV-4 | backend | TS | SQLite | cookie | no | no | sí |
| SV-5 | fullstack | JS | PostgreSQL | cookie | no | sí | sí |
| SV-6 | fullstack | TS | PostgreSQL | cookie | sí | sí | no |
| SV-7 | fullstack | JS | SQLite | cookie | sí | no | no |

Notas:
- **Comprobación (2026-11-07):** un script sobre la matriz tal como está escrita (siete dimensiones y las dos restricciones) da 72 combinaciones válidas y 82 pares válidos, y las siete variantes los cubren todos (0 sin cubrir). La cifra 82 pertenece a esta matriz de seguridad y no debe confundirse con las **76 combinaciones** del CLI actual (modalidad, lenguaje, base de datos, Docker, API Docs e i18n), de las que hay **32 variantes verificadas** [INSP]. La matriz de seguridad no incluye API Docs, i18n ni frontend: las combinaciones con esas capacidades quedan EXPERIMENTALES.
- **Cobertura por pares no es cobertura de todas las combinaciones.** Las demás quedan EXPERIMENTALES (D-053). Las interacciones críticas (autenticación con RBAC, con multitenancy y con ambas) están cubiertas por SV-1 y SV-6.
- **Variantes muy cargadas** (SV-1) dificultan aislar un fallo. Por eso las pruebas por capacidad viven en el proyecto generado y no solo en estas variantes.
- **Activación gradual.** Cada variante entra en `verify:security` cuando existe la última capacidad que incluye. Hasta entonces se ejecuta su proyección sin las capacidades aún inexistentes.
- **Ámbito.** SV-3, SV-4 y SV-7 (SQLite sin Docker) son candidatas a `portable` (Ubuntu, Windows, macOS). Las que usan PostgreSQL o Docker, a `full` (Linux). SV-4 usa Docker: pasa a `full`.
- **Fullstack exclusivamente cookies (D-089):** Bearer queda formalmente excluido en fullstack para v1; no se añade variante fullstack con Bearer.
- **Vistas y panel.** No hay pruebas en navegador real hoy. Hasta que existan, no pueden declararse verificados, solo comprobados manualmente (ver T-014a-ui).

---

## 7. Tareas

### T-019 — Preservar 0.1.0: tag `v0.1.0` y GitHub Release (pre-release)

**Estado:** COMPLETADA (según el propietario, 2026-11-07: tag creado y verificaciones de T-019 realizadas). **Por registrar:** hash del objeto del tag, URL del Release, confirmación de pre-release y estado de la protección de tags `v*`, que constan en el informe de Antigravity y no figuran en los documentos revisados.
**Aprobación:** Aprobado (D-060).
**Dependencias:** ninguna.

**Objetivo:** conservar la correspondencia entre el commit verificado, su tag y su Release mientras `main` avanza y el 403 de npm sigue sin resolverse.

**Alcance ejecutado (D-060):**
- Tag anotado `v0.1.0` sobre `fc1949068373220cc1048deb6f0f6eb0ac88870f` (el hash completo, no un `HEAD` implícito). `package.json` en ese commit: `brixa` `0.1.0`.
- GitHub Release `Brixa v0.1.0`, pre-release, con la advertencia de que el paquete no está publicado en npm y de que `npx brixa` no funciona hasta publicar.
- Sin rama `release/0.1`. Sin cambio de nombre. Las etiquetas no se mueven ni se reescriben.
- Sustituye a la propuesta anterior de `v0.1.0-rc.1`, descartada: `rc.1` formaría parte de la versión SemVer, exigiría otro `package.json` y desvincularía lo publicado de lo etiquetado.

**Regla de publicación posterior:** cuando npm autorice, checkout limpio del tag; confirmar commit y `brixa@0.1.0`; `npm ci`, `npm pack --dry-run` y comprobación del contenido; publicar desde ese checkout, nunca desde un `main` posterior; verificar con `npx` desde un directorio limpio; pasar el Release a estable sin mover el tag. «Misma versión» significa mismo commit y mismas fuentes: no se promete un `.tgz` idéntico bit a bit.

**Cambios posteriores:** los cambios nuevos van a `main`. Un defecto del código congelado se corrige con otro commit, otro tag y la versión que se apruebe (por ejemplo `0.1.1`); `v0.1.0` no se reutiliza.

**Áreas afectadas:** ninguna de código. Documentos: D-059 (reemplazada parcialmente), T-014 y T-015 de `TASKS.md`.

**Criterios de aceptación:**
- El tag apunta exactamente al commit verificado, local y remotamente.
- El Release está marcado como pre-release y declara que npm sigue pendiente.
- La CI en verde corresponde al SHA etiquetado (confirmado por el propietario).

**Pruebas / verificaciones:** comprobación manual del SHA del tag y del Release (realizada según el propietario).

**Riesgos y limitaciones:** el README del tag dice `npx brixa`; las notas del Release lo advierten. Si npm rechaza el nombre de forma definitiva se abre una decisión nueva: no hay plan B asumido. La protección de tags `v*` es un cambio de configuración del repositorio que no estaba incluido en la autorización: queda a decisión del propietario.

**Seguimiento (P-016).** El hito GitHub v0.3.0 corresponde a la administración RBAC de aplicación. La guarda de publicación y la primera versión para npm siguen pendientes. La preservación de `v0.1.0` se mantiene según D-060.

---

### T-020 — Verificaciones puntuales agrupadas

**Estado:** PENDIENTE
**Aprobación:** Propuesto (la inspección estática ya está hecha; esta tarea solo ejecuta pruebas en directorios temporales, sin modificar el repositorio).
**Dependencias:** T-019.

**Objetivo:** cerrar en un solo encargo las incertidumbres de ejecución que la inspección estática no resuelve, sin repetir esa inspección y sin ejecutar `verify:generated` completo.

**Pruebas (con el CLI compilado y proyectos temporales):**
1. **Versiones resueltas.** Generar `frontend+ts`, `backend+ts+postgres`, `backend+js+sqlite` y `fullstack+ts+sqlite+i18n`; reportar versiones declaradas y resueltas de las dependencias directas relevantes, y la presencia de lockfiles antes y después. Instalar con `npm install --ignore-scripts`; registrar Node, npm y fecha. No presentar el resultado como versión fijada.
2. **Docker `COPY drizzle*`.** `docker build` de `backend+ts+postgres+docker` y `backend+js+sqlite+docker` sin `drizzle/` y con una `drizzle/` generada con una tabla de prueba solo en el proyecto temporal. Limpiar imágenes y directorios creados.
3. **Fuga de secretos.** Con credenciales ficticias, URLs codificadas y conexiones fallidas solo a `127.0.0.1`: fallo del cliente real y error HTTP que llegue al manejador global; reportar si los fragmentos aparecen en stdout o stderr.
4. **Subrouters en Express 5.3.0.** En un `backend+ts+api-docs` temporal, montar un subrouter con una ruta no documentada; reportar qué expone `app.router.stack` y si el test de documentación detecta la ruta.
5. **Test de `redact`.** Comprobar si el test del CLI importa la función real del overlay o una copia.
6. **Cobertura por pares.** Con un script temporal sobre `src/verified-variants.ts`: denominador, pares cubiertos y no cubiertos entre modalidad, lenguaje, base de datos, Docker, API Docs e i18n, con las restricciones reales del CLI.

**Criterios de aceptación:** informe que separa `[EJECUCIÓN]` de `[CÓDIGO]`, con variante, entorno, operación, resultado y limitaciones de cada prueba; repositorio sin modificar; temporales limpiados.
**Alimenta:** P-008, P-012, P-014, T-017a, T-017b y T-018.

---

### T-021 — Higiene documental

**Estado:** EN PROGRESO
**Aprobación:** Aprobado (alcance: la actualización de documentos antes de pasar tareas a Antigravity).
**Dependencias:** T-019.

**Hecho en esta actualización:** `TASKS.md` (T-013, T-014, T-015, referencias); este archivo; `DECISIONS.md` (D-060 a D-065, P-008 a P-017, correcciones de D-047, D-049, D-052 y D-059, sección 5; 34 → 32 variantes). **Hecho en 2026-11-14 (commit documental pendiente):** `DECISIONS.md` (D-073, D-074, D-075; sección 5 actualizada); `TASKS_POST_MVP.md` (T-017b, T-022); `SECURITY.md` (garantías reales del endurecimiento base); `README.md` raíz (limitaciones de seguridad: CORS, HSTS, cabeceras SPA); `README.md` de plantilla backend (variables nuevas y comportamiento de Helmet).
**Pendiente:** `ARCHITECTURE.md` (composición actual frente a la objetivo; contexto explícito del actor si se aprueba), `CODE_STANDARDS.md` (dependencias declaradas directamente; duplicación aceptada solo con motivo), `ROADMAP.md` (endurecimiento y composición antes de autenticación), `PROJECT_VISION.md` (§10 con pendientes ya resueltas), `AGENTS.md` y `CLAUDE.md` (quitar «el proyecto comienza desde cero» y el nombre Foundry).
**Criterios de aceptación:** ningún documento contradice a `DECISIONS.md` en cifras, nombre, versiones o estado de la publicación.

---

### T-022 — Corrección del ReDoS en redact

**Estado:** COMPLETADA (2026-11-15)
**Prioridad:** P1
**Dependencias:** ninguna de código.

**Objetivo:** eliminar el comportamiento cuadrático de dos reglas de `redact` antes de exponerla a entradas no controladas.

**Contexto:** el hallazgo se reprodujo desde HTTP. Un `POST` con JSON malformado (dentro del límite de 100 KB) hace que `body-parser` añada el cuerpo crudo a `err.body`; el manejador global de errores lo pasa por `inspect()` y luego por `redact`. Mediciones de Antigravity antes de la corrección: regla de URLs, 10 KB ≈ 74 ms y 100 KB ≈ 7,4 s (cuadrático); regla de valores entrecomillados con comilla sin cierre, ≈ 1,9 s con 50 KB, atribuido en buena parte a la regla de URLs que se ejecutaba antes.

**Cambios realizados:**
- Regla de URLs: prefiltro `includes("://")` y esquema acotado a `{0,63}`. Es un límite interno defensivo para acotar el retroceso, no un requisito de RFC 3986 ni de RFC 1035.
- Regla de valores entrecomillados: clases de caracteres negadas, con soporte de escapes (`\\.`), para comillas simples, dobles y backticks.
- Revisión posterior (GPT y pruebas con `inspect()` real): se encontraron dos huecos reales de filtración. Un valor con `'` y `"` se muestra entre backticks, y uno con los tres tipos aparece con `\'` escapada. Ambos quedaron corregidos y con prueba.
- Paridad TS/JS mantenida.

**Verificación:**
- `typecheck`, `lint`, `format:check` y `test` en Brixa: 132 pruebas en verde.
- `lint` y `test` (46 pruebas) en `backend+ts` y `backend+js` temporales.
- Pruebas adversariales con `node:worker_threads` y timeout, incluida la integración HTTP (JSON malformado de 50 KB → 400 sin detalles internos).
- Pruebas con `inspect()` real y con `inspect.defaultOptions.maxStringLength = Infinity`: ningún fragmento del secreto aparece en la salida.
- `npm run verify:generated` completo: en verde (ejecutado por el responsable).

**Limitaciones conocidas:**
- Los valores entrecomillados con saltos de línea literales sin escapar no se enmascaran (en `inspect()` y JSON los saltos van escapados).
- La seguridad no depende de la truncación de `inspect()` (`maxStringLength`), pero el cuerpo que llega a `redact` sigue acotado por el límite de 100 KB de `express.json`.
- Esquemas de más de 64 caracteres se enmascaran solo por sus últimos 64.
- El criterio original «< 10 ms con 100 KB» no se adoptó. La regla de URLs con esquema sin credenciales mide ≈ 28 ms con 100 KB (antes ≈ 7,4 s) y crece de forma lineal. Las pruebas comprueban linealidad y un tope amplio por timeout, no un umbral de 10 ms.
- Las mediciones de tiempo son de Antigravity, no reproducidas de forma independiente.

**Áreas afectadas:** `src/templates/backend-express-{ts,js}/src/redact.{ts,js}`, sus tests y `src/generator/generate.test.ts`.

---

### T-023 — Derivador JavaScript/TypeScript y verificación de sincronización (verify:sync)

**Estado:** COMPLETADA. Los 29 pares y cuatro fragmentos están sincronizados. Pasaron 26 pruebas del derivador, la prueba de composición Vite, tipos, lint y formato. El responsable confirmó la validación integral (34/34 pasos, 32 variantes, código 0 en 902,55 s), las auditorías y todos los jobs de CI. [Matriz de aceptación e historial](../../docs/t023-pilot.md).

**Historial previo al cierre.** Los estados pendientes de las siguientes entradas corresponden a la revisión indicada.

**Revalidación (2026-11-19):** npm audit reporta cero vulnerabilidades en Brixa y en las variantes generadas, manteniendo picomatch 4.0.7 y los controles estrictos. La ejecución completa terminó con mensaje de éxito en 1152,19 s, sin omisiones ni errores; su código numérico de shell no se recuperó por el reinicio del servidor. La repetición integral de backend PostgreSQL JS/TS terminó con código 0 en 28,77 s. Los únicos avisos restantes son dos deprecaciones de @esbuild-kit y la notificación de nueva versión de npm, sin actualizaciones aplicadas. No se cambiaron dependencias, lockfiles ni código funcional. Los resultados del 2026-11-17 siguientes se conservan como historial, no como bloqueo vigente.

**Actualización de validación (2026-11-17):** el mismo arnés dispone de modos explícitos funcional y auditoría, conservando el modo integral estricto por defecto. `verify:generated:functional` completó backend y fullstack JS/TS con PostgreSQL, más backend Docker JS/TS (seis variantes). Las auditorías JS/TS independientes y el comando integral conservan código 1 por picomatch. Tipos, lint, formato, sincronización y 172 pruebas locales correctos; sin defectos adicionales del derivador. CI informa funcionamiento y auditoría en pasos separados, sin tolerar errores de seguridad; ejecución remota pendiente. T-023 continúa EN PROGRESO; criterios originales intactos y T-018 independiente.
**Incremento React main (2026-11-19):** derivación TSX → JSX habilitada con el Babel existente y sincronización compartida, limitada a main.tsx/main.jsx. Preserva JSX para Vite y adapta referencias relativas por AST; el diff de main.jsx es solo de formato. Pasan 16 pruebas focalizadas (cinco nuevas), tipos de Brixa, lint, formato y verify:sync. La CI del piloto previo está verde según confirmación del responsable; el incremento nuevo requiere validación manual/CI. No se ejecutaron instalaciones ni verificaciones integrales, no se añadieron dependencias y T-018 sigue intacta. App/useAppContent y los demás pares de código/pruebas permanecen fuera de este incremento. Véase el informe para los comandos manuales y los límites del lint ligero JSX. T-023 continúa EN PROGRESO.

**Revisión para commit React:** el responsable confirmó sin errores `verify:generated -- frontend+ts frontend+js` y `verify:generated -- frontend+ts+i18n fullstack+js+sqlite+i18n`; no se repitieron. La revisión estática delimita 21 pares de código aplicativo/pruebas y dos configuraciones equivalentes aún sin derivación/sincronización, detallados en docs/t023-pilot.md, además del control de igualdad de cuatro fragmentos api-docs al incorporar ese overlay. Son cobertura de D-098 pendiente; no se exige un resolver universal ni código futuro de Auth/RBAC. CI del incremento pendiente; T-023 sigue EN PROGRESO. No se implementaron nuevas derivaciones durante esta revisión.

**Aprobación:** Aprobado en alcance y arquitectura (D-098 tras INV-05b, su complemento e INV-08).
**Dependencias:** D-098. Requisito previo obligatorio para la implementación de módulos de Auth y RBAC (T-014a, T-014b1).

**Continuidad respecto a T-018 (2026-11-17):** T-023 puede continuar de forma independiente; esto no cierra T-018 ni autoriza excepciones de seguridad. Sus verificaciones específicas deben distinguirse de las verificaciones globales (`verify:generated` y `verify:all`), que pueden seguir condicionadas por el bloqueo externo y la integración pendiente descritos en T-018. No se declara paridad integral ni CI satisfactoria mientras falte esa evidencia.

**Objetivo:** proporcionar la herramienta de derivación automática TypeScript → JavaScript basada en AST/Babel con formateo determinista, junto con el comando `verify:sync` para verificar en CI y localmente la sincronización exacta y la paridad lógica entre ambas variantes.

**Alcance:**
- Implementación de la herramienta/script de derivación explícito en el repositorio para generar y actualizar los archivos JavaScript versionados a partir de las fuentes TypeScript.
- Derivación mediante transformaciones de AST con Babel y formateo determinista, descartando transformaciones estructurales mediante expresiones regulares frágiles.
- Preservación íntegra de comentarios, sintaxis JSX, semántica de ejecución, marcadores de inserción de overlays (`// @@INSERT:...@@`) e imports correctos.
- Adopción estricta de la disciplina de `import type` en TypeScript para asegurar la elisión limpia de tipos sin dejar importaciones vacías o huérfanas en JavaScript.
- Exclusión explícita de archivos mantenidos manualmente por divergencias legítimas entre lenguajes: `package.json`, Dockerfiles, configuraciones de ESLint (`eslint.config.js`), configuraciones de Drizzle (`drizzle.config.{js,ts}`) y archivos exclusivos de TypeScript (`tsconfig.json`).
- Tratamiento explícito de excepciones relacionadas con cadenas literales y nombres de archivos o extensiones (p. ej. rutas a módulos `.js` vs `.ts` en configuraciones o migradores).
- Implementación del comando `verify:sync` (solo lectura) que compare byte a byte o a nivel de contenido la derivación esperada frente a los archivos JavaScript versionados en Git.
- Integración de `verify:sync` en la matriz de CI para bloquear pull requests con discrepancias de sincronización o ediciones manuales directas en JavaScript.
- Integración con el sistema existente de composición de overlays (T-017a y T-017a-ui ya completados), sin modificar ni reconstruir los mecanismos existentes.
- Verificaciones de calidad requeridas: `typecheck` obligatorio en TypeScript, `eslint` y ejecución de tests en ambas variantes.

**Criterios de aceptación:**
- `verify:sync` finaliza con éxito cuando todos los archivos JavaScript coinciden exactamente con la derivación desde sus fuentes TypeScript.
- `verify:sync` falla con error explícito ante cualquier diferencia de contenido, import inválido o archivo derivado desactualizado.
- Los archivos JavaScript derivados permanecen versionados en Git y superan `eslint` y las pruebas de las plantillas.
- El CLI mantiene su comportamiento de copia de plantillas preconstruidas desde disco, sin ejecutar Babel ni TypeScript en tiempo de generación.
- Los proyectos JavaScript generados no incorporan dependencias adicionales de compilación ni librerías asociadas al derivador.
- Paridad funcional completa entre variantes verificada mediante el arnés existente (`verify:generated`).

**Límites conocidos y pendientes:**
- El piloto INV-08 cubrió overlays y código aplicativo. T-023 verificó posteriormente Docker y PostgreSQL real mediante el arnés integral.
- La integración de T-023 debe completarse y verificarse antes de comenzar la codificación de las plantillas de Auth y RBAC (T-014a, T-014b1).

---

### T-014-0 — Diseño del modelo de identidad, organización y contexto

**Estado:** COMPLETADA (DISEÑO DOCUMENTAL) (2026-11-17; todas las decisiones estructurales y operativas consolidadas en D-080 a D-107; modelo integral de amenazas en SECURITY.md §14 y contratos de arquitectura en §15; tarea completada sin código ni modificaciones de plantillas; las verificaciones técnicas de implementación se transfieren a T-014a y T-014c).
**Aprobación:** Aprobado (arquitectura y decisiones confirmadas por el responsable).
**Dependencias:** Ninguna pendiente para el diseño. Prerrequisito cumplido para las especificaciones de T-014a, T-014b1 y T-014c. (Nota: la implementación de plantillas de Auth/RBAC continúa condicionada por T-018 tras completarse T-023).

**Objetivo:** cerrar por escrito las decisiones estructurales que, tomadas tarde, obligarían a rehacer plantillas. Brixa genera proyectos nuevos (D-005): el riesgo no es migrar datos de usuarios, sino rehacer el código de las plantillas.

**Alcance consolidado y decisiones aprobadas (sin código):**
- **Identidad, organizaciones y concesiones N:M (D-080):** usuarios globales y organizaciones desacoplados. La organización activa se selecciona por petición y se valida obligatoriamente contra la base de datos comprobando que existe una concesión vigente. Propagación de `ActorContext` de forma estrictamente explícita como argumento en servicios, repositorios y transacciones; se descarta `AsyncLocalStorage` (ALS) para autorización y aislamiento.
- **Ciclo de vida de concesiones con `revoked_at` (D-081):** revocación definitiva mediante marca temporal, sin `isActive` universal. Volver a conceder acceso inserta una nueva fila que no hereda roles anteriores. Unicidad parcial de concesiones vigentes en PostgreSQL (`WHERE revoked_at IS NULL`).
- **RBAC dinámico (D-082):** catálogo canónico de permisos definido en código y sincronizado con BD. Roles, asignaciones y permisos administrables desde el panel/API. Alcances de aplicación y organización. Se descarta expresamente un motor genérico ABAC/ReBAC.
- **Multitenancy independiente de RBAC (D-083):** sin RBAC, existen concesiones organizacionales pero no se imponen roles fijos `owner/member`.
- **Administración de plataforma separada de la organizacional (D-084):** sin acceso global automático a datos de organizaciones ni bypass genérico de RLS.
- **Bootstrap seguro y aprovisionamiento local (D-085):** comandos CLI locales del proyecto generado, sin credenciales por defecto, resistente a concurrencia y sin endpoint público. Aprovisionamiento organizacional mediante herramientas locales; panel de plataforma fuera de v1.
- **Registro público opcional para Auth sin multitenancy (D-086):** configurable en el CLI exclusivamente para Auth sin multitenancy (registro administrado como predeterminado), sin privilegios administrativos automáticos y sin creación pública de organizaciones. Posterior al núcleo Auth y con controles de seguridad.
- **Credenciales de sesión opacas con hash SHA-256 (D-087):** sesiones opacas generadas con 32 bytes criptográficamente aleatorios como único modelo de Auth v1, sin JWT. Almacén exclusivo de hashes SHA-256 en BD; validación y revocación en servidor; token opaco sin identidad, roles, permisos ni organización; núcleo común para cookies y Bearer.
- **Ciclo de vida de sesiones (D-088, D-101):** expiración deslizante por inactividad (30 min por defecto) y límite absoluto e improrrogable (12 h desde creación); revocación efectiva inmediata; actualización diferida de actividad en BD con umbral de 60 segundos para evitar contención concurrente; preservación estricta de las garantías de expiración (el cálculo diferido nunca supera el límite absoluto); exclusión de tráfico de mantenimiento; sin rotación periódica de tokens en v1.
- **Transporte y cookies (D-089, D-099):** fullstack exclusivamente cookies en v1; backend independiente con cookies o Bearer seleccionables (sin mezcla simultánea); cookies HttpOnly, Secure (obligatorio en producción; fallo explícito si se intenta emitir sin Secure en producción; excepción controlada con aviso visible únicamente en `NODE_ENV=development` sobre localhost), SameSite=Lax, Path=/, sin Domain, con nombre específico por proyecto; prefijo `__Host-` únicamente cuando se cumplen rigurosamente sus tres requisitos; configuración explícita de `trust proxy` para terminación TLS en proxies; separación conceptual de HSTS.
- **Proveedor de identidad interno exclusivo (D-100):** Auth v1 opera únicamente con la identidad interna de Brixa; OAuth, OIDC, SSO y proveedores externos quedan fuera de alcance en v1, manteniendo desacoplado el diseño para extensiones futuras.
- **Protección CSRF multicapa (D-103):** middleware centralizado para operaciones mutables con cookies; validación estricta de `Origin` (o `Referer`); Fetch Metadata (`Sec-Fetch-Site`); cabecera personalizada obligatoria en mutaciones de API (`X-Requested-With`); CORS restrictivo; sin sincronizador de tokens adicional en la topología fullstack same-origin de v1; protección de endpoints `/login`, `/logout` y activación; métodos GET y HEAD estrictamente de solo lectura; distinción explícita frente a defensas XSS.
- **Frontend y navegación protegida (D-090):** React Router en modo declarativo cuando fullstack incluya Auth; estado de sesión centralizado con 4 estados; recuperación de sesión mediante consulta al backend sin almacenar credenciales en JavaScript; rutas protegidas para UX con autorización siempre en Express; integración compositiva con i18n, RBAC y futuros módulos; accesibilidad explícita obligatoria.
- **Hash de contraseñas con Argon2id (D-091, D-092, D-093, D-102):** `@node-rs/argon2` 2.2.2 en backends con Auth manteniendo `engines.node: "^24.0.0 || >=26.0.0"` inalterado y paridad JS/TS; parámetros base explícitos $m=19456\text{ KiB}, t=2, p=1$, salt de 16B y salida de 32B en formato PHC canónico Base64 sin padding con rehash transparente tras login válido; validación defensiva previa de PHC ($m \in [19456, 65536]\text{ KiB}, t \in [2,4], p \in [1,2]$, salt 16-32B, hash 32B, longitud $\le 512$B) rechazando sin invocar Argon2id ante anomalías; limitador de concurrencia de 2 operaciones simultáneas y cola máxima de 8 peticiones con rechazo 503 y `Retry-After: 5`; mitigación de enumeración por temporización mediante verificación simulada (*dummy hash*); política de entrada de 128 caracteres y 512 bytes UTF-8; rate limiting HTTP independiente (429).
- **Roles y privilegios de PostgreSQL RLS (D-094):** RLS obligatorio en multitenancy; SQLite excluido; separación estricta entre `app_exec` (sin superusuario, sin `BYPASSRLS`, sin propiedad de tablas protegidas, sin DDL/TRUNCATE, solo DML acotado) y `table_owner` (migraciones); credenciales independientes (`DATABASE_URL` y `MIGRATION_DATABASE_URL`); aprovisionamiento documentado; fallo explícito ante privilegios inadecuados sin desactivar jamás RLS.
- **Migraciones PostgreSQL RLS (D-104):** Drizzle Schema como fuente de verdad del modelo; directivas RLS, políticas y privilegios implementados como migraciones SQL personalizadas versionadas en `drizzle/` ejecutadas con `npm run db:migrate` bajo el rol `table_owner`.
- **Contexto organizacional transaccional y pooling (D-095, B-8):** organización activa validada por petición contra la BD comprobando concesión vigente (D-080); contexto fijado mediante `set_config('app.current_organization_id', ?, true)` con `is_local = true` en transacciones Drizzle (`tx`); **todas las operaciones sobre tablas organizacionales (incluidos SELECT y GET) se ejecutan dentro de transacciones explícitas** (en autocommit el contexto local no permanece disponible); una organización por transacción; propagación estrictamente explícita de `tx` sin `AsyncLocalStorage`; denegación por defecto (cero filas); operaciones globales desacopladas de las de tenant; agregaciones multiorganización legítimas mediante consultas autorizadas independientes; compatibilidad nativa con pooling por transacción; limitación documentada: RLS no sustituye la prevención de inyección SQL.
- **Políticas RLS, clasificación e integridad relacional (D-096):** clasificación explícita entre tablas globales y organizacionales; entidades organizacionales con `organization_id` obligatorio y `FORCE ROW LEVEL SECURITY`; políticas de lectura (`USING`) y escritura (`WITH CHECK`) restrictivas con `NULLIF(..., '')::uuid`; PK simples por defecto; FK compuestas con `organization_id` para aislar relaciones organizacionales; restricciones UNIQUE por organización; restricción de `TRUNCATE`, `COPY FROM`, vistas con `security_invoker = true` y `SECURITY DEFINER` acotado; extensibilidad modular sin desactivar RLS.
- **Auditoría de dos ámbitos con integridad transaccional (D-097, D-105):** taxonomía en dos tablas *append-only*: `audit_log_system` (global: autenticación, seguridad, administración de plataforma e intentos de acceso indebido) y `audit_log_org` (organizacional con `organization_id` y RLS forzado); PostgreSQL con privilegios efectivos separados de ejecución y migración y `app_exec` sin UPDATE ni DELETE, incluso sin multitenancy; SQLite con auditoría obligatoria y garantías limitadas pendientes de especificación y verificación, sin equivalencia de privilegios; mutaciones de negocio y auditoría persistidas atómicamente en la misma transacción; persistencia de denegaciones y anomalías de seguridad fuera de transacciones revertidas; correlación obligatoria por `requestId`; en proyectos sin multitenancy opera únicamente el ámbito global; limitación documentada frente a superusuarios.
- **Delegación administrativa y salvaguardas RBAC (D-106):** T-014-0 vinculaba la delegación a los permisos poseídos. Para aplicación prevalecen D-123 y D-124 sobre posesión operativa, automodificación y último administrador. Se mantiene la gestión organizacional sin abandono voluntario.
- **Aprovisionamiento administrado y activación segura de cuentas (D-107):** alta administrada con reutilización de identidades globales existentes y concesión directa de acceso; sin invitaciones obligatorias ni SMTP en el núcleo; cuentas nuevas en `pending_activation`; token criptográfico aleatorio de 32 bytes con caducidad y de un solo uso; almacén exclusivo de su hash SHA-256 en BD; enlace entregado de forma controlada al administrador para canal privado; enlace permite únicamente fijar contraseña inicial (Argon2id) sin otorgar sesión ni acceso a negocio; consumo y validación atómicos en una transacción; posibilidad de revocar y regenerar enlaces pendientes; prohibido registrar tokens en logs o errores; rate limiting y respuestas uniformes en activación; multitenancy: concesiones no utilizables hasta completar activación; duración configurable según D-107 (`ACTIVATION_TOKEN_EXPIRY_HOURS`).
- **Estrategia JavaScript/TypeScript: Híbrido versionado (D-098):** TypeScript como fuente de verdad para el código aplicativo y pruebas de plantillas, derivando automáticamente JavaScript mediante AST/Babel con formateo determinista y manteniendo los archivos derivados versionados en Git. Mantenimiento manual acotado a archivos estructuralmente divergentes (`package.json`, Dockerfiles, ESLint, Drizzle config, `tsconfig.json`). Disciplina estricta de `import type`. Verificación determinista en CI con `verify:sync`. Prerrequisito de implementación (T-023) antes de codificar Auth/RBAC.
- **Modelo integral de amenazas y contratos de arquitectura:** Consolidada la matriz de 15 amenazas mínimas y la especificación de contratos en `SECURITY.md` §14 y §15.
- **Pendientes técnicos transferidos a implementación:**
  - Verificación empírica de compatibilidad de sintaxis de políticas RLS en Drizzle Kit 0.31.x sobre PostgreSQL 17 real (asignada a T-014c).
  - Verificación de la caducidad de los tokens conforme a D-107 y pruebas de saturación Argon2id (asignadas a T-014a).
  - Implementación del derivador AST y comando `verify:sync` (asignada a T-023).

**Áreas afectadas:** Documentación arquitectónica (`SECURITY.md`, `DECISIONS.md`, `TASKS_POST_MVP.md`). Ningún archivo de código ni plantilla modificado.

**Criterios de aceptación satisfechos:**
- Todas las preguntas técnicas y decisiones estructurales (A-1, A-2, B-1 a B-8, más la activación inicial de cuentas) tienen respuesta formalizada y aprobada en `DECISIONS.md` (D-080 a D-107).
- La taxonomía de tablas (globales y organizacionales) y los esquemas de auditoría de dos ámbitos están formalizados.
- La matriz completa de 15 amenazas cuenta con escenario, activo, impacto, controles aprobados, verificaciones, riesgo residual y estado en `SECURITY.md` §14.
- Los contratos de arquitectura, límites de confianza y taxonomía de capacidades están detallados en `SECURITY.md` §15.
- La tarea se cierra como completada en su alcance de diseño documental, sin anticipar código ni pruebas técnicas no ejecutadas.

---

### T-017a — Composición de overlays: backend

**Estado:** COMPLETADA (2026-11-15)
**Aprobación:** Aprobado (D-069, D-077, D-078).
**Dependencias:** Fase 1 completada (D-069). Fase 2 completada (D-077, D-078).

**Objetivo:** permitir que varias capacidades modifiquen los mismos archivos sin pisarse, con el mecanismo más simple que funcione. No es un sistema universal.

**Alcance y estado por archivo:**

| Archivo | Estrategia | Estado a 2026-11-15 |
|---|---|---|
| `app` e `index` | Puntos de inserción (`imports`, `routes`, `startup`) con orden por punto de código UTF-16 | **COMPLETADO (Fase 1, D-069)** en `src/generator/insertions.ts` y plantillas backend |
| `package.json` | Fusión determinista con detección de conflicto por igualdad profunda (`mergeSection`) | **COMPLETADO (Fase 1, D-069, D-077)** en `src/generator/generate.ts` |
| `tsconfig` | Declaración de `resolveJsonModule: true` en plantilla base y eliminación del archivo en overlay | **COMPLETADO (D-077)** en `src/templates/backend-express-ts/tsconfig.json` |
| `openapi.json` | Combinación de rutas y componentes con detección de colisiones | PENDIENTE (actualmente solo aportado por `api-docs`; diferido a T-014a/b cuando múltiples capacidades aporten rutas) |
| `compose.yaml` | Inserción explícita de variables de entorno mediante `# @@INSERT:api-docs-env@@` y limpieza | **COMPLETADO (D-077)** en `src/templates/docker/` y `generate.ts` |
| `.env.example` | Fusión determinista e idempotente por nombre de variable con detección de colisiones | **COMPLETADO (D-078)** (`parseEnvAssignments` y `mergeEnvExample`) |

**Áreas afectadas:** **[L]** plantillas backend (`src/templates/backend-express-ts`, `backend-express-js`) y sus `app`/`index`; overlay `api-docs` (ts y js) con `_fragments/` y `docs/openapi.json`; overlay `docker` (`compose.*.yaml`); `.env.example` de las plantillas backend; `src/generator/generate.test.ts`. **[I]** `src/generator/generate.ts`, `src/generator/insertions.ts`, `scripts/verify-generated.js`, `src/verified-variants.ts`.

**Criterios de aceptación satisfechos:**
- Orden determinista: la misma entrada produce la misma salida, byte a byte (orden por `compareCodePoints`).
- Un punto de inserción sin contribuyente se elimina sin dejar rastro.
- Un marcador sin resolver o desconocido en la salida hace fallar el generador.
- Una contribución duplicada o colisión en `package.json` o `.env.example` produce un error que nombra a los contribuyentes.
- El overlay `api-docs` deja de reemplazar `app`, `index` y `tsconfig.json`.
- Fusión idempotente de `.env.example` que preserva comentarios y formato.
- Inserción en Compose falla con ruido si falta el marcador.
- Verificación: 140 pruebas en verde (`npm test`), `typecheck`, `lint`, `format:check`, `build` y `verify:generated` completo superados.

**Riesgos y limitaciones:** el orden determinista por nombre de contribuyente es arbitrario; cuando un overlay dependa de otro se requerirá orden explícito. La combinación estructural de múltiples documentos OpenAPI queda pendiente para cuando Auth o RBAC añadan rutas documentadas.

---

### T-017a-ui — Composición de overlays: frontend

**Estado:** COMPLETADA (2026-11-15)
**Aprobación:** Aprobado (D-079).
**Dependencias:** T-017a.

**Objetivo:** que las capacidades opcionales convivan con i18n y con el proxy de la aplicación completa sin reemplazar archivos de plantilla base ni duplicar componentes.

**Alcance:**
- Composición de `main.{jsx,tsx}`: punto de inserción `// @@INSERT:imports@@` en la plantilla base; el overlay `i18n` inyecta la inicialización de i18n sin sustituir el archivo completo.
- Composición de `App.{jsx,tsx}`: extracción del contenido dependiente de idioma y del selector al hook `useAppContent.{jsx,tsx}`. La base proporciona valores por defecto y selector nulo; `i18n` proporciona la integración reactiva con `useTranslation` y `Trans`. `App` permanece como fuente única de verdad sin duplicaciones.
- Composición de `vite.config.{js,ts}`: declaración de marcadores `imports` y `config`. En modalidad fullstack se compone el proxy mediante `applyFullstackViteProxy`; en frontend independiente los marcadores se limpian mediante `cleanupUnresolvedFrontendInsertionPoints`.
- Auditoría de overlays: completada, sin sobrescrituras silenciosas de archivos compartidos.

**Áreas afectadas:** **[L]** `src/templates/frontend-react-ts` y `frontend-react-js` (`App`, `main`, `useAppContent`, `vite.config`), `src/templates/i18n/{ts,js}` (`useAppContent`, eliminados `App` y `main`), `src/templates/fullstack/` (eliminados `vite.config.{js,ts}`). **[I]** `src/generator/generate.ts`, `src/generator/insertions.ts`, `src/generator/generate.test.ts`.

**Criterios de aceptación satisfechos:**
- Ausencia de marcadores sin resolver en `main` y `vite.config` en variantes con y sin i18n / fullstack.
- Variantes con i18n pasan `check:i18n`, renderizado SSR bilingüe (inglés/español con `scripts/verify-i18n-v2.js`) y `verify:generated`.
- Pruebas unitarias de composición frontend añadidas a `generate.test.ts`.
- Pruebas negativas: marcadores no declarados en frontend lanzan error explícito.

**Nota sobre Router:** la selección y configuración de un router para vistas de autenticación se abordará en `T-014a-ui` cuando se requieran rutas de interfaz adicionales.

---

### T-017b — Seguridad base y Zod

**Estado:** COMPLETADA (2026-11-17; todas las protecciones base implementadas y verificadas con D-070, D-071, D-073, D-074, D-075 y T-022/D-076; `trust proxy` y rate limiting específico de autenticación transferidos a T-014a)
**Aprobación:** Aprobado (alcance). D-070, D-071, D-073, D-074 y D-075 confirmadas.
**Dependencias:** T-017a (Fase 1 backend completada).

**Objetivo:** que todo backend generado tenga configuración validada, validación reutilizable de entradas, errores uniformes y las protecciones mínimas por defecto.

**Alcance y estado:**
- **Zod 4.6.7 y configuración [COMPLETADO - D-070, commit `702f477`]:** Zod fijado en versión exacta como dependencia obligatoria en backend ts y js. Validación descentralizada de configuración al arrancar (`src/config.{ts,js}` y `src/docs/validate-env.{ts,js}`) con `parseConfig` puro. Mensajes de error claros sin imprimir valores sensibles. `portSchema` (entero 0..65535, vacío no es 0), `strictBooleanSchema` (no usa `z.coerce.boolean`).
- **Validación de entradas y propiedades desconocidas [COMPLETADO - D-070, D-071, commits `702f477`, `2bd09b9`]:** Convención documentada y probada con `parseInput`: `body` y `params` se validan con `z.strictObject` (rechaza desconocidas); `query` descarta propiedades desconocidas (`z.object`). No se genera middleware validador automático ni esquemas vacíos: validación explícita en handler.
- **Contrato uniforme de errores [COMPLETADO - D-071, commit `2bd09b9`]:** Módulo `src/errors.{ts,js}`. Clase `ValidationError` propia (solo `path` y `code`, sin `cause`) que responde exclusivamente 400. Estados 400, 401, 403, 404 y 413 conservan código con texto fijo; resto 500 genérico sin filtrar `err.message` ni pilas. `notFoundHandler` devuelve 404 en JSON para rutas no registradas. `res.headersSent` delega a `next(err)`.
- **Redacción centralizada [COMPLETADO - D-067, D-071, D-073, D-076/T-022, commits `1b6f7ad`, `2bd09b9`, `4295376`, `fc19490`]:** Módulo central `src/redact.{ts,js}` aplicado en migradores y en el manejador global (`console.error(redact(inspect(err, { depth: 5 })))`). Ampliado para cubrir `Authorization`, `Proxy-Authorization`, Bearer, `Cookie`/`Set-Cookie`, `password`, tokens y secretos comunes. Aplicado también en arranque y cierre (`src/index.{ts,js}`). Límite de cuerpo `express.json({ limit: "100kb" })`. Mitigación de ReDoS verificada en T-022 (D-076).
- **Cabeceras de seguridad (Helmet) [COMPLETADO - D-074, commit `4295376`]:** Helmet 8.3.0 con CSP estricta (`default-src 'none'`) en todas las rutas del backend; CSP específica con `style-src 'unsafe-inline'` solo en `/docs` (Swagger UI). HSTS desactivado a propósito. `cors 2.8.6` con validación Zod de `CORS_ALLOWED_ORIGINS`; desactivado por defecto; sin `*` ni `null`. `x-powered-by` desactivado.
- **Cabeceras de seguridad (Nginx/SPA) [COMPLETADO - D-075, commit `4295376`]:** `server_tokens off`, CSP sin `unsafe-inline`/`unsafe-eval`, `X-Frame-Options DENY`, `X-Content-Type-Options nosniff`, `Referrer-Policy no-referrer` en `location /`. Solo con Docker. `location /api/` sin `add_header`.
- **`trust proxy` [DIFERIDO A T-014a]:** En la plantilla base Express opera de forma segura con `trust proxy: false` por defecto para prevenir IP spoofing sin consumidores de IP ni protocolo en v1 base. Su parametrización y evaluación en topologías con terminación TLS se formaliza como prerrequisito de las cookies de sesión y rate limiting en T-014a (D-089, D-099).
- **Protección general de la API / rate limiting [DIFERIDO A T-014a]:** La plantilla base solo expone `/health` y no requiere contadores globales en memoria ni dependencias adicionales. El rate limiting específico de autenticación, activación y registro se implementará en T-014a conforme a D-086, D-093, D-102 y D-107.

**Áreas afectadas:** **[L]** `src/templates/backend-express-{ts,js}` (`src/app`, `src/index`, `src/config`, `src/errors`, `src/redact`, `tests/config.test`, `tests/cors.test`, `tests/errors.test`, `tests/health.test`, `package.json`), overlay `api-docs` (`swagger.{ts,js}`, `docs.test.{ts,js}`), `src/templates/docker/fullstack/frontend/nginx.conf`, `src/generator/generate.test.ts`.

**Criterios de aceptación comprobados:**
- Una variable ausente o mal formada impide arrancar con mensaje claro sin valores.
- Errores 400 uniformes mediante `ValidationError` en `parseInput`.
- Errores 401, 403, 404, 413 conservan código; ningún error interno devuelve trazas ni mensaje original.
- 404 JSON para rutas no encontradas.
- No existen archivos de esquema vacíos ni dependencias sin uso.
- CSP estricta en `/api/health`; CSP específica en `/docs`. Una sola cabecera por ruta (sin duplicación).
- CORS rechaza `*` y `null`; CORS inactivo por defecto.
- `express.json` rechaza cuerpos superiores a 100 KB con 413 en contrato uniforme.

**Pruebas positivas y negativas:** Batería completa de pruebas unitarias en `tests/config.test.{ts,js}`, `tests/errors.test.{ts,js}`, `tests/cors.test.{ts,js}` y `tests/health.test.{ts,js}` en verde. Tests del generador (`generate.test.ts`) verifican contexto de cabeceras en Nginx.

**Riesgos y limitaciones:** Riesgo de ReDoS en `redact` resuelto en T-022 (D-076). `ValidationError` y `parseInput` quedan provistos y verificados para consumo de futuras rutas de negocio (en plantilla base solo existe `/health`). Cabeceras de la SPA solo disponibles con Docker. `trust proxy` y rate limiting de autenticación quedan transferidos a T-014a para su integración con transporte de cookies y endpoints protegidos.

---

### T-013e — Controles negativos repetibles de i18n

**Estado:** PENDIENTE.

**Origen:** [D-052](DECISIONS.md#d-052--internacionalización-opcional-con-i18next). N1–N7 se ejecutaron una vez en T-013c y quedaron fuera del cierre con alcance reducido de T-013d.

**Alcance:** incorporar N1–N7 a `verify:generated` para frontend TypeScript y fullstack JavaScript con SQLite. Esta tarea queda fuera de T-018 y de los prerrequisitos de T-014a.

**Criterios de aceptación:**

- Ejecutar N1–N7 de forma repetible y registrar el resultado por control y variante.
- Demostrar que retirar o alterar la protección correspondiente hace fallar la aserción esperada de cada control.
- Reportar mutaciones ausentes, duplicadas y errores de infraestructura como errores e impedir que cuenten como detecciones válidas.

### T-018 — Infraestructura de verificación avanzada

**Estado:** IMPLEMENTACIÓN E INTEGRACIÓN COMPLETADAS. La validación conjunta de T-018 + T-023 está COMPLETADA. CI normal y CI Full con SV-5 (fullstack JS + PostgreSQL y Docker) aprobados según confirmación del desarrollador.

**Revisión de integración (2026-11-19):** se corrige SV-5 para conservar Docker en fullstack JS + PostgreSQL, como exige §6.3. La regresión comprueba la configuración exacta, tres verificaciones Docker en la orquestación simulada y su representación en el informe JS/TS (JS aprobado, TS no declarado para esa configuración). Tipos, ESLint, Prettier y pruebas focalizadas aprobados. Las verificaciones integrales locales comunicadas por el responsable preceden a esta corrección; no acreditan su ejecución real con Docker. El responsable confirma que la CI normal de main está verde. El desarrollador confirma que la ejecución CI Full posterior a la corrección cubrió SV-5 con Docker y PostgreSQL y finalizó exitosamente. No se dispone aquí de un informe o identificador de ejecución local. Las notas de CI pendiente anteriores son historial; esta revisión define el estado vigente.
**Aprobación:** Aprobado (alcance).
**Dependencias:** T-017b, INV-06.

**Objetivo:** disponer del arnés de seguridad **antes** de las capacidades, para que cada una llegue con sus controles negativos.

**Alcance:**
- Scripts `verify:generated` (se mantiene), `verify:security` y `verify:all`.
- Motor de mutaciones en el arnés de Brixa sobre copias temporales. Cada mutación comprueba que se aplicó exactamente una vez; si no, el arnés falla.
- Dos listas de variantes verificadas (generación y seguridad), con la lógica de EXPERIMENTAL de D-053.
- Separación, en el proyecto generado, entre las pruebas rápidas y las que requieren base de datos. Nombres de scripts: según INV-06.
- Jobs de CI correspondientes.
- Piloto del motor sobre los controles de T-017b (contrato de errores, cabeceras, CORS). Las variantes de la sección 6.3 se incorporan con cada capacidad.
- Clasificación de resultados de mutación (reportada en INV-06): solo cuenta como eliminada la mutación que hace fallar la aserción esperada; un error de sintaxis, de importación o un tiempo agotado es un error de infraestructura que bloquea, y una mutación que no se aplica exactamente una vez es un error del motor. Ejecución en serie o con un máximo de dos procesos.
- Informe de cobertura por pares de `src/verified-variants.ts` como control automático (resultado de T-020, prueba 6), distinguiendo combinaciones válidas, variantes declaradas, variantes ejecutadas y pares cubiertos.
- Alinear la imagen de PostgreSQL del arnés (`postgres:17-alpine`) con la que generan las plantillas (`postgres:17.4-alpine`) o documentar la diferencia (P-015).
- Instalaciones independientes y caché compartida de npm (D-062); sin symlinks.

**Deuda relacionada:** D-052 asigna N1–N7 a T-013e, fuera del alcance de T-018.

**Áreas afectadas:** **[I]** `scripts/verify-generated.js`, `src/verified-variants.ts` y su test; **[L]** `package.json` del CLI (scripts); `.github/workflows/ci.yml`. Archivos incorporados en `fe41218`: `scripts/mutation-engine.js`, `scripts/mutation-engine.test.js`, `scripts/security-mutations.js` y `scripts/verify-security.js`.

**Criterios de aceptación:**
- Una mutación deliberada hace fallar `verify:security`; una mutación que no se aplica o se aplica dos veces también falla el arnés.
- El piloto cubre al menos una variante backend TypeScript, una backend JavaScript y una fullstack.
- La CI ejecuta lo que corresponde a cada tipo de cambio, y una publicación exige `verify:all`.
- Las mutaciones no aparecen en ningún proyecto generado.

**Pruebas positivas:** línea base sin mutación pasa. **Pruebas negativas:** mutación sin efecto, mutación doble y mutación cuyo texto desapareció de la plantilla.
**Verificaciones:** batería local, `verify:generated` completo y `verify:security` piloto.

**Historial de implementación a 2026-11-17 (incidentes superados):**
Las referencias a correcciones sin commit, CI pendiente y auditoría bloqueada en este apartado describen exclusivamente aquella ejecución. El estado vigente figura en la revisión final de aceptación.
- **Historial confirmado:** `f5f4a23` incorporó a `verify:generated` límites por comando, medición de tiempos y ajustes de cierre de procesos/servidores; `a9ab244` añadió particiones Windows A/B con pruebas de partición y separó instalación (`--no-audit`) de auditoría explícita (`npm audit --audit-level=moderate`). Se conserva el control estricto; `--no-audit` durante la instalación no lo sustituye. `fe41218a35e7a97be8f2cb8f7f82069d37bfb634` incorporó el piloto de T-018.
- **Validación local registrada en esta sesión (Linux, Node 24.22.1):** 41 pruebas del motor y 201 pruebas generales aprobadas; lint, formato, tipos, build y `git diff --check` satisfactorios. Una ejecución de `verify:security` completó las tres líneas base (46/46 tests cada una) y las nueve mutaciones en 46,78 s: `http-500-contract`, `cors-origin-null` y `helmet-csp-header` detectadas por la aserción prevista en `backend+ts`, `backend+js` y el backend de `fullstack+ts`. Son resultados locales, no evidencia de una matriz CI completa.
- **Garantías verificadas localmente:** clasificación estructurada de Vitest; rechazo de causas adicionales, reportes inválidos, señales y timeouts; respaldo antes de escribir, reemplazo mediante temporal y restauración byte a byte; fallos de escritura/restauración clasificados como infraestructura. Control con mutación sin efecto: salida 1. Temporales del piloto eliminados. El patrón CSP se ajustó al mensaje escapado de Vitest sin modificar las pruebas generadas. El antiguo fallo de línea base de un test no se reprodujo ni conserva reporte suficiente para atribuirle una causa.
- **Windows, evidencia de CI reportada:** en la [ejecución 44135365877](https://github.com/acjoell/brixa/actions/runs/44135365877), los cuatro jobs Windows (Node 24/26, A/B) fallaron en `mutation-engine.test.js:278`: se esperaba `SPAWN_ERROR` y se obtuvo `UNPARSEABLE_REPORT`. Con `shell: true`, un comando inexistente falla dentro de un shell que sí arrancó. La corrección local usa Node con un directorio de trabajo inexistente y exige `ENOENT`, provocando un error real de creación de proceso sin mezclar categorías. El test afectado, la suite del motor, las 201 pruebas, lint y formato pasaron después de la corrección; esta permanece sin commit y no está confirmada en Windows CI.
- **Ubuntu, evidencia reportada y reproducción mínima:** los jobs Node 24 (`134223305256`) y Node 26 (`134223305779`) de esa ejecución fallaron en `verify:generated`, primera variante `frontend+ts`, al ejecutar `npm audit --audit-level=moderate`. No se recuperaron sus logs directamente en esta sesión (`gh` no disponible y consulta web sin acceso a logs). La auditoría JSON de un único frontend TS temporal reprodujo exit 1 y 11 paquetes con severidad alta por el advisory siguiente; su build independiente pasó. No se volvió a ejecutar `verify:generated` completo y no hay evidencia nueva que declare verde la matriz actual. El paso `verify:security` de Ubuntu/Node 24 está después de `verify:generated`: el fallo previo impide acreditar ese piloto en CI.

**Bloqueo externo de auditoría (histórico del 2026-11-17; superado según revalidación de T-023):**
- [GHSA-fc5q-39xc-vjpf / CVE-2026-112366](https://github.com/advisories/GHSA-fc5q-39xc-vjpf): ReDoS por patrones extglob repetidos controlados por un atacante. El advisory oficial consultado afecta `picomatch <=4.0.7` y declara que no hay versiones corregidas. npm solo publicaba versiones hasta `4.0.7`; no se confirmó parche oficial para este aviso. Esta conclusión está fechada, no garantiza el estado futuro del registro.
- La reproducción instaló `picomatch@4.0.7`, compartido por `vite@8.3.6`, `tinyglobby@0.2.17` y `fdir@6.5.0`; `typescript-eslint@8.72.1` llega por `typescript-estree → tinyglobby`. Fullstack reutiliza la plantilla frontend. Los 11 hallazgos son paquetes afectados transitivamente por un mismo advisory, no once vulnerabilidades independientes. El tooling del propio Brixa también está afectado mediante Vitest/Vite y typescript-eslint.
- Exposición demostrada: componente vulnerable instalado en dependencias de desarrollo usadas en lint/build/tests. No se identificó una ruta en las plantillas que entregue patrones glob de usuarios no confiables a picomatch; no se demostró explotación. Sigue existiendo riesgo potencial al procesar código/configuraciones no confiables. La auditoría productiva del frontend temporal (`--omit=dev`, solo diagnóstico) dio cero hallazgos, no se encontró el componente en el bundle inspeccionado y Docker fullstack copia solo `dist/` a Nginx. Esto no demuestra riesgo cero ni sustituye la auditoría completa.
- Actualizaciones consultadas: Vite `8.3.8` conserva `picomatch ^4.0.7` y typescript-eslint `8.73.0` conserva tinyglobby. No se verificó una actualización compatible que elimine la cadena ni se adoptaron downgrades, forks u overrides. El fallo corresponde a una dependencia externa y al funcionamiento esperado de la auditoría estricta; por sí mismo no demuestra que las pruebas funcionales de Brixa estén corruptas.
- Se mantiene la política vigente (D-065/D-066): sin excepciones, bypasses, `audit fix --force` ni sustitución del control completo por `--omit=dev`. Las posibles mitigaciones de exposición y una eventual aceptación temporal de riesgo fueron propuestas, no implementadas ni autorizadas; el bloqueo de auditoría permanecía en aquella ejecución.

**Revalidación tras integrar main/T-023 (2026-11-19, Linux Node 24.22.1):**
- Resolución del manifest por unión de scripts: conserva `verify:security` y `verify:all`, los modos funcional/auditoría y `derive:js`/`check:sync`/`verify:sync`. Dependencias y lockfile de T-023 conservados; metadatos raíz del lockfile y referencias locales/de scripts comprobados. CI conserva sincronización, auditorías estrictas portable/full y el piloto Ubuntu Node 24. No se rebajan controles ni se cambian dependencias.
- `npm run verify:security`: código 0 en 37,65 s; líneas base 46/46 en backend TS, backend JS y backend de fullstack TS. Las nueve mutaciones (HTTP 500, Origin null y CSP en cada variante) detectadas por la aserción esperada; auditoría estricta de cada backend, lint y build/typecheck TS correctos. Temporales eliminados por el arnés.
- 100/100 pruebas focalizadas en siete archivos: motor de mutaciones (41), modos, particiones, derivador PostgreSQL/React/inventario y variantes verificadas. Incluyen patrones ausentes/duplicados, supervivencia, fallos ajenos, reportes inválidos, restauración y creación de proceso con cwd inexistente (`ENOENT` → `SPAWN_ERROR`). La corrección Windows ya está versionada en la rama; esta ejecución Linux no acredita Windows.
- Tipos, lint, formato, build de Brixa y `verify:sync` correctos. No se ejecutaron la suite general, `verify:generated`, `verify:all`, matrices completas ni Docker. La retirada del advisory y el CI verde de T-023 constan en su informe y fueron confirmados por el responsable; no equivalen al CI de este merge.

**Matriz de aceptación revisada (fuentes originales en Alcance, Criterios de aceptación y §6.3):**
| Criterio | Evidencia / pendiente |
|---|---|
| Mutación detectada, sobreviviente, ausente y doble | Piloto 9/9 y controles negativos del motor aprobados |
| Backend TS, backend JS y fullstack | Tres líneas base y tres mutaciones por variante aprobadas |
| CI por tipo de cambio y publicación con `verify:all` | Responsable confirma workflow completo verde, incluidos Windows Node 24/26 A/B y Verify Generated Full Scope con Docker/PostgreSQL. `verify:all` local pasó. D-065 exige `verify:all` antes de publicar; no hay workflow de publicación que automatice esa exigencia |
| Mutaciones fuera del proyecto generado | Catálogo/motor en `scripts/` de Brixa; el piloto solo modifica copias temporales y restaura originales |
| Scripts, listas y clasificación (Alcance y D-065) | `package.json` enlaza ambas baterías mediante `verify:all`. `src/verified-variants.ts` contiene ambas listas. `mutation-engine.test.js` comprueba clasificación estricta, restauración y coincidencia del piloto con la lista de seguridad. 41/41 aprobadas |
| Ejecución en serie e instalaciones independientes (Alcance y D-062) | `verify-security.js` recorre variantes y mutaciones en serie, instala en temporales independientes y elimina cada directorio en `finally`. CI configura caché npm compartida |
| Mutaciones con BD y proyecciones (§6.3) | Implementadas las siete proyecciones conservando modalidad, lenguaje, BD y Docker. Se mantienen los tres controles HTTP 500/CORS/CSP del piloto. `verify-security.js` reutiliza las verificaciones de BD y Docker sobre el proyecto temporal y evita reinstalar su backend. Pruebas de orquestación con procesos simulados comprueban 10 variantes, 30 mutaciones previstas y limpieza en éxito/fallo. Ejecución real pendiente |
| Separación de pruebas con BD | Implementados `test:unit` (excluye `tests/db.test.*`) y `test:db` (solo conexión) en los manifests correspondientes. `npm test` conserva ambos grupos. El arnés integral ejecuta ambos scripts con la URL de BD apropiada. Generación focalizada PostgreSQL/SQLite JS/TS y selección real de archivos con Vitest aprobadas sin instalaciones |
| Cobertura por pares automática | `verification-report.js` calcula 76 combinaciones y 76 pares válidos, 73 pares declarados y los tres huecos de D-053. Ambos arneses emiten tabla JS/TS y JSON con selección, ejecución, resultado, parejas incompletas/fallidas y diferencias de estado. Pruebas focalizadas verifican que el fallo interrumpe y se informa de variantes pendientes. El modo funcional/auditoría queda explícito. La falta de infraestructura obligatoria produce fallo global |
| PostgreSQL del arnés y plantillas | Diferencia documentada como permite P-015: arnés `postgres:17-alpine`, plantillas `postgres:17.4-alpine` |

**Validación focalizada del incremento residual:** 42 pruebas aprobadas en cinco archivos (`security-residuals.test.js`, `security-projections.test.js`, `verify-modes.test.js`, `verify-partitions.test.js` y `verified-variants.test.ts`). Incluyen generación temporal de cuatro combinaciones PostgreSQL/SQLite JS/TS sin instalar dependencias, selección real de tests con Vitest, reporte ante fallo o infraestructura ausente y orquestación simulada de las diez variantes. Tipos, ESLint y Prettier correctos. Los nombres `test:unit`/`test:db` se adoptan como elección local porque el informe original INV-06 no está disponible. Los resultados anteriores de 9/9 y CI verde corresponden al piloto, y la validación real de las nuevas proyecciones sigue pendiente.

**Cierre administrativo T-018 + T-023:** T-023 está COMPLETADA. T-018 está IMPLEMENTADA e INTEGRADA en main. La CI normal de main fue aprobada según el responsable. Queda completo el resultado del workflow full que ejecuta SV-5 con Docker y PostgreSQL. Se puede avanzar a T-014a sin reabrir T-018 por asuntos administrativos. T-013e permanece PENDIENTE e independiente, sin bloquear T-014a.

**Pendiente de validación:**
1. Incorporar las proyecciones acreditadas a `VERIFIED_SECURITY_VARIANTS` conforme a D-053 y D-065.
2. La activación gradual se implementa quitando únicamente las capacidades aún inexistentes de SV-1 a SV-7. `VERIFY_SCOPE=portable` selecciona cinco variantes (piloto y dos proyecciones SQLite sin Docker), y `full` selecciona diez (piloto y siete proyecciones). Las mutaciones RLS corresponden a la futura implementación de T-014c.
3. Tras completar el alcance pendiente, ejecutar las verificaciones pertinentes y actualizar la matriz. La validación integral local y CI remota del piloto ya están confirmadas por el responsable.
4. T-023 permanece COMPLETADA. T-018 está COMPLETADA, con validación conjunta T-018 + T-023 completada según confirmación del desarrollador.

**Revisión final de aceptación (2026-11-19; evidencia comunicada por el responsable):** `npm test`, `verify:sync` y `VERIFY_SCOPE=full npm run verify:all` aprobaron localmente; CI está verde, incluido Windows Node 26 Group A tras corregir la prueba de timeout, y la verificación Full Scope con Docker/PostgreSQL; auditoría de dependencias satisfactoria; nueve mutaciones detectadas y 41/41 pruebas del motor aprobadas. No se repitieron estas ejecuciones durante la revisión documental. Esta evidencia cierra los pendientes de integración/CI y el incidente Windows, pero deja pendientes los requisitos y decisiones de alcance detallados en la matriz; por tanto, la validación full de SV-5 queda aprobada según confirmación del desarrollador.

**Riesgos:** mutaciones frágiles frente a cambios de plantilla; coste de minutos de CI. Advertencia DEP0190 en Windows (`shell: true` con argumentos en `execFileSync`): deuda técnica del arnés (`scripts/verify-generated.js` y `scripts/verify-i18n.js`), a evaluar durante el mantenimiento de la infraestructura de verificación sin alterar el comportamiento de las plantillas generadas ni refactorizar el manejo de procesos en esta etapa.

**Reconciliación final tras `b1e61aa6f910929271419ecae9232ffe99a47022`:** el responsable confirma CI completamente verde en Windows Node 24/26 A/B, Linux y macOS después de publicar la corrección. El fallo de los cuatro jobs Windows de `44565892050` sobre `80082ed` queda como antecedente resuelto. La prueba usa un archivo `.cjs`, `process.execPath` y `shell: false`, observa el cierre y el marcador persistente y exige `timedOut=true`, `TIMEOUT` y PID terminado. La opción `shell` conserva su valor predeterminado anterior. Caso focalizado, 41/41 pruebas y controles estáticos locales aprobados. Se incorpora la confirmación del responsable como evidencia remota, sin atribuirle un identificador de ejecución verde no facilitado. El cierre sigue pendiente de la separación de pruebas con BD, el informe automático por pares y las decisiones de alcance indicadas arriba.

---

### T-014a — Autenticación seleccionable

**Estado:** COMPLETADA (backend y generador; ①–⑤, CLI público y verificación final acreditados).
**Aprobación:** Aprobado (núcleo común; cookies en fullstack y selección en backend sin mezcla simultánea, D-089; hash de contraseñas resuelto por D-091 a D-093). Parámetros temporales de sesión resueltos por D-101. Cambio de contraseña, recuperación privilegiada y protección contra abuso aprobados en D-108 a D-110.
**Dependencias:** T-014-0, T-017b, T-018 y T-023 (derivador y verify:sync en verde antes de implementar plantillas de Auth en ambas variantes). Decisiones de diseño consolidadas en D-080 a D-098. La composición de backend base requerida (`app`, `index`, `package.json`) ya está disponible y verificada (D-069, D-077, D-078).

**Objetivo:** cuentas y credenciales funcionales y verificadas, con una modalidad elegida por proyecto.

**Opciones en el CLI:** **A.** Sesiones mediante cookies (exclusiva para aplicación completa / fullstack; seleccionable en backend independiente). **B.** Autenticación mediante tokens Bearer (exclusivamente para backend independiente). Sin mezcla simultánea de transportes (D-089).

**Alcance común:**
- Núcleo de identidad y gestión de cuentas compartido; sin duplicar tablas de usuarios ni la lógica de cuentas.
- Sesiones opacas generadas con 32 bytes criptográficamente aleatorios y hashes SHA-256 en base de datos como único modelo de v1, sin JWT (D-087). Validación y revocación en servidor; token sin identidad, roles ni organización; núcleo común para cookies y Bearer.
- Hash de contraseñas: **resuelto por D-091 a D-093 (P-009)** tras INV-01 e INV-07. Argon2id mediante `@node-rs/argon2` versión exacta `2.2.2` en backends generados con Auth; `engines.node: "^24.0.0 || >=26.0.0"` inalterado sin alternativas en `node:crypto`, bcrypt ni scrypt y con paridad JS/TS (D-091); parámetros explícitos `m=19456 KiB, t=2, p=1, outputLen=32`, salt aleatorio de 16 bytes, formato PHC canónico en Base64 convencional sin padding (no Base64URL) y rehash tras login válido (D-092); y controles de seguridad obligatorios: asincronía estricta en HTTP, validación defensiva previa de parámetros PHC para evitar DoS por memoria/CPU, verificación simulada (dummy) contra enumeración por tiempo, limitador de concurrencia acotado independiente del rate limiting, y política de entrada de 128 caracteres / 512 bytes UTF-8 (D-093). D-102 concreta los límites defensivos y la cola. La evidencia de memoria restringida y de instalación sin opcionales se registra abajo.
- Ciclo de vida de sesión con expiración deslizante por inactividad (30 min por defecto) y límite absoluto e improrrogable (12 h desde creación); revocación efectiva inmediata; actualización diferida de actividad en BD con umbral de 60 segundos; sin rotación periódica en v1 (D-088, D-101).
- Cookies de sesión con configuración estricta: `HttpOnly`, `Secure` (obligatorio en producción; excepción explícita con aviso visible únicamente en `NODE_ENV=development` sobre localhost), `SameSite=Lax`, `Path=/`, sin `Domain`, prefijo `__Host-` únicamente si cumple requisitos acumulativos, y nombre específico por proyecto (D-089, D-099).
- Proveedor de identidad interno exclusivo en v1 (D-100).
- Protección CSRF obligatoria en operaciones mutables autenticadas por cookies mediante middleware centralizado, validación de `Origin`/`Referer`, Fetch Metadata y cabecera personalizada de API (`X-Requested-With`), sin sincronizador en topología same-origin (D-089, D-103).
- Bearer mediante cabecera estándar `Authorization: Bearer <token>` (D-089).
- Cambio autenticado de contraseña y recuperación privilegiada del administrador inicial (D-108 y D-109).
- Protección persistente contra abuso en el inicio de sesión, con límites por identificador e IP y respuestas 429 independientes de la saturación Argon2id (D-110).
- Mensajes de error que no revelan si una cuenta existe.
- Aprovisionamiento administrado y activación segura de cuentas: token criptográfico de un solo uso según D-107, con historial persistente de digests y como máximo un token abierto por usuario; enlace entregado al administrador sin SMTP obligatorio; consumo atómico para contraseña inicial; sin contraseñas predeterminadas.
- Bootstrap seguro del primer administrador mediante comando de consola local idempotente (D-085).
- Protección de la documentación de API cuando está activa.

**Fuera de alcance:** JWT en v1 (D-087), Bearer en fullstack en v1 (D-089), access+refresh rotativo en v1 (D-088), cookies cross-site en v1 (D-089), registro público en proyectos con multitenancy (excluido terminantemente por D-086; admisible como opción en Auth sin multitenancy con registro administrado como predeterminado tras consolidar el núcleo), creación pública de organizaciones (D-086), recuperación autónoma de contraseña, MFA y métodos alternativos como OAuth/OIDC, OTP y passkeys (D-111).

**Matriz de compatibilidad (modalidad × backend/fullstack × cliente):** definida según D-089 (fullstack exclusivo cookies; backend independiente con cookies o Bearer sin mezcla simultánea).

**Áreas afectadas:** **[I]** pregunta y validación del CLI (`src/prompts/questions.ts`, `src/validation/options.ts`, `src/types.ts`), generador, `src/verified-variants.ts`, arnés. **[L]** plantillas backend, overlays de base de datos (cuatro archivos de esquema por tabla: dos motores por dos lenguajes). Rutas nuevas: por determinar.

**Orden de implementación propuesto para la etapa ⑤:**

1. ⑤-A1 — Servicio interno de login.
2. ⑤-A2 — Logout y validación de sesiones.
3. ⑤-B1 — Cambio autenticado de contraseña.
4. ⑤-B2 — Recuperación privilegiada del administrador.
5. ⑤-C — Rate limiting. Antes de este incremento se concretan contabilización, concurrencia, privacidad y limpieza (D-110).
6. ⑤-D — Integración HTTP.
7. ⑤-E — Cookies, Bearer, CSRF y protección de API Docs.
8. ⑤-F — Exposición HTTP de alta y activación.
9. ⑤-G — Verificación integral y cierre.

**Criterios de aceptación:**
- Alta, activación, inicio y cierre de sesión funcionan en cada combinación declarada soportada.
- El cambio de contraseña exige sesión válida y contraseña actual. La credencial, la revocación de todas las sesiones y el evento de auditoría se confirman juntos. Se exige un nuevo inicio de sesión (D-108).
- La recuperación privilegiada funciona por CLI local independiente con entrada oculta y confirmada, en PostgreSQL con `table_owner` mediante `MIGRATION_DATABASE_URL` y en SQLite en archivo. Conserva UUID y autoridad, confirma credencial, revocación total y auditoría conjuntamente, y no reactiva cuentas deshabilitadas ni crea sesiones. Funciona sin correo obligatorio (D-109).
- Los límites configurables de login parten de 5 fallos por identificador y 10 solicitudes por IP en 15 minutos. Los contadores persisten en la BD seleccionada, sin Redis obligatorio. Se verifica HTTP 429 con `Retry-After`, que el acceso vuelve a estar disponible pese a solicitudes rechazadas y que la saturación de Argon2id conserva su HTTP 503 independiente (D-110).
- Credenciales no almacenadas en texto plano (ni la credencial de sesión ni las contraseñas). En sesión, únicamente hash SHA-256 en BD (D-087).
- Revocación efectiva en la petición siguiente. En PostgreSQL y SQLite en archivo se comprueban por petición expiración y revocación y se conservan las reglas de actividad de D-101.
- La BD persistente seleccionada es autoridad para Auth sin multitenancy. `:memory:` no acredita persistencia; libSQL remoto requiere evidencia específica de consistencia.
- Auditoría global obligatoria en ambos motores, atómica con las mutaciones y con denegaciones independientes del rollback. PostgreSQL exige privilegios separados; la protección limitada SQLite requiere especificación y verificación (D-105).
- Ninguna credencial ni secreto en el proyecto generado; secretos obligatorios validados al arrancar.

**Pruebas positivas:** flujo completo en cada modalidad; renovación según la decisión; cierre de sesión.
**Pruebas negativas (SECURITY §11):** no autenticado accede a recurso protegido; credencial caducada, revocada o manipulada; usuario deshabilitado con credencial viva; enumeración de cuentas por mensaje o por tiempo; fuerza bruta con respuesta 429 y **recuperación del acceso tras la espera** (sin bloqueo permanente); solicitud entre orígenes sin CSRF (cookie); contraseña actual incorrecta al intentar cambiarla, sesión inválida y revocación de sesiones de otros clientes tras cambio o recuperación; rollback conjunto si falla la auditoría de cualquiera de las operaciones; CLI de recuperación no reactiva una cuenta deshabilitada; la credencial en reposo no aparece en la base de datos en claro; contraseña por encima del máximo rechazada; campos como `role` o `isActive` enviados por el cliente sin efecto; ninguna respuesta ni registro contiene hashes o secretos.
**Verificaciones:** batería local, `verify:auth` y contratos focalizados para Auth v1. Se mantienen el alcance de las matrices `verify:generated` y `verify:security` y la exigencia de `verify:all` para publicar. Cada variante acreditada pasó los controles generales aplicables con Auth y la auditoría de su instalación, conforme a D-053 y D-065.

| Modalidad | Lenguaje | BD | Transporte | Evidencia integral |
|---|---|---|---|---|
| Backend | JS | PostgreSQL 17.4 | Bearer | `verify:auth` con `app_exec` |
| Backend | TS | SQLite en archivo | Bearer | `verify:auth` |
| Fullstack | TS | SQLite en archivo | Cookies | `verify:auth` y Chromium 156 con proxy TLS local |
| Fullstack | JS | PostgreSQL 17.4 | Cookies | `verify:auth` con `app_exec` |
| Backend | JS | SQLite en archivo | Cookies | Contrato ⑤-G, arranque generado, CSRF, rechazo de Bearer y revocación HTTP |

Las cinco combinaciones llevan API Docs, con Docker e i18n desactivados en la generación. El contenedor de prueba para el backend independiente mide recursos del proceso y se aplica a esa variante generada sin Docker. Las demás combinaciones siguen experimentales. Los cinco backends pasan HTTP 500 saneado, CORS, CSP y redacción. `npm audit --audit-level=moderate` pasó en los cinco backends y dos frontends generados, sin hallazgos en el informe del registro npm. La prueba de 256 MiB, la carga nativa omitida y la comparación de 100 pares de latencias se reproducen con `scripts/verify-auth-final.js`. Los resultados y límites se registran en SECURITY §3 y §14.

**Pendientes externos al cierre backend/generador:** T-014a-ui conserva la vista definitiva de activación y la experiencia de autenticación. Cada despliegue público debe verificar su navegador, TLS, aislamiento del backend, proxies confiables y su `ACTIVATION_PAGE_URL` real. Safari queda fuera de la evidencia local.

**Riesgos y limitaciones (reportado en INV-03b):** los navegadores no aíslan cookies por puerto en `localhost`, mitigado mediante nombre específico de cookie por proyecto (D-089); `__Host-` exige `Secure`, `Path=/` y ausencia de `Domain`; Nginx no reescribe el `Path` de `Set-Cookie`; Safari no está verificado. La cookie `Secure` no se envía por HTTP fuera de `localhost` y los proyectos generados no terminan TLS; el comportamiento de cada navegador debe comprobarse.

---

### T-029 — Modernización del frontend base

**Estado:** COMPLETADA. El responsable confirmó que el CI multiplataforma terminó satisfactoriamente.
**Aprobación:** Aprobada en D-112.
**Dependencias:** T-017a-ui y T-023 (completadas). Precede a T-014a-ui porque la base visual se genera también en proyectos sin Auth.

**Objetivo:** modernizar las vistas frontend existentes en frontend independiente y fullstack. Incorporar Tailwind CSS v4 al stack base React + Vite y una bienvenida funcional con identidad visual de Brixa fácilmente reemplazable.

**Criterios de aceptación:**
- Tailwind CSS v4 está presente en las variantes React TS y JS, con o sin Auth, sin un selector nuevo en el CLI.
- Las vistas existentes son minimalistas, funcionales, profesionales, responsive y accesibles, con HTML semántico y componentes React propios. La organización por funcionalidad y la separación de responsabilidades siguen D-112.
- Se conservan la composición de overlays, i18n opcional y la derivación JS de D-098. La bienvenida de proyectos sin Auth carece de infraestructura Auth.
- Verificar compilación, lint, sincronización TS/JS y funcionamiento de la bienvenida generada, incluida su composición con i18n.


**Evidencia de aceptación**

- **Stack base.** Las plantillas React TS y JS fijan `tailwindcss` y `@tailwindcss/vite` en 4.3.5 e importan tema y utilidades sin Preflight. Las pruebas de generación comprueban su inclusión en frontend independiente y fullstack, su composición con i18n y el proxy, y su ausencia en backend independiente. Auth compone sobre la misma base React. El responsable confirmó que una utilidad de Tailwind funcionó en un proyecto generado.
- **Bienvenida y temas.** El responsable aprobó el rediseño de escritorio y móvil con identidad de Brixa y los temas Sistema, Claro y Oscuro. Los logotipos se sirven desde `public/brand`. El selector usa controles HTML nativos con etiquetas localizadas y foco visible. El agente comprobó en Chromium las variantes de escritorio y móvil, el contraste, el teclado, la composición EN/ES, la selección manual, la persistencia de la preferencia visual, la vuelta a Sistema y su respuesta a cambios del sistema, incluso con almacenamiento inválido o bloqueado. Un script local aplica la preferencia antes de React bajo la CSP existente.
- **Composición y paridad.** Se mantienen los overlays, el i18n opcional y la derivación determinista según D-098, incluido el script de tema distribuido en ambas variantes. La bienvenida base carece de infraestructura Auth. El agente verificó compilación, lint y sincronización TS/JS mediante las comprobaciones ordinarias.
- **Docker y Nginx.** El responsable confirmó la validación manual del proyecto temporal. Esta evidencia corresponde a la comprobación anterior al incremento de temas.
- **Regresión i18n V2.** El renderizado con `react-dom/server` falló porque `App` leía `document.title` durante el renderizado, y el selector de tema también accedía al DOM al inicializar su estado. El punto de entrada del navegador ahora pasa el nombre generado y la preferencia inicial como props. V2 verifica el renderizado sin DOM con el contenido actual, y V4 comprueba ambos títulos localizados en el build. Después de la corrección, el agente verificó V1–V4 en `frontend+ts+i18n` y `fullstack+js+sqlite+i18n`.
- **Matriz integral.** El responsable confirmó que la ejecución final de `npm run verify:generated` pasó después de corregir V2.

**CI multiplataforma.** El responsable confirmó el resultado satisfactorio. El cierre de las vistas Auth se registra en T-014a-ui.

---

### T-014a-ui — Vistas de autenticación (aplicación completa)

**Estado:** COMPLETADA (2026-12-05). Los incrementos I-01 a I-08 y los bloques 01–06 de implementación, estabilización y aceptación quedan cerrados.

**Cierre y evidencia.** El responsable aceptó manualmente cuatro proyectos representativos sin nuevos defectos funcionales bloqueantes. También aprobó los siete ajustes finales tras la revisión del diff, las ocho comprobaciones ordinarias (352/352 pruebas) y la aceptación real focalizada con dos proyectos generados. La instalación y reejecución de setup con PostgreSQL, Docker, Auth y HTTPS pasaron. UX-F01–F04 cubren la reanudación tras generar el primer SQL, el mensaje de aprovisionamiento, la alineación y el resultado de salud HTTPS. DOC-F01–F03 documentan las migraciones iniciales, las dependencias del host y la preparación manual de permisos TLS. El cierre separa el recorrido principal de las alternativas de imagen en DOC-F03.

**CI e integración.** El último CI integral aprobado fue el #57 sobre `c1e6e59`, con los ocho jobs multiplataforma y Full Scope aprobados. Se retiraron el job temporal de diagnóstico y las excepciones de rama, conservando la matriz Node 24/26, los grupos A/B, Full Scope bajo demanda, `check:sqlite-template` y las regresiones permanentes. El diff de cierre pasó las ocho comprobaciones ordinarias (352/352 pruebas). Su CI remoto queda pendiente y debe pasar antes de integrar. Un resultado satisfactorio no requiere otro cambio documental.

**Límites de aceptación.** Se mantienen las acreditaciones exactas de D-053 y las demás composiciones experimentales. El CI multiplataforma no amplía la asistencia Docker interactiva fuera del Linux acreditado, ni cubre Docker rootless, userns-remap o Docker Desktop. TLS público, permisos, confianza de CA y protección perimetral siguen bajo responsabilidad del operador.

**Continuidad.** T-014b1 completada. T-014b2 habilitada.

**Ajustes de aceptación — 01-A.** El guard de Swagger exige la autoridad del administrador inicial cuando se genera Auth (D-116). Se conserva el contrato sin Auth. La guía de desarrollo generada explica la limitación de navegación con Bearer.

**Ajustes de aceptación — 01-B.1.** D-117 acota las denegaciones de las tres operaciones administrativas. Las migraciones amplían únicamente el catálogo admitido por el CHECK de auditoría y conservan el historial y sus protecciones. El presupuesto de cambio de contraseña se entrega por separado en 01-B.2.

**Ajustes de aceptación — 01-B.2.** D-118 incorpora el presupuesto persistente de cambio de contraseña y su detección atómica con el contador. Las migraciones 0010 amplían el CHECK de auditoría. El bloque 03 completa la guía perimetral de D-116.

**Ajustes de aceptación — 01-C.** D-119 documenta la preparación de archivos SQLite para migrador, runtime y Auth, los permisos POSIX, la preparación manual de ACL en Windows y la comprobación dentro de Docker. DX-02, CI-01 y CI-02 conservan su alcance.

**Ajustes de aceptación — bloque 02.** 02-A crea directorios compatibles con la publicación protegida del entorno de setup en Linux. 02-B permite corregir entradas en el bootstrap sin repetir etapas, conservando el correo válido y la entrada oculta. 02-C mejora la presentación y el progreso de setup, distingue el administrador creado del existente e incorpora enlaces locales OSC 8 con ruta visible.

**Evidencia y límites.** Las ocho verificaciones ordinarias del último refinamiento pasaron, incluidas 337/337 pruebas. En Linux se comprobó el formulario por pseudoterminal con setup fullstack TS y bootstrap manual JS. Quedan pendientes la apertura por clic de los enlaces, Docker interactivo para este refinamiento y la validación en macOS y Windows.

**Bloque 05 — CI-03, CI-06 y CI-07.** En Linux con Node 24.22.1, `npm run check:sqlite-template -- ts` compila el backend generado SQLite con Auth y usa el Prettier del proyecto. Los controles negativos previos detectaron el tipo incorrecto de stream en bootstrap y el formato incorrecto en sqlite-files. Después de la última aserción pasaron 10/10 en TS y 10/10 en JS sin Auth. El flujo ordinario de CI añade una sola instalación en Ubuntu/24 ante cambios relevantes. El diagnóstico focalizado pasó en Windows y macOS con Node 24/26 y comprobó la instalación, la limpieza SQLite y los subprocesos sin shell. Su infraestructura temporal se retiró en el cierre.

**CI-07 — alcance de la prueba y bloqueo de producción.** Un mismo subproceso abre, escribe, cierra, reabre y comprueba el dato. El padre verifica tamaño y permisos POSIX y exige la eliminación efectiva tras la salida. Esto estabiliza el ciclo de vida de la fixture. En el servidor Linux se observaron dos descriptores retenidos tras cerrar dos clientes y seis después de seis lecturas Auth. Reutilizar el cliente bajo contención produjo SQLITE_BUSY al confirmar. El cierre determinista y la integridad transaccional bajo contención siguen siendo condiciones de cierre de T-014a-ui.

**Alternativas SQLite evaluadas antes de D-120.**

| Alternativa | Evidencia y compatibilidad | Coste y criterio de decisión |
| --- | --- | --- |
| Versión oficial de libSQL | El registro npm sigue publicando como latest el cliente 0.18.0 y el binding 0.5.29 evaluados. Conserva las URL locales, memoria y las remotas admitidas, los adaptadores Drizzle, el SQL y el historial de migraciones. | Preferida si una versión publicada demuestra el cierre de sentencias y conexiones en éxito y error. El PR 214 continúa abierto. |
| Contribución upstream | Los informes [230](https://github.com/tursodatabase/libsql-js/issues/230) y [228](https://github.com/tursodatabase/libsql-js/issues/228) reproducen retención tras preparar sentencias y bloqueo WAL. El [PR 214](https://github.com/tursodatabase/libsql-js/pull/214) propone finalización explícita y cierre de sentencias al cerrar la base. [350](https://github.com/tursodatabase/libsql-client-ts/issues/350) describe el ciclo de vida de las transacciones del cliente y [361](https://github.com/tursodatabase/libsql-client-ts/issues/361) el bloqueo de otros escritores tras un COMMIT fallido. | Aportar casos pequeños de aceptación a ambos proyectos previa autorización. Evaluar el paquete publicado con ambos niveles de la pila. Calendario externo, sin mantener un fork. |
| better-sqlite3 | Driver nativo mantenido, versión consultada 13.2.0, engines >=22. La versión fijada de Drizzle ORM 0.45.4 ya exporta adaptador y migrador. API síncrona, cierre explícito de la base y transacciones immediate con rollback. Admite archivos y memoria. | Primera alternativa para una prueba local si upstream sigue bloqueado. Un callback async es incompatible con su envoltorio transaccional. Revisar también bloqueo del event loop y binarios por ABI, arquitectura y libc de la imagen. [API](https://github.com/WiseLibs/better-sqlite3/blob/master/docs/api.md) |
| node:sqlite | Integrado en Node, sin addon npm. En Linux Node 24.22.1, seis conexiones DatabaseSync cerradas conservaron cero descriptores del archivo incluso reteniendo las seis sentencias JS, que quedaron invalidadas. Node 26 documenta el módulo como release candidate. Drizzle ORM 0.45.4 carece de export node-sqlite, aunque la documentación de la línea RC ya lo incluye. | Requiere cambiar la integración ORM o su versión, además de adaptar transacciones y la API de filas. Sin soporte de las URL remotas de libSQL. [Node](https://nodejs.org/api/sqlite.html) y [Drizzle](https://orm.drizzle.team/docs/sqlite/get-started-sqlite). |

**Impacto y aceptación de una alternativa.** Cambiar el driver local afecta a database-sqlite (sqlite-files, client, migrate), auth-sqlite (activation-write y adaptadores que usan transacciones), manifiestos, generador, derivados JS y pruebas. Mantener el acceso remoto libsql/http/https exigiría conservar su adaptador o aprobar un cambio de contrato. Drizzle Kit 0.31.11 genera SQL con dialecto sqlite independientemente del runtime. Antes de adoptar otro migrador, aplicar el historial existente sobre una copia poblada y verificar journal de Drizzle, filas, índices, triggers append-only y reaplicación sin cambios. Con y sin Auth: apertura, uso de sentencias y cierre en el mismo proceso sin depender de GC ni demoras, borrado inmediato en Windows y recuento de descriptores en Linux. Con dos conexiones: contención en BEGIN IMMEDIATE, COMMIT fallido, rollback y escritura posterior desde otra conexión. Solo reintentar antes del callback. Probar que mutación y auditoría confirman o revierten juntas. Validar Node 24/26 en Linux, macOS, Windows y la imagen Docker antes de acreditar un reemplazo. El diagnóstico de CI y la selección del driver permanecen independientes.

**D-120 — sustitución implementada.** Las plantillas TS y sus derivados JS usan better-sqlite3 13.2.0. Auth usa conexiones privadas de escritura con BEGIN IMMEDIATE y reintentos limitados al inicio. CI-07 vuelve a exigir reapertura y limpieza en el mismo proceso. Linux Node 24.22.1: 173 pruebas por lenguaje con Auth, 59 sin Auth, cero descriptores del archivo tras 10/100/1000 lecturas y rollback tras COMMIT bloqueado. Una base libSQL poblada pasó de seis a once migraciones y conservó historial, datos y triggers al reaplicar. Las imágenes finales con Node 24 y 26 verificaron el addon, las migraciones y la persistencia como usuario no privilegiado. La corrección de instalación se acreditó en Linux con y sin lockfile. La compilación manual de un addon alternativo se verificó en Linux con Node 24.

**02-F.1 — BUG-01.** Setup bloquea redes divergentes y rangos ocupados antes de aprovisionar PostgreSQL; el diagnóstico de `up` clasifica errores conocidos sin publicar su salida cruda. Una reserva atribuible al mismo proyecto puede reanudarse con las credenciales existentes si la instancia dedicada sigue sin aprovisionar. Se conserva la validación de roles, migraciones y bootstrap. La precedencia entre variables exportadas y `.env` se reprodujo de forma aislada; se desconoce qué variables estaban exportadas durante la aceptación original.

**02-F.2 — DX-25 y DX-26.** Si el rango predeterminado de un proyecto nuevo está ocupado, setup propone un bloque de entre los 32 candidatos `/28` de `172.30.240.0/23`. Solo tras confirmar, valida y guarda el trío TLS conjuntamente. Se mantienen la opción manual, el aplazamiento y la protección de redes existentes de 02-F.1. La inspección refleja el estado local de Docker y no cubre todas las VPN, rutas externas ni cambios concurrentes.

**02-F.3 — DX-23.** Ante un requisito recuperable de acceso TLS, setup permite corregirlo desde otra terminal y volver a comprobar archivos, permisos, cadena y par con Nginx antes de preparar PostgreSQL. Aplazar conserva el material. Un par discordante tiene su propio diagnóstico.

**02-F.4 — DX-24.** Setup pide confirmación contextual si encuentra rutas TLS completas, un volumen atribuible o contenedores del proyecto. Revalida los recursos y conserva la alternativa manual. Omite el selector de certificados cuando las tres rutas están configuradas, comprueba TLS con la imagen del frontend existente y omite `up` si los mismos contenedores ya están saludables. Conserva las comprobaciones de roles, las migraciones y el bootstrap idempotente. No registra decisiones adicionales.

**02-F.5 — DX-20 y DX-22.** Cabecera sin listado de tecnologías, filas de estado más compactas y confirmaciones sin repetir respuestas visibles. Validado en pseudoterminal Linux con color, sin color, en terminal estrecha y durante cancelación. Ocho verificaciones ordinarias aprobadas, incluidas 339 pruebas.

**03 — Documentación generada y DX-01.** README y guías según capacidades, instrucciones asistidas y manuales separadas y salida del CLI que remite a setup opcional y al README. Se distinguen HTTP local en el host y HTTPS con Docker, incluida la preparación de la CA, el acceso a la clave y la reanudación. El selector de entornos de desarrollo queda descartado.

**04 — DX-11, DX-12, DX-14 y DX-15.** La landing conserva el foco de ruta sin contorno en su título y mantiene el foco visible en los controles. Se ajustó el acceso, se simplificaron los mensajes de contraseña sin cambiar sus validaciones y se destacó la confirmación de activación en la pantalla de inicio de sesión. Se comprobaron Chromium, teclado, temas y vista móvil en una muestra TS con i18n y respuestas Auth simuladas.

**Pendiente para la futura tarea de auditoría.** Evaluar identificadores de usuarios o recursos afectados para mejorar la trazabilidad, con revisión de privacidad y sin cambios de esquema en 01-B.1 para ese fin.

**Protección HTTP general.** Incluida en `docs/deployment.md` para todo backend, con ejemplo Nginx y criterios para gateways y WAF conforme a D-116. Los límites efectivos, el proxy y la protección contra DDoS dependen de la infraestructura del operador.

**Límites de despliegue del bloque 06.** La aceptación de setup con HTTPS en Linux no certifica todos los recorridos manuales ni la configuración perimetral de un despliegue concreto. El Compose distribuido no publica PostgreSQL. La combinación de un contenedor PostgreSQL de ese Compose y la aplicación en el host queda sin acreditar.

**Aprobación:** Arquitectura, diseño, modalidades, rutas y herramientas de pruebas aprobados en D-090, D-112 y D-113.
**Dependencias:** T-014a, T-017a-ui y T-029.

**Objetivo:** vistas funcionales, accesibles y fáciles de modificar. Solo en aplicación completa; en backend solo se generan los endpoints.

**Alcance consolidado (D-090 y D-113):**
- Pregunta del CLI solo para fullstack con Auth. **Aplicación privada** (predeterminada) genera login, activación y área protegida, sin landing pública. **Landing pública + aplicación protegida** añade una landing al mismo flujo.
- Ambas modalidades reutilizan el núcleo Auth y la base visual de T-029. Conservan cookies y controles CSRF según D-089 y D-103, activación según D-107 y derivación según D-098. Elegir una landing no habilita el registro público.
- React Router en modo declarativo adoptado cuando fullstack incluya Auth; proyectos sin Auth no incorporan router obligatorio.
- Estado de sesión centralizado con 4 estados explícitos: verificación inicial (cargando), autenticado, no autenticado y error de comunicación.
- Recuperación de sesión mediante consulta al backend; ninguna credencial almacenada en JavaScript (`localStorage`/`sessionStorage`).
- Rutas protegidas como mecanismo de experiencia de usuario y navegación defensiva; autorización efectiva siempre en Express.
- Integración compositiva con i18n, RBAC y futuros módulos.
- Accesibilidad explícita obligatoria (CODE_STANDARDS §12): actualización dinámica de `document.title`, gestión de foco del teclado en navegación y anuncios de cambio de ruta para lectores de pantalla.
- Pruebas reales de navegación, redirecciones, recargas de página y accesibilidad.

**Áreas afectadas:** CLI, composición del generador, plantillas frontend y overlay i18n.

**Criterios de aceptación:**
- La pregunta aparece exclusivamente en fullstack con Auth, selecciona por defecto la aplicación privada y solo la segunda opción genera la landing pública. Ambas generan login, activación y área protegida con el mismo núcleo Auth.
- Disponible en JavaScript y TypeScript.
- Con i18n activo, las vistas usan sus claves; sin i18n, texto fijo, sin duplicar vistas.
- Accesibilidad obligatoria: etiquetas, teclado, estados de error y carga, foco dinámico y anuncios de ruta (D-090).
- El acceso HTTP, el estado de autenticación y la presentación están en archivos separados; sin componentes que mezclen todo.
- Pruebas reales de navegación y recarga ejecutables en frontend.

**Pruebas positivas:** inicio de sesión correcto; estado de autenticación tras recargar; navegación entre rutas públicas y protegidas.
**Pruebas negativas:** credenciales inválidas con mensaje uniforme; acceso a una vista protegida sin sesión redirige; respuesta 401 del backend limpia el estado; en modalidad cookie no se guarda ninguna credencial en el almacenamiento accesible a JavaScript; sin `dangerouslySetInnerHTML`.
**Verificaciones:** compilación, lint, pruebas de componentes y pruebas reales de navegación y accesibilidad.

**Incremento ②-A — Contrato de modalidad.** El CLI pregunta solo en fullstack con Auth. La validación y el generador admiten `authAppMode` con valores `private` (predeterminado) y `public` (landing pública y aplicación protegida). La opción es independiente del registro público.

**Incrementos ②-B y ③ — Composición y rutas.** El overlay genera una entrada privada o la bienvenida pública y comparte las vistas de soporte de `/login`, `/app`, `/activate` y 404. Conserva temas, marca, i18n y derivación TS/JS. Las vistas de soporte quedan pendientes de conexión con los flujos Auth.

**Evidencia ②-B y ③:** compilación, lint y renderizado estático en cuatro frontends Auth TS/JS con y sin i18n. V1–V4 pasaron en modalidad privada TS, pública JS y en un frontend TS sin Auth. Chromium/CDP comprobó navegación, foco, título y tema bajo la CSP existente en las dos modalidades con i18n.

**Incremento ④-A — Cliente HTTP.** El overlay incluye un cliente independiente de React para `GET /api/auth/session` (200 con `userId`) y los POST de login, logout y activación (204). Usa cookies del mismo origen, aplica la cabecera CSRF y devuelve resultados tipados con 401 contextual, `Retry-After` y cancelación nativa. Build, lint y 27 pruebas pasaron en cada frontend generado temporal (TS privado con i18n y JS público). También pasó `check:i18n` en TS. La conexión con las vistas sigue pendiente.

**Incremento ④-B — Estado centralizado de sesión.** `SessionProvider` expone `useSession` con los cuatro estados de D-090 y acciones de verificación, login y logout. Login 204 exige una consulta de sesión satisfactoria. Logout 204 o 401 de sesión ausente confirma la ausencia. Si falla sin confirmarla, se muestra estado de error y queda disponible la verificación explícita. Se excluyen mutaciones concurrentes y se ignoran respuestas canceladas u obsoletas.

**Evidencia ④-B.** Build, lint y 38 pruebas pasaron en cada frontend temporal (TS privado con i18n y JS público). También pasó `check:i18n` en TS. Once pruebas Node ejercitan las transiciones y Chromium/CDP comprobó por separado el proveedor React en Strict Mode con transporte controlado, incluidas respuestas fuera de orden y desmontaje. Quedan pendientes los formularios, los guards, la activación y los flujos de navegador contra el backend.

**Incremento ⑤ — Vistas Auth.** Inicio de sesión y activación comparten el layout, los campos de contraseña y la presentación de mensajes. Reutilizan la marca, los tres temas y la composición EN/ES de T-029. El área de trabajo presenta los cuatro estados de sesión y muestra la bienvenida autenticada solo tras una verificación satisfactoria. Los envíos y el cierre de sesión permanecen deshabilitados. Los guards definitivos y el procesamiento del token quedan pendientes.

**Incremento ⑤-B — Refinamiento de login y activación.** Ambas vistas usan un marco compacto con los selectores existentes, el logotipo junto al título y formularios sin tarjeta exterior. Los controles de contraseña se integran en los campos y anuncian su acción en EN/ES. El responsable aprobó el diseño para continuar con el incremento ⑥.

**Incremento ⑥ — Login, logout y navegación protegida.** El formulario usa el proveedor de sesión y espera la confirmación del backend antes de abrir el área de trabajo. Los guards de `/login` y `/app` reemplazan la entrada del historial al redirigir. Un fallo de comunicación al cerrar sesión permite verificar de nuevo el estado. La activación sigue accesible y pendiente del incremento ⑦.

**Evidencia ⑥.** Ocho verificaciones ordinarias y 313 pruebas del generador aprobadas. Build, lint y 51 pruebas en cada frontend temporal (TS privado con i18n y JS público), con V1–V4 en TS. Chromium/CDP validó en ambos los flujos con backends SQLite generados, bootstrap de administrador, HTTPS con CA temporal y cookie segura. Se comprobó el rechazo de credenciales, el login seguido de verificación de sesión, las redirecciones, la recarga, el logout y una cookie revocada con respuesta 401 del backend. El arnés temporal controló por separado las esperas, la prevención de envíos duplicados, un fallo de comunicación durante logout y las respuestas 429 y 503.

**Incremento ⑦ — Activación de cuentas según D-107.** La vista lee y retira el fragmento con reemplazo del historial, conserva el token en memoria y solo lo envía al confirmar el formulario. Aplica los límites del backend, verifica la coincidencia y descarta las contraseñas de los campos al enviar. Un 204 descarta el token y conduce al login sin iniciar sesión. La recarga pide reabrir el enlace original. Un 400 muestra una respuesta uniforme y un fallo de comunicación deja el resultado sin confirmar.

**Evidencia ⑦.** Ocho verificaciones ordinarias y 313 pruebas del generador aprobadas. Build, lint y 54 pruebas por frontend temporal (TS privado con i18n y JS público), con V1–V4 en TS. Chromium/CDP con backends SQLite generados y HTTPS local comprobó alta administrativa, enlace, recarga, confirmación, respuesta 204 sin sesión, rechazo uniforme de enlaces desconocidos, caducados y consumidos, y login con la contraseña establecida. TS también comprobó Strict Mode en desarrollo, idioma, tema y teclado. El arnés controló la espera para comprobar duplicados y simuló la pérdida de un 204 real en el límite de fetch. La validación de cada topología HTTPS pública queda fuera de esta evidencia local.

**Incremento ⑧-B1 — Ciclo de vida del token en el historial.** Chromium reprodujo que Atrás hacia otra entrada de `/activate` conservaba el formulario anterior. El token queda asociado en memoria a la entrada resultante del reemplazo del fragmento. Cambiar de entrada descarta el flujo, cancela la solicitud y evita que una respuesta tardía altere el nuevo flujo.

**Evidencia ⑧-B1.** La regresión versionada se ejecuta desde Brixa con `node --import tsx scripts/check-activation-history.js <frontend generado>` y permite indicar Chromium con `BRIXA_CHROMIUM`. Con transporte controlado comprobó Atrás y Adelante, cambio de enlace, cancelación, respuesta tardía, confirmación explícita, apertura directa, recarga y ausencia de persistencia en TS privado con i18n y JS público, ambos en Strict Mode. En ambos pasaron build, lint y 54 pruebas. V1–V4 pasó en TS y pasaron las ocho verificaciones ordinarias, con 313 pruebas del generador.

**Incremento ⑧-B2 — Verificación permanente de Auth UI.** `verify:auth` ejecuta Vitest en los frontends fullstack que ya genera. `npm run verify:auth-ui` añade dos recorridos Chromium/CDP sobre el frontend generado y sus backends reales. A usa TS privado, PostgreSQL, Compose, Nginx con TLS temporal, i18n V1–V4 y API Docs. B usa JS público, SQLite y el proxy HTTPS local del arnés. Ambos cubren guards, login, recarga, logout y revocación, alta administrativa, activación de uso único, CSP, foco, títulos y ausencia de credenciales persistidas. La regresión de historial reutiliza el comando de ⑧-B1 con transporte controlado en Strict Mode.

**Evidencia ⑧-B2.** Las ocho comprobaciones ordinarias pasaron, con 315 pruebas del repositorio. Las dos nuevas pruebas focalizadas cubren la adaptación TLS de la fixture y las cabeceras del proxy. La sintaxis Compose se comprobó sin arrancar contenedores. **NO EJECUTADO:** el recorrido integral, las suites especiales y el CI nuevo. A y B quedan pendientes de aceptación. El ajuste TLS de A vive solo en el proyecto temporal, termina TLS en Nginx y usa una red Docker aislada. En ambos casos el arnés elimina los recursos temporales al terminar.

**Corrección de red de ⑧-B2.** El primer recorrido A del responsable falló al iniciar Compose. Docker rechazaba la IP fija de Nginx en una red con subred automática. La fixture reserva ahora un /28 privado explícito, reintenta de forma acotada ante solapamientos y usa la misma IP fija, fuera del rango dinámico, para Nginx y `AUTH_TRUSTED_PROXIES`. Pasó la regresión focalizada. Compose efectivo, dos reservas concurrentes y la creación aislada en Docker con la IP fija se comprobaron sin arrancar los servicios. El recorrido integral corregido sigue sin ejecutarse y A permanece sin acreditar.

**Aceptación manual de las topologías de prueba de ⑧-B2.** El responsable ejecutó `npm run verify:auth-ui -- A` y `npm run verify:auth-ui -- B` con `BRIXA_CHROMIUM` apuntando al binario directo de Chromium. Ambas devolvieron `PASS Auth UI` con la validación TLS activa. Acredita las topologías temporales descritas arriba. El responsable confirmó un nuevo PASS de ambas variantes tras los ajustes de permisos, diagnóstico y limpieza, con validación TLS activa. La configuración TLS distribuida y los despliegues públicos quedan fuera de esta evidencia de ⑧-B2.

**Incremento ⑧-B3.2 — DX y HTTPS local optativo (D-114).** Los proyectos fullstack con Auth y Docker generan `compose.tls.yaml` y `frontend/nginx.tls.conf`. El README explica certificados externos, permisos de la clave, arranque, migraciones incluidas, bootstrap, alta administrativa y activación. También distingue el recorrido local sin Docker y las responsabilidades del despliegue público. El PASS de A y B anterior corresponde a las topologías del arnés.

**Validación del override distribuido D-114.** A usa los archivos generados `compose.yaml`, `compose.tls.yaml` y `frontend/nginx.tls.conf` con su contenido intacto. Compose gestiona y limpia la red del proyecto, con reintentos acotados ante solapamientos. La fixture conserva la CA, el relay TCP y el puerto efímero, el bootstrap, el diagnóstico y los controles existentes. Prepara la clave `0400` para el UID 101 con un proceso efímero no privilegiado de la imagen generada. Los mínimos de Docker Engine 28.0.0 y Compose 2.24.4 solo se comprueban en A. La regresión preserva los archivos y comprueba el reintento. Un sondeo aislado confirmó la configuración efectiva de Compose, la clave del UID 101, HTTPS con validación activa y el healthcheck interno. El recorrido integral posterior a D-114 se confirmó en ⑧-B4.

**Incremento ⑧-B4 — Acreditación exacta de Auth UI.** El responsable confirmó los PASS de `npm run verify:auth-ui -- A` y `npm run verify:auth-ui -- B` ejecutados con el binario directo de Chromium mediante `BRIXA_CHROMIUM` y validación TLS activa. A usó TypeScript, PostgreSQL, Docker, API Docs, i18n, Auth por cookies y modo privado, con HTTPS local de Nginx a través de los archivos distribuidos de D-114 intactos. B usó JavaScript, SQLite, Auth por cookies y modo público, sin Docker, API Docs ni i18n, con HTTPS local a través del proxy de la fixture. El CLI aplica el modo efectivo en ambos avisos y conserva experimental cualquier otra combinación Auth UI. Las cinco entradas de T-014a conservan su acreditación de servidor. Compose base HTTP, despliegues públicos y remapeo de UID quedan fuera de la evidencia.

**Diferencia de pruebas del ajuste D-114 (320 → 319).** En `scripts/verify-auth-ui.test.js`, «adapta solo la fixture de Nginx y conserva CSP, SPA y upstream» y «reserva una subred explícita, reintenta solapamientos y separa la IP de Nginx» dieron paso a una regresión que ejecuta la orquestación de A con Docker simulado. Esta verifica la integridad de los archivos, el reintento, la IP fuera del rango dinámico, la preparación de la clave y la limpieza. Se retiraron las aserciones sobre la reescritura de archivos y la red externa. Las comprobaciones del generador sobre el override y los flujos reales HTTPS, CSP, SPA y proxy de A conservan la cobertura relevante.

**Incremento I-01 — Compatibilidad HTTP en la aceptación manual.** El responsable verificó la variante A privada (fullstack TypeScript, PostgreSQL, Docker con TLS de D-114, Auth por cookies, i18n y API Docs). En Firefox 157, la combinación de `mode: 'same-origin'` y la política global `no-referrer` hizo que el POST de login enviara `Origin: null` y recibiera 403. Al indicar `referrerPolicy: 'same-origin'` en Fetch, el cuerpo vacío recibió 400 y el login válido devolvió 204 con sesión disponible al recargar. Chromium funcionó tras importar manualmente la CA local de mkcert.

El cliente Auth aplica esa política únicamente a sus peticiones del mismo origen. D-075, D-089 y D-103 conservan sus requisitos, incluido el rechazo de `Origin: null`. La subaplicación Express intermedia `authRoutes` desactiva `X-Powered-By`. Las pruebas focalizadas del backend generado TS y JS comprueban su ausencia en respuestas de éxito y rechazo. Las pruebas del cliente comprueban las opciones de Fetch. Un sondeo de Firefox 157 en loopback confirmó el origen emitido por el cliente corregido y por Fetch con el modo predeterminado. Este sondeo no acredita el recorrido distribuido posterior al cambio. El ejemplo de alta y Swagger mantienen el modo predeterminado de Fetch. La tarea y las acreditaciones mantienen su estado.

**Incremento I-02 — Sesión bajo demanda y navegación.** D-090 conserva un proveedor y cuatro estados públicos. La raíz privada, el login y las rutas hijas de `ProtectedRoute` comparten la validación al enlazar sus redirecciones. La landing pública usa la sesión conocida para el CTA. Ni la landing ni activación ni 404 inician lecturas. La reentrada exige validación del servidor antes de mostrar contenido protegido. El login conserva el formulario ante rechazos conocidos, distingue errores EN/ES, asocia sus validaciones a los campos y presenta `Retry-After` cuando se puede interpretar. Los resultados ambiguos de login y logout se reconcilian con el servidor antes de habilitar otra mutación.

Las pruebas unitarias y estáticas pasaron en frontends temporales TS privado con i18n y JS público. El sondeo Chromium/CDP con transporte controlado verificó la demanda, redirecciones, reentrada, CTA, foco, errores de login e historial de activación en Strict Mode.

**Incremento I-03 — Autenticación de rutas de negocio.** El backend exporta `requireAuth()` y `requireAuth({ intentionalActivity: true })` desde `auth/http-runtime`. Las rutas y routers lo registran explícitamente. Reutiliza el transporte y el servicio de sesiones inicializados por Auth, aplica `Cache-Control: no-store` y expone solo `req.auth.userId` al continuar. D-101 conserva la validación por petición, la renovación explícita y sus límites. D-103 se aplica a las mutaciones con cookies también fuera de `/auth`. El README del backend incluye un ejemplo y explica que la autorización del recurso corresponde a la ruta.

Se ejecutó el contrato HTTP en proyectos TS y JS con SQLite en archivo y PostgreSQL 17.4 temporal, para cookies y Bearer. La prueba de fallo de persistencia inyecta una excepción dirigida. SQLite también verificó las regresiones Auth y Swagger UI, los límites de la excepción local y TLS directo con un certificado temporal validado por el cliente.

**Incremento I-04 — Comprobación previa y presupuestos de activación.** D-107 y OpenAPI recogen `POST /auth/activate/validate`, con el prefijo `/api` en fullstack. La vista comprueba el candidato después de retirar el fragmento y antes de mostrar el formulario. El reintento es explícito y respeta `Retry-After` en la comprobación previa. La confirmación vuelve a validar y consume atómicamente. Los presupuestos de confirmación, comprobación y login usan el contador HMAC existente con espacios independientes. Los cuatro parámetros de activación se validan al arrancar y se propagan al entorno generado y Compose.

Las pruebas HTTP focalizadas usaron SQLite en archivo y PostgreSQL 17.4 con `app_exec` y migraciones como `table_owner`, en TS y JS con cookies y Bearer. El fallo interno se simuló de forma dirigida. Chromium/CDP con transporte controlado verificó los cambios de entrada, cancelación, StrictMode, reintento y espera, además de la regresión de confirmación e historial. Se comprobó la propagación en la configuración efectiva de Compose para ambos motores, con y sin el override TLS aplicable.

**Incremento I-05 — Política de establecimiento. Cerrado con alcance reducido.** D-093 recoge la configuración, los cuatro puntos de aplicación y la compatibilidad de credenciales anteriores. D-107 expone los límites efectivos en el 200 de comprobación previa. La vista valida puntos de código, bytes y confirmación, y permite corregir un rechazo de política sin salir del flujo. El alcance aprobado prescinde de la lista de bloqueo. Auth v1 puede aceptar contraseñas comunes que satisfagan las demás reglas y no satisface el requisito de lista de bloqueo de NIST SP 800-63B-4.

Se comprobaron las rutas HTTP con SQLite en archivo y PostgreSQL 17.4 temporal, en TS y JS con cookies y Bearer. Chromium verificó la corrección de un rechazo de política, la navegación y el historial con transporte controlado, además de los requisitos EN/ES en la variante con i18n. La configuración efectiva de Compose propagó los valores predeterminados y personalizados. La validación contra contraseñas comunes y comprometidas queda como mejora futura no bloqueante, con fuente y mecanismo por decidir.

**I-06 — Inicialización asistida.** I-06.1, inspección técnica, aceptada. D-115 registra S18–S23. I-06.1b aplica S18 con el alcance ampliado: el generador PostgreSQL común incorpora aprovisionamiento, credenciales separadas y controles de identidad y permisos. Auth conserva sus migraciones y verificaciones de seguridad particulares. El contrato anterior de una credencial no aplica a las plantillas nuevas. SQLite y los archivos del override TLS se conservan.

La prueba focalizada con PostgreSQL 17.4 usó backend TS y fullstack JS sin Auth, y backend JS y fullstack TS con Auth. Verificó migraciones como `table_owner`, arranque con `app_exec`, rechazo de credenciales privilegiadas y de concesiones inseguras, y regresiones Auth con cookies y Bearer. Se inspeccionó la configuración efectiva de Compose para fullstack con y sin Auth, incluido el override TLS de Auth. Las pruebas de Auth aplicaron en la fixture la migración de auditoría ya publicada que permite el evento de denegación administrativa.

**Validación integral antes de las correcciones de auditoría.** Tras I-06.1b y las correcciones de los verificadores de renderizado i18n y activación, el responsable confirmó PASS para `npm run verify:auth`, `npm run verify:auth-ui` en A y B y `VERIFY_SCOPE=full npm run verify:all`. La evidencia conserva la matriz de acreditación vigente.

**Correcciones de auditoría y validación focalizada.**
- **A-01.** GET, HEAD y OPTIONS validan la sesión sin renovarla. POST con actividad intencional conserva su umbral y límite absoluto. PASS en SQLite y PostgreSQL 17.4 con cookies y Bearer.
- **B-01.** El migrador valida los atributos y la ausencia de membresías de `table_owner` antes de invocar Drizzle. PASS en PostgreSQL 17.4, en JS con Auth y TS sin Auth. Los roles rechazados no aplicaron migraciones ni crearon su historial.
- **C-01.** La confirmación de activación respeta `Retry-After` tras un 429 y libera la espera al cambiar de enlace. PASS en Chromium con transporte controlado para bloqueo, reenvío y cambio de enlace.
- **D-01.** El CLI retira el aviso obsoleto de regresión PostgreSQL. PASS en la prueba de salida para la variante A exacta y la variante pública experimental.

Las ocho comprobaciones ordinarias posteriores a las correcciones pasaron, con 326/326 pruebas. Las suites especiales posteriores a las correcciones no se ejecutaron.

**Seguimiento de auditoría.** B-02 es un riesgo condicionado y no bloqueante al adoptar esquemas PostgreSQL existentes. El DBA debe revisar rutinas `SECURITY DEFINER` y triggers con privilegios del propietario, como indica la guía de aprovisionamiento. E-01 queda aplazada como mejora opcional de las aserciones i18n por vista.

**I-06.2 — Entrada y preparación local.** Los proyectos incluyen `npm run setup`, con manifiesto raíz privado y sin dependencias solo en fullstack. JS y TS comparten `scripts/setup.mjs` sin derivación ni dependencias. El generador escribe las capacidades explícitas en `scripts/setup.config.json`. Setup valida los requisitos de la variante e instala las dependencias de cada aplicación local. En Docker comprueba el cliente y el plugin Compose sin usar el daemon ni instalar dependencias en el host.

En Linux prepara el `.env` local del backend o el de Compose, según corresponda. Publica con modo 0600, bloqueo y creación sin reemplazo. Usa `LOGIN_ABUSE_HMAC_KEY` del entorno si ya se proporcionó, o genera una nueva para archivos nuevos con Auth. En otras plataformas se prepara el archivo manualmente con permisos y ACL restrictivos. Ante una interrupción que deje `.brixa-setup`, se retira solo después de comprobar que el asistente ya no se ejecuta.

Validación en Linux: cinco pruebas focalizadas y ejecución real de `npm run setup` en un frontend TS y un fullstack JS con PostgreSQL, Auth y Docker. Docker solo comprobó las versiones de las herramientas. Las ocho comprobaciones ordinarias pasaron, con 331/331 pruebas. Las suites especiales no se ejecutaron.

**I-06.3 — Base de datos y bootstrap local.** Setup usa `db:migrate` sobre las migraciones existentes de SQLite y PostgreSQL. Si un proyecto sin Auth aún no tiene migraciones, indica cómo generarlas. En PostgreSQL el operador conserva el aprovisionamiento con `ops/provision.sql`. Setup comprueba la conexión y los privilegios de ejecución, exige que ambas URL apunten al mismo destino y proporciona `MIGRATION_DATABASE_URL` solo a las operaciones puntuales que usan `table_owner` (S19). La credencial puede proceder de una fuente protegida que la inyecte al entorno de setup.

En Auth, `auth:bootstrap -- --if-needed` consulta la autoridad inicial antes de pedir credenciales. Si ya existe, continúa sin prompt. Si falta, reutiliza la entrada oculta y la protección transaccional del bootstrap existente (S21).

Validación en Linux: SQLite JS y PostgreSQL 17.4 TS con Auth ejecutaron migraciones y bootstrap real en una PTY con contraseña oculta. Una segunda ejecución continuó sin prompt en ambos motores. PostgreSQL comprobó también el estado pendiente sin credencial de migración y el rechazo de `app_exec` como migrador. Las ocho comprobaciones ordinarias pasaron, con 332/332 pruebas. Las suites especiales no se ejecutaron.

**I-06.4 — Compose, PostgreSQL y HTTPS.** En una terminal Linux, setup ofrece preparar Compose y verifica el daemon local. Aprovisiona exclusivamente un volumen nuevo reservado para este proyecto con confirmación expresa. Usa `ops/provision.sql` por stdin y `psql \password` con SCRAM-SHA-256. Verifica las identidades y privilegios por separado. Para instalaciones existentes comprueba la compatibilidad sin rotar contraseñas ni reasignar roles, y se detiene si no puede acreditar el estado.

El `.env` raíz privado contiene las credenciales Docker conforme a D-115. Compose conserva la asignación explícita a PostgreSQL y Express. Las migraciones y el bootstrap se ejecutan en contenedores puntuales de la imagen del backend con las variables de cada operación. SQLite usa el volumen generado y omite el bootstrap cuando no incluye Auth.

En fullstack con Auth, setup verifica certificados existentes o emite con mkcert y una CA ya disponible. Reutiliza el override D-114 sin reescribirlo. Mantiene manuales el acceso de Nginx a la clave y la confianza de la CA en el navegador. Si HTTPS queda pendiente, setup no publica HTTP. El backend independiente con Auth necesita el transporte HTTPS externo documentado.

Validación real en Linux con Docker Engine 28.3.3 y Compose 2.39.1: PostgreSQL 17.4 sin Auth y con Auth, SQLite con Auth, migraciones y bootstrap, repetición sin rotación, HTTPS con el override distribuido y emisión con mkcert sin instalar confianza. La inspección verificó que Express y su imagen no recibieron credenciales privilegiadas. Se conservó un volumen huérfano rechazado y se bloqueó una configuración que habría entregado esas credenciales al backend. Suites especiales no ejecutadas.

**I-06.5 — Recuperación y portabilidad.** En POSIX, setup cancela los grupos de procesos de npm y de las operaciones sin terminal. En Docker registra los trabajos puntuales mediante etiquetas del daemon. Si la operación se interrumpe, comprueba y acota la parada al trabajo de esa ejecución. Un trabajo anterior sin resolver bloquea el reintento. El bloqueo local muestra el PID cuando puede seguir activo. Un bloqueo abandonado y cualquier `.env` provisional requieren revisión manual.

SQLite reutiliza el volumen reservado por setup cuando la etiqueta lo vincula al mismo directorio, aunque aún falte el contenedor. PostgreSQL parcial conserva sus credenciales y volumen y requiere revisión del operador. Los errores de daemon y puerto ocupado indican cómo recuperar la ejecución sin publicar secretos ni eliminar recursos.

Validación Linux: concurrencia, bloqueo abandonado y cancelación de instalación con procesos reales de prueba. Se simularon pausas durante la publicación de `.env` y la migración. Con SQLite local y Docker reales se comprobó SIGTERM durante bootstrap y reejecución conservando datos. Docker real también comprobó cortes tras el aprovisionamiento SQL y tras el arranque, PostgreSQL parcial, socket inaccesible y conflicto de puerto. Las ocho verificaciones ordinarias pasaron con 332/332 pruebas. Suites especiales no ejecutadas.

macOS y Windows se revisaron por inspección, sin validación efectiva. En macOS, el modo POSIX por sí solo no acredita las ACL heredadas. En Windows, Node no expone comprobaciones adecuadas de DACL ni terminación equivalente del árbol de procesos. Ambos conservan la preparación manual del archivo de secretos y del flujo Docker.

**I-07 — Documentación generada.** Un único compositor genera el inicio rápido, la guía de desarrollo, la guía de Auth solo cuando se selecciona y la guía de despliegue cuando existe backend. Los README de fullstack remiten a esas guías. Se mantienen los procedimientos detallados de PostgreSQL en `ops/`. Se retiraron los README base duplicados y las instrucciones obsoletas de CORS y esbuild. La alternativa manual respeta la separación de credenciales de D-115 y el override local D-114. Compose conserva su comportamiento: no propaga `CORS_ALLOWED_ORIGINS` al backend.

Se generaron y validaron cuatro muestras aisladas sin instalar dependencias: fullstack SQLite con Auth, fullstack PostgreSQL con Auth, Docker, i18n y OpenAPI, backend PostgreSQL sin Auth y frontend independiente. Se verificaron enlaces y anclas, scripts contra manifiestos y exclusión de guías y referencias de capacidades ausentes. Las ocho comprobaciones ordinarias pasaron con 336/336 pruebas. Suites especiales no ejecutadas.

**Ejecución manual y CI propuesto.** Con Node 24, dependencias Brixa instaladas, Chromium con sandbox operativo, OpenSSL, Python 3, `libnss3`, npm accesible y Docker Compose v2 para A, ejecutar `npm run verify:auth-ui` en Linux. Los filtros `npm run verify:auth-ui -- A` y `npm run verify:auth-ui -- B` aíslan cada recorrido. `BRIXA_CHROMIUM` indica un binario alternativo. Propuesta pendiente de medir: un job Linux bajo demanda con caché npm y tope inicial de 30 minutos, sin añadir el recorrido a las matrices existentes.

**Riesgos:** introducir un router en fullstack con Auth agrega una dependencia nueva; debe mantenerse estrictamente desacoplada y accesible (gestión de `document.title`, foco al navegar y anuncios de cambio de ruta, D-090).

---

### T-014b1 — Motor RBAC, API administrativa y auditoría mínima

**Estado:** COMPLETADA [APROB]. El responsable aceptó ① catálogo, ② persistencia y bootstrap, ③ evaluación, ④ gobierno y delegación, ⑤ integración con Auth, ⑥ API de 16 operaciones y ⑦ selección y acreditación.
**Dependencias:** T-014a, T-014-0, T-018 y T-023.

**Procedencia:** Según el responsable [FUENTE], la investigación ⓪ del 2026-12-05 precedió a la aprobación A–G. Las propuestas de T-014-0 sobre delegación, automodificación, continuidad y evaluación por petición quedan resueltas para aplicación por D-121 a D-127. Se sustituye la exigencia de poseer operativamente lo que se concede (D-123). Quedan fuera el panel T-014b2, las invitaciones, multitenancy, RLS y la integración organizacional de T-014c/d.

**Objetivo y áreas:** Generar opcionalmente sobre Auth el motor de servidor, API administrativa y auditoría mínima mediante CLI, generador, plantillas backend y overlays. Véanse ARCHITECTURE.md §7 y SECURITY.md §4.

**Criterios de aceptación aplicados**, incluidas pruebas negativas y de seguridad.

| Bloque | Evidencia exigida |
|---|---|
| A · D-121 | Bootstrap atómico e idempotente incluso ante carreras. Principal permanente protegido. Recuperación independiente del rol y correo único sin restaurar autoridad ni iniciar sesión. Rechazo de cuentas inelegibles. |
| B · D-122 | Validación, sincronización idempotente y auditada, alta, retirada y reactivación sin privilegios accidentales. Rechazo de permisos desconocidos o inactivos y bloqueo de instancias incompatibles. |
| C · D-123 | Unión de múltiples roles compartidos y denegación por defecto. El principal administra roles con los permisos vigentes de su rol reservado sin ámbitos delegables propios. El delegado requiere una concesión completa aunque no necesite poseer el permiso operativo. Rechazo de toda asignación de capacidades de gobierno reservadas a roles ordinarios, incluso si la intenta el principal. Rechazo de ámbitos combinados, cobertura insuficiente y creación indirecta de administradores. |
| D · D-124 | Impedir automodificación directa e indirecta y degradación del principal. Demostrar revalidación tras espera, contención y rechazo atómico con conexiones reales independientes en PostgreSQL y SQLite en archivo. Los mocks no bastan. |
| E · D-125 | Recorrer rutas y fallar ante cualquiera sin clasificación pública o protección explícita. Verificar controles en servicios y casos de uso, permisos por petición, efecto en la siguiente, 401/403, Swagger y revocación de todos los afectados, incluida concurrencia con emisión y credenciales. |
| F · D-126 | Operaciones autorizadas e idempotentes, errores sin filtraciones, presupuesto y denegaciones independientes. Auditoría append-only sin secretos, rollback de cambio y revocación si falla la auditoría y ausencia de efectos de negocio ante rechazo. |
| G · D-127 | Paridad JS/TS y garantías por motor y transporte, preservación de Auth sin RBAC y ausencia de artefactos RBAC cuando se omite. |

**Acreditación exacta aceptada (D-053 y D-127).** Las cinco variantes incluyen Auth, RBAC y API Docs, sin i18n ni multitenancy. Fullstack usa `private`. Las proyecciones de §6.3 excluyen multitenancy. El inventario ejecutable es `VERIFIED_RBAC_VARIANTS` en `src/verified-variants.ts`. Las demás combinaciones RBAC generables siguen siendo experimentales.

| Variante | Modalidad | Lenguaje | Base de datos | Transporte | Docker |
|---|---|---|---|---|---|
| SV-1 proyectada | Backend | TS | PostgreSQL | Bearer | Sí |
| SV-6 proyectada | Fullstack | TS | PostgreSQL | Cookie | No |
| SV-7 | Fullstack | JS | SQLite | Cookie | No |
| Adicional A | Backend | JS | PostgreSQL | Bearer | No |
| Adicional B | Backend | TS | SQLite | Cookie | No |

**Evidencia local aportada y aceptada por el responsable [REP].** CI remota de estos cambios pendiente. El cierre documental y la actualización del inventario no incluyeron nuevas ejecuciones.

- Pruebas ordinarias 417/417 y auditorías de dependencias satisfactorias con umbral `moderate`.
- Generación 37/37 acumuladas. La primera ejecución aprobó las 32 de base y SV-1 y SV-6 proyectadas. Se detuvo en SV-7. Después de corregir su fixture se completó la cobertura de SV-7 y adicionales A y B. No hubo una ejecución única de las 37 sobre el estado final.
- Seguridad 15/15 en una ejecución integral de 674,94 segundos. Se detectaron 60/60 mutaciones, incluidas `rbac-request`, `rbac-origin` y `rbac-revocation` en cada una de las cinco variantes RBAC.

**Incidencias resueltas.** Vite 8.3.7 (GHSA-p4f5-76q4-ffq7) y Semver 7.8.6 (GHSA-rfgr-cjwv-66j6), conservando Semver 6.3.2 donde corresponde. La raíz deniega explícitamente el script de instalación de esbuild mediante `allowScripts`. Se normalizó el formato de plantillas y fragmentos generados, incluido `scripts/setup.mjs`. La fixture SQLite de SV-7 ahora rechaza el historial incompleto y usa las migraciones RBAC reales antes de añadir su migración de prueba. El arnés recupera del informe JSON de Vitest la aserción fallida y muestra el diagnóstico saneado.

---

### T-014b2 — Panel de administración

**Estado:** COMPLETADA. Contratos de lectura ① revisados y CI remota en verde según el responsable. Revisión focalizada de ② completada. Revisión de ③ completada. Aceptación manual de ④a confirmada por el responsable. El responsable aprobó la implementación, las validaciones funcional y visual y la acreditación integral local. También aceptó la excepción de macOS con Node 24 y la corrección de Nginx de D-066 en [cac8205](https://github.com/acjoell/brixa/commit/cac8205). Al cierre documental quedaba por confirmar la [CI #51149405583](https://github.com/acjoell/brixa/actions/runs/51149405583). La excepción anterior solo se aplica a la ejecución #51081364905.
**Aprobación:** Aprobado (alcance).
**Dependencias:** T-014b1, T-014a-ui.

**Alcance:** panel React solo en aplicación completa: usuarios, roles, matriz de permisos a partir del catálogo, asignaciones y configuración de la delegación existente. Modular, accesible, sencillo y personalizable.

**Áreas afectadas:** contratos RBAC y OpenAPI del backend, después plantillas de frontend y composición de T-017a-ui.

**① Contratos administrativos (B2-01 a B2-07):** directorio y detalle, permisos propios, autoridad contextual, metadatos de activación, titulares e impedimentos de eliminación, proyección conjunta de roles y permisos. Véanse D-126 y ARCHITECTURE.md §7.

**② Panel y usuarios:** overlay `admin-ui` solo en Fullstack con RBAC. Entrada desde el área autenticada, directorio por cursor, detalle, registro, activación, estado y asignaciones individuales. El directorio básico no proyecta roles ni acciones. Las acciones se consultan al abrir la fila y las asignaciones en la cuenta, sin consultas por cada fila. El detalle de rol conserva el retorno a la cuenta de origen.

**Evidencia local focalizada de ②:** build, lint y 91 pruebas en cada frontend JS y TS generado. Auth TS sin RBAC pasó 75 pruebas. Comparación en Chromium a 390 y 1280 px en claro y oscuro con respuestas locales de prueba. Se verificaron filtros, cursor, retorno a la cuenta, registro idempotente, bloqueo de doble envío, cambios de estado y asignaciones individuales. Sin nueva acreditación de backend ni CI de ②.

**③ Roles y permisos.** Listado y detalle, alta, renombrado, impedimentos de eliminación, borrado, permisos individuales, catálogo consultivo y administración de otros roles. La matriz usa la proyección conjunta y consulta la autoridad de una columna al seleccionarla para editar. La cobertura y los destinos proceden del contexto del servidor. Los titulares se consultan en el directorio de usuarios filtrado.

**Evidencia local focalizada de ③.** Build, lint y 105 pruebas por frontend JS y TS. Composición selectiva, inventario, arnés Auth, i18n y derivación verificados localmente. Chromium con respuestas locales de prueba a 390 y 1280 px en claro y oscuro. Se comprobaron las cinco vistas, nueve mutaciones, impedimentos de eliminación, acceso a titulares y desplazamiento de la matriz. Sin nueva acreditación de backend ni CI de ③.

**④a.** El responsable validó el proyecto JS con SQLite, cookies, RBAC y API Docs, incluidas las denegaciones 403 al delegado y la persistencia tras reiniciar los servicios. Se revisaron menús, diálogos, foco, mensajes, traducción del catálogo nativo, matriz y continuidad de edición. La cobertura de cada destino tiene su propia vista. Chromium local con build de producción y SQLite real a 390 y 1280 px, claro y oscuro, con 12 roles y 63 permisos. Sin consultas por fila ni escrituras duplicadas en los recorridos observados.

**UX-12 y UX-13 aprobados e implementados.** Proyección opcional de roles en el directorio y aviso de inactividad de Auth con consulta pasiva y renovación explícita. Contratos focalizados en PostgreSQL y SQLite, cookies y Bearer, con reloj controlado. Frontend con y sin RBAC. Chromium con SQLite en ambos temas a 390 y 1280 px.

**VER-02 aprobado e implementado.** D-125 conserva sesiones de delegados con cobertura previa del permiso operativo en cada ámbito relacionado sobre destinos no protegidos. Siempre revoca a titulares. Contratos de gobierno y HTTP en PostgreSQL con TS y SQLite con JS, incluidas contención, reversión y auditoría. Pepito con Viewer y Support sobre Reader conserva la sesión tras altas y bajas cubiertas por él o por el principal, con cookies y Bearer. Se verificó 401 tras cambios fuera de cobertura. Pendiente la acreditación integral.

**Aceptación manual.** El responsable confirmó los recorridos representativos JS/SQLite y TS/PostgreSQL de Auth, RBAC, delegación, VER-02, expiración, renovación explícita, persistencia y reinicio. La aceptación manual no amplía D-053 ni D-127.

**UX-14 a UX-18.** La consulta de sesión comienza sin demora. El indicador aparece tras 250 ms si sigue pendiente. El disparador del menú permite abrir y cerrar, y el detalle agrupa el UUID y la copia en Información técnica. En Auth, la marca e Inicio enlazan a la entrada correspondiente, con preferencias agrupadas y cierre de sesión en el espacio de trabajo. La ruta protegida `/app/password` aplica D-108 con el POST existente. Ante 401 comprueba la sesión pasivamente y tras 204 solicita un nuevo inicio de sesión. Sin recuperación autónoma.

**Evidencia focalizada.** Chromium sobre builds con Auth UI A y B por HTTPS, incluido cambio de contraseña. En el build temporal de TS con SQLite, RBAC e i18n se comprobaron el menú por teclado y puntero, foco, información técnica, navegación y ausencia de desbordamiento a 390 y 1280 px en claro y oscuro. El cambio de contraseña produjo un único POST ante doble envío, invalidó una segunda sesión y permitió acceder con la nueva contraseña.

**Acreditación local del 22 de diciembre de 2026.** Linux, Node 24.22.1, npm 11.19.1. 420 pruebas de raíz, build, lint, tipos, formato, derivación, sincronización y auditoría de raíz sin vulnerabilidades. Pruebas focalizadas de frontend en TS con RBAC e i18n (119) y JS sin RBAC (86). Tras los ajustes de las aserciones y las guías se comprobaron de nuevo las 28 pruebas de rutas por lenguaje y las siete de documentación por variante.

- `VERIFY_SCOPE=full npm run verify:all` acreditó frontend TS y se interrumpió en frontend JS por un 503 del servicio de auditoría de npm. Se completaron con `verify:generated` las 36 variantes sin PASS, con auditoría en el umbral original. Los dos informes de generación reúnen 37 PASS distintos sin repetir aprobados (32 base y cinco RBAC). No fue una ejecución ininterrumpida.
- `VERIFY_SCOPE=full npm run verify:security` completó 15/15 variantes y detectó 60/60 mutaciones en 621,17 segundos. `verify:auth` aprobó sus cuatro variantes. `verify:auth-ui` aprobó A y B tras corregir la expectativa obsoleta de la ayuda de activación en español y cubrir el aviso diferido y el cambio de contraseña. i18n V1–V4 superado en A.
- Se mantiene el inventario exacto de D-053 y D-127. Fullstack TS con PostgreSQL, RBAC, cookies, aplicación privada, API Docs e i18n sigue experimental.

**Evidencia local focalizada de ①:** 60 pruebas del inventario, catálogo y persistencia. Contratos `permission-http` (cookies y Bearer) y `rbac` en PostgreSQL 17.4 y SQLite persistente con JS y TS. Se comprobó la sincronización ante un permiso previamente inactivo, la revocación del principal, la visibilidad restringida, la paginación y las acciones contextuales sin consumir la cuota por acciones no disponibles. Sin acreditación integral adicional ni pruebas de vistas.

**[CI #51081364905](https://github.com/acjoell/brixa/actions/runs/51081364905) sobre [5e6012a](https://github.com/acjoell/brixa/commit/5e6012a6482e2a366edf36912caf25958099666e).** Al consultar, 7 de 9 jobs aprobados (Ubuntu con Node 24 y 26, Windows con Node 24 y 26 en ambos grupos A y B, macOS con Node 26). [macOS con Node 24](https://github.com/acjoell/brixa/actions/runs/51081364905/job/157759179255) en cola, sin ejecutar por falta de runner según el responsable, quien aceptó expresamente la excepción. Full Scope con Docker y PostgreSQL omitido en el push. La ejecución figuraba en cola, sin conclusión global. Se conserva la acreditación local y el inventario de D-127.

**Acreditación final de v0.3.0.** Tras el timeout de Ubuntu con Node 26 en #51149405583 se ajustó a 10 s únicamente el caso TypeScript de inventario de rutas. La [CI final #51152630177](https://github.com/acjoell/brixa/actions/runs/51152630177) de [fae8d93](https://github.com/acjoell/brixa/commit/fae8d9375a4ffc20331ebe07406c50ba163b3ae2) finalizó con éxito. Pasaron los ocho jobs de prueba con Node 24 y 26 en Ubuntu, macOS y Windows (grupos A y B). Full Scope con Docker y PostgreSQL se omitió en ese push. La excepción previa de macOS no fue necesaria en esta ejecución. El cierre posterior solo modifica documentación.

**Criterios de aceptación:** JavaScript y TypeScript; accesible (tablas, formularios y diálogos); usa el motor de T-014b1; ningún control depende solo de ocultar elementos en la interfaz.
**Pruebas positivas:** crear un rol y asignarle permisos del catálogo; asignarlo a un usuario.
**Pruebas negativas:** acceso directo a rutas del panel sin permiso; operaciones administrativas por la API con una credencial sin permiso; el panel no ofrece crear identificadores de permiso arbitrarios.
**Verificaciones:** compilación, lint, pruebas de componentes (INV-06), recorridos automatizados en Chromium y aceptación manual del responsable.

**Riesgos:** un XSS o un CSRF contra este panel equivale a una escalada de privilegios. Es la pieza con mayor coste de mantenimiento si JavaScript y TypeScript se duplican.

---

### T-014c — Multitenancy con PostgreSQL RLS

**Estado:** HABILITADA, sin iniciar. Dependencias cumplidas. La comprobación de sintaxis RLS en Drizzle Kit forma parte de la implementación futura.
**Aprobación:** Aprobado (alcance y arquitectura en D-064 y D-094 a D-097). **No depende de RBAC.**
**Dependencias:** T-014a, T-014-0, T-018. Decisiones consolidadas en D-080 a D-097. La composición de backend requerida ya está disponible (D-069).

**Objetivo:** aislamiento obligatorio por organización en PostgreSQL mediante Row-Level Security (RLS) para todas las variantes con multitenancy. SQLite no tiene multitenancy en esta etapa (D-064, D-094).

**Requisitos de identidad y acceso:** autenticación de Brixa **o una identidad externa verificada**. Sin RBAC activo, concesiones de acceso organizacionales N:M con ciclo de vida gobernado por `revoked_at` y unicidad parcial (D-080, D-081), sin roles fijos `owner/member` (D-083). Organización seleccionada por petición y validada contra la BD comprobando la vigencia de la concesión; propagación estrictamente explícita de `ActorContext` sin ALS (D-080). Administración de plataforma separada sin bypass genérico de RLS ni acceso global automático (D-084). La integración con identidad externa depende de la decisión de T-014-0 (ver «Cuestiones abiertas»).

**Alcance consolidado (D-094 a D-097):**
- **Roles y privilegios de base de datos (D-094):** separación estricta entre `app_exec` (ejecución sin superusuario, sin `BYPASSRLS`, sin propiedad de tablas protegidas, sin DDL/TRUNCATE, solo DML acotado) y `table_owner` (migraciones). Credenciales independientes (`DATABASE_URL` y `MIGRATION_DATABASE_URL`). Aprovisionamiento documentado para entornos administrados. Fallo explícito si no se garantizan los privilegios; nunca desactivar RLS.
- **Contexto organizacional transaccional y pooling (D-095):** contexto fijado exclusivamente mediante `SELECT set_config('app.current_organization_id', ?, true)` con `is_local = true`, parámetros enlazados y transacciones Drizzle (`tx`). Una organización por transacción. Paso estrictamente explícito de `tx` como argumento en servicios sin `AsyncLocalStorage`. Denegación por defecto (cero filas ante contexto ausente o vacío). Operaciones globales desacopladas de las organizacionales. Agregaciones multiorganización mediante consultas independientes y autorizadas sin bypass general de RLS. Compatibilidad con pooling por transacción (PostgreSQL limpia automáticamente la variable GUC al terminar la transacción). Limitación documentada: RLS no sustituye la prevención de inyección SQL.
- **Políticas RLS e integridad relacional (D-096):** clasificación explícita entre tablas globales y organizacionales. Tablas organizacionales con columna `organization_id` obligatoria y `FORCE ROW LEVEL SECURITY`. Políticas `USING` y `WITH CHECK` con expresión segura `NULLIF(current_setting('app.current_organization_id', true), '')::uuid`. Prohibición de `USING (true)`. PK simples por defecto. Claves foráneas compuestas con `organization_id` (`FOREIGN KEY (organization_id, parent_id) REFERENCES parent_table(organization_id, id)`) para garantizar aislamiento entre entidades organizacionales. Restricciones UNIQUE por organización. Restricción de `TRUNCATE`, `COPY FROM`, vistas obligatoriamente con `security_invoker = true` y funciones `SECURITY DEFINER` acotadas con `search_path` seguro. Autorización efectiva y RBAC en Express, aislamiento de filas en PostgreSQL. Extensibilidad modular para nuevos módulos sin tocar el núcleo de seguridad.
- **Verificación estructural, rendimiento y auditoría (D-097):** auditoría estructural automática de catálogos PG (`pg_tables`, `pg_roles`, `pg_policies`) y pruebas de concurrencia que bloquean CI ante fallos críticos; benchmarks de rendimiento en laboratorio aislado con `EXPLAIN (ANALYZE, BUFFERS)` y métricas p50/p95 sin variante pública multitenant sin RLS; auditoría operativa de seguridad centralizada correlacionada por `requestId`; y auditoría de acciones de negocio transversal para Auth append-only en la misma transacción sin permisos UPDATE/DELETE para `app_exec`.

**Entregables:**
1. Patrón reutilizable de acceso a datos con contexto transaccional en Drizzle.
2. Dos niveles obligatorios de documentación técnica para desarrolladores (D-097): guía práctica breve (ejemplos de tablas organizacionales, operaciones transaccionales y auditoría de acciones) y referencia técnica (políticas, permisos, amenazas, pruebas, garantías y limitaciones).
3. Pruebas negativas y de concurrencia reutilizables.
4. Auditoría estructural de tablas, roles y políticas RLS que inspecciona catálogos de PostgreSQL y bloquea CI ante fallos críticos.
5. Evaluación de rendimiento representativa en laboratorio aislado: cargas realistas, comparación con/sin RLS, índices en `organization_id` y análisis sistemático de planes de ejecución (`EXPLAIN (ANALYZE, BUFFERS)`).
6. Infraestructura de auditoría operativa de seguridad y auditoría de acciones de negocio append-only integrada con transacciones.

**Áreas afectadas:** **[L]** overlay `database-postgres` (ts y js), `compose.postgres.yaml` y variante fullstack (roles de base de datos en el arranque del contenedor: por determinar). **[I]** CLI y generador. Rutas nuevas: por determinar.

**Criterios de aceptación:**
- La aplicación se conecta exclusivamente con el rol `app_exec` sin privilegios; una prueba falla si el rol es superusuario, propietario de tabla o tiene `BYPASSRLS`.
- Una tabla del registro organizacional sin RLS habilitado y forzado, o sin política, o con política permisiva abierta (`USING (true)`), hace fallar la auditoría estructural y bloquea CI.
- Los controles negativos del arnés detectan la eliminación de una política y la conexión con un rol privilegiado.
- Se entregan pruebas de rendimiento representativas en laboratorio aislado que comparan escenarios con y sin RLS, validando que los índices definidos eviten escaneos secuenciales innecesarios mediante análisis de planes de ejecución (`EXPLAIN (ANALYZE, BUFFERS)`).
- La auditoría operativa registra accesos denegados con correlación de peticiones; la auditoría de acciones persiste eventos atómicamente y rechaza modificaciones/borrados.
- Se entregan la guía práctica breve y la referencia técnica para desarrolladores.

**Pruebas positivas:** cada organización lee y escribe sus datos; cambio de organización activa con concesión de acceso válida; operaciones transaccionales con contexto local; registro atómico de acciones de negocio.
**Pruebas negativas (SECURITY §11):** usuario de una organización lee, modifica o elimina datos de otra; envía un identificador de organización propio; asocia entidades de organizaciones distintas (violación de FK compuesta); consulta sin contexto o con contexto vacío (cero filas); contexto residual tras reutilizar una conexión del pool; exportaciones y agregados; cambio a una organización sin concesión de acceso; concesión de acceso retirada; intento de conexión con rol privilegiado; intento de manipulación de variable GUC; intento de `UPDATE` o `DELETE` sobre la tabla de auditoría.
**Verificaciones:** requieren PostgreSQL, por tanto el ámbito `full` (Linux). No se verifica en Windows ni macOS. Incluye ejecución de pruebas de rendimiento con/sin RLS y análisis de planes de ejecución (`EXPLAIN ANALYZE`).

**Riesgos y limitaciones:** **RLS no protege frente a SQL arbitrario ni inyección SQL** (reportado en INV-04a e INV-04b): es defensa en profundidad contra filtros olvidados, y el servidor sigue siendo responsable de autenticar al actor, validar su acceso y establecer el contexto. El aislamiento solo cubre tablas registradas y el acceso que pasa por el patrón generado. Tareas en segundo plano, cachés, archivos y vistas del desarrollador quedan bajo su responsabilidad. En bases gestionadas, el desarrollador debe crear los dos roles. Comprobación de soporte de sintaxis de políticas RLS en el Drizzle Kit fijado: pendiente en implementación. Sobrecoste de rendimiento de RLS en consultas complejas o filtros masivos sin los índices adecuados.

---

### T-014d — Integración de RBAC con multitenancy

**Estado:** BLOQUEADA (por T-014c)
**Aprobación:** Propuesto. Tarea nueva que evita que multitenancy dependa de RBAC.
**Dependencias:** T-014b1, T-014c.

**Objetivo:** cuando ambas capacidades están activas, los roles y permisos pasan a ser por organización, se asignan a la concesión de acceso y sustituyen a los roles fijos de la concesión básica (si se aprueban).

**Áreas afectadas:** las de T-014b1 y T-014c; panel de T-014b2 si procede (por determinar en T-014-0).

**Criterios de aceptación:** un administrador de una organización no ve ni modifica roles de otra; la combinación solo se declara soportada tras `verify:security` (SV-1 y SV-6).
**Pruebas positivas:** un rol por organización con sus permisos.
**Pruebas negativas:** administrador de la organización A edita un rol de B; asigna a un usuario de B un permiso de A; el último administrador de una organización no puede dejarla sin administrador.
**Verificaciones:** `verify:security` (ámbito `full`).

**Riesgos:** la forma del esquema con y sin multitenancy se fija en T-014-0; si no se decide allí, esta tarea obliga a reescribir las tablas de RBAC.

---

### Extensiones futuras de Auth (D-111)

**Dirección aprobada en D-111, D-131 y D-132.** T-024 y el alcance inicial de T-025 completados y aceptados por el responsable (D-136 y D-137). Verificación focalizada satisfactoria en `89bcf20`, `caf0944` y `2c38bb6`. La aceptación no amplía las variantes acreditadas de D-053. T-026 y T-027 aceptadas. T-028 aceptada en su alcance focalizado. T-014a está completada. Conservar las garantías de Auth v1 y reutilizar sesiones y auditoría. Cada ampliación requiere diseño aprobado y evidencia por variante. La numeración identifica tareas, sin imponer una cadena lineal.

| Tarea | Alcance de v0.3.x y decisiones pendientes |
|---|---|
| T-024 | **Identidad y vinculación (aceptada, D-136).** Mantener la identidad interna estable, independiente de identificadores, métodos y concesiones. Preservar el gobierno de sesiones y permisos de Brixa. Verificar titularidad antes de vincular, prevenir colisiones y apropiación de cuentas y rechazar fusiones automáticas por coincidencia de correo. Sin requisito telefónico. |
| T-025 | **Métodos (alcance inicial aceptado, D-137).** Correo y contraseña con Google opcional mediante openid-client 6.9.1 (D-131). Integrar con identidad, sesiones y RBAC propios, sin sustituir sesiones por tokens del proveedor. Facilitar extensiones futuras sin añadir otras redes sociales sin demanda justificada. La evaluación de passkeys queda pospuesta fuera de v0.3.x. |
| T-026 | **Registro público opcional.** Alta expresa con Google en Fullstack público, por defecto desactivada. Sin privilegios. Sesión propia tras alta explícita con Google. Autorregistro local pospuesto. |
| T-027 | **Recuperación administrada.** Enlaces privados emitidos por el principal en Fullstack. Recuperación privilegiada local vigente. Sin comunicaciones automatizadas. |
| T-028 | **MFA opcional.** Aplicar el [contrato TOTP de INV-12](../../docs/t028.md) sobre ambos métodos y recuperación sin correo ni SMS. WebAuthn queda como alternativa a evaluar según necesidad, sin adelantar passkeys. Preservar sesiones, revocación y auditoría. Distinguir un método de inicio de sesión de un segundo factor. Perfil y biblioteca según D-141. |

**Evidencia focalizada de T-024 y T-025.** Fullstack con cookies. PostgreSQL TS privado con RBAC, SQLite JS con portada pública sin RBAC y contraste del backend SQLite TS con RBAC. Usar bases desechables migradas y copiar `scripts/fixtures/external-identity.js` y `scripts/fixtures/google-oidc.js` al backend para ejecutarlos en ese orden con BRIXA_FIXTURE=disposable. Las composiciones RBAC del ejercicio incluyen API Docs. El proceso de prueba PostgreSQL usa BRIXA_FIXTURE_OWNER para las operaciones privilegiadas, nunca el servidor de la aplicación.

- Identidad, titularidad concurrente, exclusión del principal, recuperación y cambio de correo con RBAC, revocación, rollback, protección de auditoría y rechazo de cuentas activas sin contraseña. Comprobaciones de privilegios PostgreSQL y conservación de una fila histórica al migrar SQLite. Drizzle Kit sin diferencias en los dos proyectos principales.
- Proveedor simulado y firmas RSA reales. 18 solicitudes de canje por backend con RBAC y 16 sin RBAC, incluidas respuestas inválidas. Rechazos por firma, algoritmo, issuer, audiencia, azp, nonce, vigencia, PKCE, estado, navegador, parámetros ambiguos, identidad desconocida y replay. Consumo concurrente con un único canje. Logout y deshabilitación durante vinculación, recuperación durante canje y retirada de permiso con RBAC.
- Dos composiciones principales con build y lint del frontend, 30 pruebas de AuthApp por composición, control i18n donde aplica y 5 pruebas de documentación API por backend. CLI con 44 pruebas de preguntas y opciones y 3 de composición y rechazo. Sincronización JS/TS, typecheck del CLI y backends TS, build del backend PostgreSQL y lint de los backends principales. Auditoría npm de ejecución en ambos backends sin avisos en la resolución comprobada (jose 6.3.1 y oauth4webapi 3.8.9).
- **[Recorrido real de Google en 2c38bb6](../../docs/google-oidc.md).** Fullstack TS privado, PostgreSQL 17.4, cookies, RBAC, HTTPS con Compose, sin i18n ni API Docs. El responsable operó el navegador. Se contrastaron API, eventos, sesiones y registros del entorno temporal. Vínculo y revocación, dos accesos Google, UUID y autoridad conservados, cierre explícito, retirada y rechazo posterior sin alta implícita. Sin indicadores de filtración en la revisión acotada.
- **Límites.** Cancelación indicada por el responsable sin retorno 409 observado. Falta corroborar access_denied real. Sin acreditación integral de variantes nuevas ni de Compose. El acceso exclusivamente Google requiere activación y recuperación aprobadas y verificadas. Se mantiene el alta administrada.

**T-026 y T-027 · INV-11.** Implementadas conforme a D-138 a D-140. [Verificación focalizada](../../docs/t026-t027.md) en PostgreSQL TS y SQLite JS/TS. La limitación de contraseña de la evidencia histórica anterior corresponde al alcance inicial. Aceptación definitiva. Verificada la migración PostgreSQL desde 0005 y la recuperación posterior, con los límites del informe. Completados los cuatro recorridos reales en JS SQLite RBAC con el contrato anterior. Acceso directo tras alta probado por separado con proveedor simulado. Acceso directo tras alta verificado también con Google real en el proyecto de T-028. Sigue pendiente la acreditación integral. Ninguna de estas comprobaciones acredita MFA.

**T-028 · INV-12.** [Implementación y evidencia](../../docs/t028.md) de TOTP opcional. Se verificaron cookies en TS PostgreSQL con RBAC, Bearer en JS SQLite sin RBAC, OIDC firmado simulado, recuperación, rotación y composición de Account settings. Cierre funcional aceptado. En Fullstack TS PostgreSQL con RBAC se comprobó el alta con sesión directa, la inscripción por QR y el acceso por Google y por contraseña con TOTP. Reinscripción real con respaldo omitida por decisión del responsable. Acreditación integral por variante pendiente. Sin modificación del inventario acreditado.

**Consolidación final de Auth.** La observación de cero contraseñas y cero sesiones es compatible con la revocación tras inscribir el factor y con el desafío previo a la segunda prueba. En TS SQLite con cookies, sin RBAC, se amplió temporalmente la fixture google-oidc.js en modo totp con bootstrap y proveedor simulado con firma real. Para el mismo UUID con passwordHash nulo, Google sin factor devolvió 204 y sesión persistida. Con factor devolvió 202, sin sesión ni nuevo login_succeeded hasta el TOTP válido. En ambos casos se comprobó el UUID en /session, acceso a /recovery/status, logout auditado y rechazo posterior. Sin cambio de seguridad.

Account settings separa métodos y seguridad. Acciones bajo demanda, entrada TOTP única y respaldos en lista. Build, lint, i18n y AuthApp en cuatro frontends generados (TS y JS mixtos con alta y MFA, TS local y JS Google exclusivo sin alta ni MFA). Chromium con respuestas sintéticas a 360, 768 y 1366 px, español claro e inglés oscuro. Sin desbordamiento horizontal de página. Comprobados foco, teclado, errores, carga, copia exacta con portapapeles simulado y entrada de seis cifras en bloque. Pegado nativo sin confirmar en el navegador aislado. Estos datos complementan la evidencia real anterior y mantienen sus límites.

**Alcance diferido de D-111.** Se conserva el historial de identificadores (correo, teléfono y nombre de usuario), OTP y canales opcionales. En v0.3.x quedan fuera inicio de sesión y verificación por teléfono, OTP por SMS, proveedores SMS, recuperación autónoma por correo o SMS, SMTP, correo transaccional y comunicaciones automatizadas. Las aplicaciones pueden usar teléfonos y correos como datos de negocio.

---

### T-030 — Consolidación modular y ejercicio de extensión

**Estado:** COMPLETADA. Investigación A–D concluida según el responsable. El ejercicio de D reprodujo un 204 tras revocar solo la sesión, un 403 al retirar permiso y rollback ante un evento ajeno al catálogo. El incremento ① implementa exclusivamente C3 y C4 (D-134 y D-135).

**Evidencia focalizada de ① (2026-12-26).** Node 24.22.1. En backends desechables con RBAC se verificaron PostgreSQL 17 y SQLite en JS y TS. Sin RBAC se probaron PostgreSQL TS y SQLite JS. Ambos transportes en cada backend con los guards del servidor. Compilación de los tres TS, lint focal de los seis y derivación sincronizada. 30 pruebas del repositorio (14 de composición, rutas e inventario y 16 seleccionadas del generador). En la revisión final pasaron 25 pruebas SQLite TS de sesiones, HTTP, administración, auditoría y migración y una de HTTP RBAC PostgreSQL JS con `app_exec`.

Para reproducir el contrato en un backend temporal, declarar `business.demo.saved` según ARCHITECTURE, generar y revisar la migración y copiar `scripts/fixtures/business-operations.js` a la raíz del backend. Ejecutar `node --import tsx business-operations.js` en TS o `node business-operations.js` en JS. La prueba migra una base vacía. PostgreSQL requiere `BRIXA_TEST_BUSINESS_POSTGRES_URL` de `table_owner` y `BRIXA_TEST_RBAC_APP_PASSWORD` para la misma base desechable aprovisionada. SQLite usa un archivo nuevo. Usa una fila de prueba como recurso y aísla la retirada de permiso bajo `lockAffected` para distinguirla de la invalidación simultánea de sesiones.

Se comprobaron ambos órdenes frente a logout y retirada de permiso, identidad, expiración, cuenta deshabilitada, idempotencia, rollback y restricciones SQL. Una migración adicional TS retiró el evento y añadió otro conservando las 21 filas previas en cada motor. SQLite rechazó el SQL de reconstrucción sin protecciones. El ejercicio no incorpora dominio permanente, no amplía D-127 ni acredita combinaciones de extremo a extremo. Quedan fuera CI, matrices generales y la incidencia de INSERT de D. T-030 sigue abierta.

**Incremento ② · Implementado con verificación focalizada (2026-12-26).** Aplica D-129 y conserva D-134 y D-135. Se corrigieron las indicaciones de RBAC según selección, los puntos de extensión del frontend y los ejemplos de acceso a datos y rutas en las guías generadas.

- **PostgreSQL 17.** No se recuperó la sentencia original de D. En una base nueva con el aprovisionamiento del proyecto, Drizzle 0.45.4 generó `insert into "t030_items" ("id", "name", "state") values ($1, $2, default)`. Con INSERT solo en id y name y SELECT solo en id, app_exec recibió 42501 tanto sin RETURNING como con RETURNING id. Omitir state de la lista y pedir RETURNING state también dio 42501. La sentencia parametrizada limitada a id y name con RETURNING id confirmó la fila y el valor predeterminado draft. Sin cambios de privilegios. Para repetir, copiar `scripts/fixtures/postgres-insert.js` a un backend PostgreSQL desechable con dependencias instaladas y ejecutar `node postgres-insert.js` antes de migrar, con `BRIXA_TEST_INSERT_POSTGRES_URL` del propietario y `BRIXA_TEST_RBAC_APP_PASSWORD` de la misma base nueva. Compiló un callback TS con tx.execute en PostgreSQL y el backend TS con Auth en SQLite.
- **OpenAPI.** Cinco pruebas por lenguaje con Swagger habilitado en las composiciones con RBAC. En otro backend TS sin RBAC se confirmó el fallo por ausencia de POST /api/{site}/items/{id} en dos routers anidados y el éxito al declarar la operación. Los montajes opacos o tardíos requieren evidencia separada según ARCHITECTURE §6.
- **Frontend.** Compilación, lint focalizado y 87 pruebas de Auth y 4 de administración por frontend con RBAC (JS privado y TS público con i18n). Claves i18n verificadas. Una prueba adicional de renderizado por lenguaje añadió temporalmente ruta y enlace desde navigation y comprobó el acceso con sesión y su ausencia durante la comprobación o sin sesión. TS privado sin RBAC compiló y pasó 3 pruebas de navegación.
- **Repositorio.** Pasaron las selecciones de 11 pruebas de documentación, OpenAPI e inventario de rutas, 16 de generación frontend y documentación y 10 de inventario de derivación. Las selecciones se solapan. También pasaron TypeScript, lint y formato focalizados, sincronización y revisión de espacios. Sin CI, matriz general ni validación visual en navegador. No se amplía D-127.

**Incremento ③ · Cierre aceptado (2026-12-26).** Se generaron desde el código de 656668e dos proyectos fullstack privados con Auth, cookies, RBAC y API Docs, sin Docker ni i18n. TS/PostgreSQL y JS/SQLite ya figuran en VERIFIED_RBAC_VARIANTS (D-127). Se reutilizaron dependencias locales y se crearon bases desechables. La comparación con una nueva generación tras editar las guías confirmó los puntos de composición de ARCHITECTURE §3. Reservas y el arnés HTTP quedaron fuera del producto.

- **Persistencia.** Se generó y revisó 0017_reservations por motor. La fixture aplicó las migraciones con Drizzle y sincronizó el catálogo. En PostgreSQL 17 pasaron los controles de identidad, privilegios de Auth y RBAC y catálogo. Con app_exec funcionó INSERT parametrizado de id y owner_id con state predeterminado active. Nombrar state con DEFAULT, actualizar owner_id o borrar devolvió 42501. La consulta original de D no está disponible. No cambiaron las concesiones existentes. En SQLite se repusieron WITHOUT ROWID y los tres triggers. Pasaron la reserva de escritura BEGIN IMMEDIATE, el rechazo de REPLACE, la segunda ejecución con db:migrate, foreign_key_check sin filas e integrity_check con ok. El directorio del backend produjo un aviso de permisos dentro de la raíz temporal privada.
- **C3 y C4.** Se adaptó scripts/fixtures/business-operations.js al permiso reservations.cancel, declarando también business.demo.saved solo para la prueba. Pasó en ambos motores con cookies y Bearer internos, incluidos contexto alterado, sesión y permiso revocados, orden inverso con bloqueo observado, eventos internos o no declarados, rollback y rechazo de UPDATE y DELETE. Antes del bootstrap se retiró el rol ordinario temporal de la fixture, incompatible con el estado previo al principal.
- **Integración.** 16 respuestas HTTP esperadas por motor sobre el servidor generado montado en loopback. Lectura propia, 201 al crear, 204 al cancelar, 401 sin sesión o tras revocación, 403 por permiso o falta de cabecera CSRF, 400 por identidad inyectada o UUID inválido, lista ajena vacía y 404 al cancelar recursos ajenos o repetir. Un trigger temporal forzó 500 y conservó la reserva activa sin evento adicional. Se cotejaron actor, recurso, correlación y ambos eventos. En PostgreSQL se observó además la espera real de la cancelación HTTP con pg_blocking_pids. Revocar la sesión dio 401 y retirar solo la concesión bajo bloqueo dio 403, sin transición ni evento. Se aisló la retirada de permiso para distinguirla de la revocación de sesiones administrativa.
- **API Docs.** Las tres operaciones ausentes fallaron en ambos lenguajes. Al documentar GET y POST de /v1/reservations y POST de /v1/reservations/{id}/cancel pasaron 5/5 por lenguaje. Swagger devolvió 401, 403 y 200 según sesión y swagger.read. Montajes tardíos u ocultos necesitan pruebas específicas.
- **Frontend.** Compilaron ambos frontends y pasó el typecheck del backend TS. Chromium 159 headless en TS/PostgreSQL con HTTP local de desarrollo comprobó redirección, login, administración de usuarios, enlace privado, lectura, alta, 404 ante estado desactualizado, recuperación, cancelación, logout y pérdida de acceso (login y 401). Se observaron los títulos previstos Sign in y Workspace y foco en route-heading. Sin recorrido de navegador JS, auditoría visual ni acreditación adicional de despliegue.
- **Guía y alcance.** docs/development.md incluye el recorrido por motor y lenguaje con RBAC. Pasaron 9/9 pruebas de documentación por variante, typecheck del repositorio, ESLint y Prettier focalizados. Se cubre el criterio de reproducción sin regresiones bloqueantes observadas. El responsable aceptó el cierre dentro de este alcance. La evidencia experimental del módulo no amplía el inventario ni acredita productos reales. La validación con productos corresponde al cierre de etapa. No se exige matriz general ni CI específica para este criterio de T-030. Se mantienen las reglas de publicación y el ciclo de esquemas pospuesto.

- **B · Organización y límites.** Contrastar la organización existente y los puntos de extensión con las necesidades de un módulo nuevo. Identificar qué archivos del núcleo habría que tocar, dependencias necesarias y evitables, límites comprobables y carencias demostradas. Entregar un mapa y propuestas mínimas para revisión, sin fijar de antemano carpetas, interfaces, persistencia ni registro de módulos.
- **C · Integración.** Distinguir declaración y sincronización de permisos de la protección efectiva de las rutas. Examinar el paso explícito de `ActorContext`, autorización del recurso, persistencia, revalidación y auditoría transaccional. Aprovechar los contratos de Auth y RBAC sin duplicar controles ni exponer detalles innecesarios al negocio.
- **D · Ejercicio práctico.** Tras aprobar el alcance, validar un módulo protegido ilustrativo fuera de la generación predeterminada. Documentar el recorrido, cambios manuales, tiempo hasta la primera operación y evidencia positiva y negativa, incluida la reversión ante un fallo de auditoría. Registrar limitaciones y comprobar que las variantes afectadas conservan sus garantías.

**Cierre:** Poder explicar y reproducir la incorporación de un módulo de negocio sin convertirlo en requisito de Brixa. Justificar con el ejercicio cualquier cambio arquitectónico propuesto.

### T-031 — Calidad del frontend generado

**Estado:** COMPLETADA. El responsable aceptó la implementación, la evidencia focalizada y las limitaciones indicadas a continuación. Alcance de D-130 y D-133 según el grupo 2 del [roadmap](ROADMAP.md#consolidación-v03x). Se mantienen el diseño de T-029, las rutas y los controles de Auth y Administración.

- **Responsive y accesibilidad.** Ajustes de controles táctiles, campos y diálogos. Regiones desplazables con nombre y acceso por teclado, jerarquía de encabezados y etiquetas por rol. La matriz desplaza el control enfocado a la vista. A 768 px, Tab dejaba el tercer enlace y su botón parcialmente fuera del área visible. Los errores asociados a los campos usan regiones de anuncio cortés para conservar la alerta general después del botón de envío.
- **Metadatos.** Títulos y descripciones por vista e idioma. Sin origen explícito se genera `noindex, nofollow`. Solo para portadas públicas se ofrece un origen HTTPS opcional. Activa URL canónica, Open Graph, robots.txt y sitemap limitado a la raíz. La configuración `+seo` sigue siendo experimental según D-053. La SPA comparte HTML inicial. React retira los metadatos de portada y aplica `noindex` fuera de la raíz. La guía generada explica cómo complementar esta directiva mediante cabeceras del servidor para rastreadores sin JavaScript. La indexación no protege datos. El SEO avanzado queda separado.
- **Evidencia local (Node 24.22.1).** Pasaron 73 pruebas de opciones, prompts, entrada y variantes, 32 de generación seleccionadas, tipos, lint y formato del CLI modificado y sincronización de React, i18n, Auth UI y Admin UI. Build y lint del frontend independiente TS con origen y JS sin origen, ambos sin i18n. En Fullstack se verificó solo el frontend de TS privado con PostgreSQL y JS con portada indexable y SQLite, ambos con Auth, cookies, RBAC, API Docs e i18n, sin Docker. Pasaron build, lint, claves i18n y 61 pruebas por lenguaje de AuthApp, admin y roles. Se reutilizaron dependencias temporales entre composiciones.
- **Recorrido local con Chromium 159 y API simulada.** A 320, 768 y 1366 px se comparó el ancho desplazable del documento con su ancho útil en portada, acceso, activación sin token, usuarios, permisos, roles, diálogo y matriz. Sin desbordamiento global. Se verificaron cambio a español, títulos y directivas, temas, foco y errores de acceso, menú, Escape y retorno del foco del diálogo, y visibilidad del centro de diez controles de cabecera al tabular en la matriz. Contraste calculado en las combinaciones base de ambos temas para texto principal, secundario, acento y texto blanco sobre marca ≥ 5,4:1 y bordes de control ≥ 3,6:1.
- **Límites.** Sin certificación de accesibilidad, lector de pantalla real, dispositivos físicos ni acreditación integral de nuevas variantes. La evidencia visual y de teclado es focalizada. No se ejecutaron matrices generales ni se cambió el inventario acreditado.

### T-032 — PWA opcional

**Estado:** COMPLETADA. Cierre funcional aceptado definitivamente. [INV-13 y evidencia](../../docs/t032.md) según D-144. Chromium con HTTPS local, comprobación técnica de instalación, reintento, actualización, limpieza selectiva, sesión vigente, logout, caducidad y revocación. Omisión comprobada al desactivar PWA. Ver [acreditación local](../../docs/acreditacion-v040.md). Pendientes dispositivos físicos. Se mantiene el cierre definitivo de Auth y las limitaciones de §7.

### T-033 — Estabilidad y experiencia de desarrollo

**Estado:** COMPLETADA. El responsable aceptó definitivamente T-033 y cerró el desarrollo funcional de v0.4.0. [Hallazgos, ejercicio desechable e inventario de acreditación](../../docs/t033.md). D-145 corrige la referencia anterior de esta numeración. Se conserva el alcance aplazado de D-133.

### Acreditación de v0.4.0

[Resultados, incidencias y límites](../../docs/acreditacion-v040.md). Se conserva el inventario de D-053 y D-127. La evidencia actual complementa los registros históricos de §7, incluidos el pegado nativo TOTP, la recuperación con respaldo y segundo QR por software, Firefox de escritorio y el recorrido Docker con y sin lockfiles. T-015 sigue bloqueada para npm. El responsable aceptó el dictamen GO CON LIMITACIONES y el cierre de T-024 a T-028 y T-030 a T-033. [Candidato local 0.4.0](../../docs/release-v040.md) pendiente de CI y publicación. Multitenancy sigue pospuesto sin versión asignada.

### Investigación aplazada — Archivos e imágenes

**Estado:** PENDIENTE, pospuesta fuera de v0.3.x (D-133). Se conserva el alcance de investigación para cuando se retome. Comparar alternativas sencillas y económicas para carga, descarga, validación de tipos y tamaños, autorización, almacenamiento, ciclo de vida y límites operativos. Evaluar contratos selectivos si aportan valor. Sin proveedor elegido ni diseño distribuido anticipado.

### Tarea recurrente — Revisión periódica de dependencias e imágenes

**Estado:** RECURRENTE (activa)  
**Aprobación:** Aprobada (D-066).  
**Frecuencia:** Mensual y obligatoria previa a cada publicación de versión.

**Objetivo:** Mantener la seguridad, estabilidad y actualidad de las dependencias directas de todas las plantillas y de las imágenes base Docker, detectando a tiempo avisos de vulnerabilidad, roturas de compatibilidad y deprecaciones.

**Revisión previa a v0.3.0 (D-066).** Reutilizadas las auditorías npm de raíz y de las 37 variantes aprobadas en T-014b2. Se contrastaron 42 paquetes directos distintos del CLI y las plantillas con el registro npm. Hay versiones posteriores de Vite, React Router y ESLint, y cambios mayores de TypeScript, Helmet e i18next, entre otros. Las dos dependencias transitivas obsoletas de `@esbuild-kit` observadas al instalar el backend se integraron en tsx. Sin cambios de versiones ni de stack.

Las imágenes fijadas requieren evaluación antes de publicar. El [índice de Node](https://nodejs.org/dist/index.json) señala versiones de seguridad posteriores a 24.22.1, incluida 24.24.0. [PostgreSQL 17](https://www.postgresql.org/support/security/17/) incluye correcciones posteriores a 17.4 en 17.12. Los [avisos de Nginx](https://nginx.org/en/security_advisories.html) incluyen correcciones posteriores a 1.30.6. Verificar disponibilidad de la imagen sin privilegios y aplicabilidad según módulos y configuración. Sin Scout ni Trivy disponibles, la revisión de avisos no acredita las capas de las imágenes. Cualquier actualización requiere aprobación y verificación.

**Corrección D-066 para v0.3.0.** La [configuración TLS](../../src/templates/docker/fullstack/frontend/nginx.tls.conf) activa SSL y TLS 1.3. Con `nginxinc/nginx-unprivileged:1.30.6-alpine-slim` era aplicable [CVE-2026-118899](https://www.cve.org/CVERecord?id=CVE-2026-118899), denegación de servicio sin autenticación. Los [avisos de Nginx](https://nginx.org/en/security_advisories.html) sitúan la corrección en 1.30.7 y la de CVE-2026-141128 (TLS 1.3 y keepalive) en 1.30.9.

Se fija `quay.io/nginx/nginx-unprivileged:1.30.9-alpine-slim` en la etapa final del frontend Fullstack Docker. Docker Hub no ofrecía esa etiqueta en la consulta. Quay y Amazon ECR, [registros del proyecto](https://github.com/nginx/docker-nginx-unprivileged), devolvieron el mismo índice OCI `sha256:68069c02fe0c6c463c156022a2f082488504adef547c2423e94e01e1d92646fd`. La construcción requiere acceso a Quay. Se conserva Alpine Slim sin privilegios, UID 101.

**Evidencia focalizada.** Seis pruebas de generación, comparación de Dockerfile y configuraciones en JS y TS con SQLite con y sin Auth, build del CLI y `verify:sync`. Validación `nginx -t` para HTTP y HTTPS. Auth UI A construyó y arrancó Compose con PostgreSQL, Express y Nginx 1.30.9 y comprobó HTTPS, proxy y Auth en Chromium. El cambio funcional se limita a la imagen compartida. Se conserva la acreditación anterior de los componentes sin cambios y el alcance de D-053 y D-127, sin extenderlo a las muestras de generación.

Los avisos de servidor TLS y HTTP/2 de [Node](https://nodejs.org/en/blog/vulnerability/november-2026-security-releases) revisados no corresponden al Express HTTP detrás de Nginx. PostgreSQL no publica puerto en Compose. Los avisos revisados de ejecución de código mediante PL/pgSQL requieren acceso SQL, que la aplicación no ofrece directamente. Estas limitaciones de exposición no sustituyen la actualización de seguridad de las imágenes.

**Checklist mensual y previo a cada publicación:**
1. **Avisos de seguridad y versiones base de imágenes Docker:**
   - Comprobar nuevas versiones o parches de seguridad para `node` (actualmente `node:24.22.1-slim`), `nginx` (`quay.io/nginx/nginx-unprivileged:1.30.9-alpine-slim`) y `postgres` (`postgres:17.4-alpine`).
   - Evaluar vulnerabilidades conocidas en imágenes base (mediante `docker scout` o `trivy` cuando estén disponibles).
2. **Revisión de versiones directas de plantillas:**
   - Revisar avisos de obsolescencia o cambios mayores en dependencias clave (`react`, `react-dom`, `vite`, `eslint`, `typescript`, `express`, `drizzle-orm`, `better-sqlite3`, `pg`, `i18next`, etc.).
   - Contrastar con las versiones resueltas por npm y evaluar si procede actualizar las versiones exactas fijadas en las plantillas.
3. **Auditoría de seguridad (`npm audit`):**
   - Ejecutar `npm audit --audit-level=moderate` en cada plantilla y en el CLI. Verificar que no aparezcan vulnerabilidades nuevas sin mitigar.
4. **Verificación completa del arnés (`verify:generated`):**
   - Ejecutar la batería de verificación sobre las 37 variantes de generación para comprobar que las dependencias compilan, arrancan y pasan los tests e integración antes de publicar o confirmar la actualización.

---

## 8. Reglas de validación del CLI (propuesta)

Se rechaza con mensaje claro y no se fuerzan valores en silencio (PROJECT_VISION §6). Las opciones que no aplican a una modalidad hoy se ignoran en silencio [I]: las dependencias nuevas necesitan un patrón distinto.

- Autenticación requiere backend y base de datos.
- Auth admite cookies o Bearer en backend y solo cookies en fullstack (D-089).
- RBAC requiere autenticación.
- Multitenancy requiere PostgreSQL y **autenticación o identidad externa verificada** (esta última, según la decisión de T-014-0). SQLite se rechaza. **No requiere RBAC.**
- Vistas de autenticación requieren aplicación completa y autenticación.
- Panel de administración requiere aplicación completa y RBAC.

## 9. Fuera del alcance de esta etapa

En v0.3.x rigen los [límites de consolidación](ROADMAP.md#consolidación-v03x) y D-132. Se mantienen diferidas la auditoría avanzada y la integración general de proveedores adicionales sin necesidad justificada.

**Antecedente de la etapa anterior a la consolidación.** Se conserva la lista original para trazabilidad. Google, registro público, MFA y SEO pasan a tener el alcance definido en §7 y el roadmap.

- MFA, OAuth/SSO, auditoría avanzada y SEO.
- Registro público según D-086 y recuperación autónoma según D-111, planificados después de T-014a.
- Multitenancy con SQLite.
- Administrador de plataforma entre organizaciones (propuesto).
- MongoDB: descartado en esta etapa; no forma parte del roadmap. PostgreSQL y SQLite siguen siendo las bases de datos (D-012).
- Integración con proveedores de identidad externos (solo se define el contrato).

## 10. Lo que Brixa no promete

- Protección distribuida contra abuso con contadores locales.
- TLS, que lo termina el despliegue.
- IP real detrás de un CDN o de varios proxies.
- Aislamiento de código, tablas, vistas, tareas o cachés que el desarrollador añada sin usar los mecanismos generados.
- Seguridad de credenciales sin HTTPS.
- Cumplimiento normativo.
- Que una vista o el panel estén verificados en navegador real mientras no existan esas pruebas.

## 11. Cuestiones abiertas de la etapa

Para decisión del responsable (con valor por defecto cuando se propone uno):

1. **Identidad externa en T-014c.** Resuelta por D-100: Auth v1 opera únicamente con identidad interna propia de Brixa; proveedores externos (OAuth, OIDC, SSO) quedan fuera de alcance en v1 manteniendo desacoplamiento arquitectónico para extensiones futuras.
2. **Administrador de plataforma entre organizaciones.** Resuelta por D-084 y D-085: administración de plataforma estrictamente separada de la organizacional, sin acceso global automático a datos de organizaciones ni bypass genérico de RLS; aprovisionamiento local seguro sin panel global en v1.
3. **Propiedades desconocidas en validación** (descartar o rechazar). Tras INV-02.
4. **Router, estilos y pruebas del frontend.** Resuelta en arquitectura de Router por D-090 (P-010): React Router declarativo condicionado a fullstack con Auth, 4 estados explícitos de sesión, rutas protegidas solo para navegación/UX y accesibilidad obligatoria; diseño y stack base confirmados en D-112, modalidades de entrada confirmadas en D-113. Las herramientas de pruebas (P-017), los pines y las rutas UI están confirmados en D-090 y D-113.
5. **Guarda de publicación desde un tag** (P-016). El manifiesto de `main` declara `0.3.0`.
6. **T-013e.** Asignación resuelta en D-052. La implementación de N1–N7 queda pendiente en T-013e.
7. **Relación con la decisión de validar `DATABASE_URL` sin que el servidor lo importe.** Tras INV-02.
8. **Orden entre composición y seguridad base.** Este archivo ordena T-017a antes de T-017b; la propuesta v3 propone endurecer antes. ¿Se adelantan solo las partes que no tocan archivos compartidos (`redact` en los overlays de base de datos, `nginx.conf`)?
9. **Multitenancy con SQLite.** Resuelta por D-064 y ratificada en D-094: SQLite queda terminantemente excluido de multitenancy en esta etapa.
10. **Estados de la concesión de acceso y alcances de la primera versión.** Resuelta por D-080 a D-083 (P-011): ciclo de vida con `revoked_at` definitivo sin `isActive` universal, unicidad parcial en PostgreSQL (`WHERE revoked_at IS NULL`), alcances de aplicación y organización, y multitenancy sin roles fijos `owner/member`.
11. **Reproducibilidad de las plantillas** (P-008) tras las versiones resueltas de T-020.
12. **Protección de tags `v*`** en el repositorio (cambio de configuración no autorizado en T-019).
13. **Parámetros de sesión, Argon2id, CSRF, RLS, auditoría, delegación y activación.** Resueltas por D-099 a D-107: inactividad 30m, duración 12h, umbral diferido 60s (D-101); límites PHC y limitador 2/8 (D-102); CSRF multicapa sin synchronizer en same-origin (D-103); migraciones RLS SQL versionadas (D-104); auditoría de dos ámbitos (D-105); reglas de delegación, protección del último admin y no abandono voluntario (D-106); aprovisionamiento administrado y activación segura sin SMTP (D-107).

Dependen de evidencia (no se deciden antes): versión de Zod, detalles operativos del rate limiting de D-110 antes de ⑤-C, comprobación de soporte de sintaxis RLS en Drizzle Kit fijado sobre PostgreSQL real (asignada a T-014c), y verificación del flujo de activación conforme a D-107 (asignada a T-014a).

## 12. Regla de actualización

Al completar una tarea: actualizar su estado y su aprobación, registrar las verificaciones ejecutadas y las limitaciones pendientes, actualizar las tareas dependientes y registrar en `DECISIONS.md` las decisiones aprobadas. No marcar como completada una tarea que solo tenga parte de sus criterios.

## 13. Correspondencia con la propuesta de revisión v3 (IDs provisionales)

| ID provisional (v3) | Equivale a | Nota |
|---|---|---|
| TP-01 (tag y Release) | T-019 | COMPLETADA |
| TP-02 (pruebas puntuales) | T-020 | Las pruebas P1–P6 de la v3 son las pruebas 1–6 de T-020 |
| TP-03 (higiene documental) | T-021 | En progreso con esta actualización |
| TP-04 (publicación npm) | T-015 de `TASKS.md` | Bloqueada por el ticket |
| TP-05 (redacción central) | T-017b | Parte del alcance aprobado |
| TP-06 (Zod) | T-017b | D-061 |
| TP-07 (Nginx y `trust proxy`) | T-017b | Verificar contra el archivo actual |
| TP-08 (reproducibilidad) | P-008 | Decisión; se informa con T-020 |
| TP-09 (Argon2 y PHC) | INV-07 | COMPLETADA (resuelta P-009 en D-091 a D-093) |
| TP-10 (piloto TS→JS) | INV-08 / T-023 | Piloto completado en INV-08; decisión P-013 aprobada en D-098; tarea de implementación T-023 creada |
| TP-11 (composición) | T-017a y T-017a-ui | |
| TP-12 (OpenAPI y Express 5.3.0) | T-020, prueba 4 | Diseño posterior dentro de T-017a |
| TP-13 (modelo de amenazas) | T-014-0 | |
| TP-14 (cobertura por pares) | T-020, prueba 6; T-018 | Control automático previsto en T-018, todavía pendiente |
| TP-15 (auth, RBAC, multi-org) | T-014a a T-014d | |
| (no figuraba en la v3) | T-018 | Aprobada en alcance el 2026-11-04; infraestructura de `verify:security` |
| DP-04 … DP-17 | P-014, P-015, P-008, P-012, P-013 (D-098), P-009, P-010, P-011, P-017, P-016 | Ver `DECISIONS.md` |
