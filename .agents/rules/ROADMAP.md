# Brixa — Roadmap

## 1. Propósito

Este documento define la evolución prevista de Brixa, un generador de proyectos web configurable mediante una CLI interactiva.

El roadmap establece prioridades y dependencias. No implica que una funcionalidad esté implementada ni que una fecha de entrega esté garantizada.

El estado de ejecución se registra en `TASKS.md` y, después del MVP, en `TASKS_POST_MVP.md`.

Por decisión D-044, la Fase 6 (publicación) se ejecuta antes que la Fase 5 (seguridad y autorización), de modo que la versión `0.1.0` se publica sin autenticación, RBAC ni multitenancy.

## 2. Principios de planificación

- Priorizar un MVP funcional antes de incorporar capacidades avanzadas.
- Implementar incrementos pequeños, verificables y coherentes.
- Evitar generar proyectos que aparenten estar completos sin funcionar realmente.
- Incorporar únicamente combinaciones tecnológicas probadas.
- Mantener una separación clara entre el CLI, las plantillas y la lógica de generación.
- No introducir dependencias o abstracciones sin una justificación concreta.
- Posponer las funcionalidades de seguridad avanzadas hasta disponer de una base de generación estable.
- Actualizar el roadmap cuando las pruebas o la experiencia de desarrollo justifiquen cambios.

## Consolidación v0.3.x

**Objetivo de publicación [v0.4.0](DECISIONS.md#d-143--objetivo-de-publicación-de-la-consolidación).** La denominación v0.3.x identifica la etapa de trabajo posterior a v0.3.0. T-030, T-031 y el alcance funcional de Auth están cerrados. T-032 y T-033 aceptadas definitivamente. Desarrollo funcional cerrado. [Acreditación local y límites](../../docs/acreditacion-v040.md). Dictamen GO CON LIMITACIONES aceptado. [Candidato local 0.4.0](../../docs/release-v040.md) pendiente de CI multiplataforma y publicación. T-015 afecta solo a npm.

**Dirección aprobada tras INV-09 e INV-10 (D-128 a D-133).** v0.3.0 está publicada en GitHub. La etapa busca reducir el trabajo de crear y mantener aplicaciones reales. La estabilidad y la experiencia de desarrollo (DX) son prioritarias desde el primer incremento. Los grupos son orientativos y pueden combinarse con aprobación. Las mejoras independientes del frontend pueden avanzar sin esperar a todas las extensiones de Auth. D-017 rige cada release según su alcance, sin versiones individuales ni plazos prefijados.

### 1. Consolidación arquitectónica · T-030

Investigación A–D concluida. El incremento ① implementa operaciones sensibles y auditoría extensible (D-134 y D-135). El ② cubre inserciones con privilegios por columna, comprobación de rutas OpenAPI, transporte HTTP, composición de navegación y guías generadas. El ③ validó reservas en dos generaciones limpias y documentó la extensión. T-030 queda cerrada y aceptada según [la evidencia y sus límites](TASKS_POST_MVP.md#t-030--consolidación-modular-y-ejercicio-de-extensión). El dominio del ejercicio queda fuera de la plantilla predeterminada.

### 2. Calidad del frontend · T-031

T-031 cerrada y aceptada con [verificación focalizada y límites documentados](TASKS_POST_MVP.md#t-031--calidad-del-frontend-generado). Se conserva la acreditación por variante de D-053. La portada con origen explícito sigue siendo experimental. El SEO avanzado queda fuera de este cierre.

- **Responsive.** Comprobar móvil, tableta y escritorio, navegación lateral y móvil, interacción táctil, formularios, tablas y modales. Incluir Auth y panel RBAC. Evitar desbordamientos y pérdida de acceso a acciones o contenido.
- **Accesibilidad.** Verificar teclado, foco, contraste claro y oscuro, semántica, etiquetas, errores de formularios y uso con tecnologías de asistencia. Incluir menús, tablas, modales y demás controles interactivos.
- **SEO técnico básico intrínseco.** Cuidar HTML semántico, títulos por página, idioma, descripciones, metadatos e indexación. Aplicar Open Graph, sitemap y `robots.txt` cuando proceda. Adaptar contenido público a i18n si se selecciona. Mantener privado el contenido protegido. Los controles de indexación como `noindex` nunca sustituyen autenticación ni autorización.
- **SEO avanzado opcional.** Solo para contenido público con necesidad demostrada. Investigar su alcance sin introducir por defecto SSR, prerenderizado ni cambios de stack.

### 3. Ampliación funcional de Auth · T-024 a T-028

Aplicar [el alcance actualizado de D-111](TASKS_POST_MVP.md#extensiones-futuras-de-auth-d-111) según D-131 y D-132. Conservar Auth y RBAC propios. Identidad y vinculación (T-024) y Google opcional (T-025) completados y aceptados en su alcance inicial con verificación focalizada satisfactoria según D-136 y D-137. Recorrido real de Google verificado con los límites de §7 del registro de tareas. Sigue pendiente la acreditación integral por variante. Registro Google opcional y recuperación administrada implementados según INV-11 (D-138 a D-140), con verificación focalizada. Aceptación definitiva. El estado de las pruebas reales se detalla en §7 del registro de tareas. Cierre funcional aceptado de MFA opcional con QR local según INV-12 (D-141 y D-142), última ampliación funcional de Auth de esta etapa. Evaluar y aprobar componentes especializados antes de integrarlos.

### 4. PWA opcional · T-032

Cierre funcional aceptado según D-144 con [verificación focalizada y límites](../../docs/t032.md). La instalación física sigue pendiente. Las variantes con PWA continúan como experimentales.
La investigación de almacenamiento de archivos e imágenes y las passkeys (T-025) quedan pospuestas fuera de v0.3.x. Ninguna condiciona el cierre.

### 5. Estabilidad, experiencia de desarrollo y distribución

T-033 completada y aceptada según D-145. [Ejercicio de DX e inventario previo a la acreditación](../../docs/t033.md). El cierre funcional de esta intervención no acredita las nuevas variantes.

Resolver pendientes relevantes de T-020 y T-021 contrastando la evidencia más reciente. Revisar T-013e cuando corresponda. Mejorar preparación y documentación de desarrollo, extensión y despliegue. Conservar el inventario acreditado y verificar las nuevas combinaciones (D-053 y D-098). Mantener la revisión periódica de dependencias e imágenes. Revisar criterios de cierre y publicación. Reanudar T-015 al resolverse el bloqueo externo de npm.

### Método y límites de la etapa

Para intervenciones de riesgo bajo o moderado con alcance aprobado, agrupar análisis focalizado, implementación y validación cuando sea útil. Evitar repetir investigaciones resueltas. Identidad, credenciales, sesiones, autorización, recuperación, concurrencia y aislamiento mantienen la investigación, aprobación y pruebas negativas que exige su riesgo.

Se posponen microservicios, reescritura hexagonal estricta, frameworks u ORM sin necesidad demostrada, aplicaciones nativas y de escritorio e incorporación automática de capacidades a proyectos existentes. Tampoco se persigue competir por amplitud tecnológica con Better-T-Stack. Aplican las exclusiones de D-132 sobre teléfono, SMS, SMTP, correo transaccional, recuperación autónoma por comunicaciones externas y entrega automatizada.

T-014c continúa habilitada y sin iniciar, con PostgreSQL RLS y sus contratos intactos. T-014d conserva la dependencia de T-014b1 y T-014c. Ambas se posponen por prioridad. Retomarlas requiere una necesidad justificada y aprobación expresa (D-133).

### Criterios de cierre

- Comprobar en productos reales que las aplicaciones funcionan y que la guía de extensión permite separar negocio e infraestructura. Documentar configuración, preparación, persistencia y despliegue.
- Preservar las garantías de Auth y RBAC, acreditar los métodos aprobados y la recuperación dentro del modelo administrado vigente. Registrar la resolución de las investigaciones sin convertir cada candidata en obligación.
- Acreditar calidad visual y funcional, responsive, accesibilidad y SEO aplicable y PWA opcional.
- Contar con evidencia por variante declarada, sin bloqueantes relevantes y con las limitaciones explícitas. Revisar el cierre contra este alcance sin añadir requisitos hipotéticos.

Se puede desarrollar productos antes del cierre y mientras npm siga bloqueado. Comunicaciones externas, multitenancy y aplicaciones nativas no son requisitos de salida.

## 3. Fases de desarrollo

### Fase 0 — Preparación y diseño técnico

**Objetivo:** establecer una arquitectura mínima y resolver las decisiones que bloquean el desarrollo.

Actividades:

- Inspeccionar el repositorio y comprobar qué existe realmente.
- Confirmar las decisiones documentadas en `DECISIONS.md`.
- Definir el stack de implementación del propio CLI.
- Seleccionar la biblioteca para los prompts interactivos.
- Definir la estrategia inicial de plantillas y composición.
- Establecer los criterios de aceptación del MVP.
- Definir una primera combinación tecnológica que pueda implementarse y probarse de extremo a extremo.

**Criterio de salida:** existe un diseño técnico suficientemente concreto para implementar el primer flujo funcional, sin decisiones críticas ocultas.

### Fase 1 — CLI mínimo funcional

**Objetivo:** crear el flujo básico de Brixa y comprobar que puede generar un proyecto utilizable.

Alcance:

- Comando de ejecución de Brixa.
- Interfaz interactiva sencilla.
- Selección de modalidad: frontend, backend o aplicación completa.
- Selección de JavaScript o TypeScript.
- Validación de las opciones seleccionadas.
- Selección y resolución de la carpeta de destino.
- Generación inicial de archivos.
- Manejo de errores y protección frente a sobrescrituras inesperadas.
- Mensajes finales con instrucciones para continuar.
- Pruebas automatizadas de la lógica principal.

La primera versión puede soportar una cantidad limitada de combinaciones, siempre que se indiquen explícitamente.

**Criterio de salida:** el CLI puede generar al menos una combinación admitida, y el proyecto resultante puede instalarse, iniciarse y verificarse siguiendo las instrucciones generadas.

### Fase 2 — Plantillas base de frontend y backend

**Objetivo:** ampliar la generación sin perder la fiabilidad conseguida en la fase anterior.

Frontend:

- React y Vite.
- JavaScript y TypeScript.
- Estructura inicial clara.
- Scripts de desarrollo y compilación.
- Herramientas de calidad de código seleccionadas.

Backend:

- Node.js y Express.
- JavaScript y TypeScript.
- Estructura inicial clara.
- Configuración de entorno.
- Validación de entradas y manejo coherente de errores cuando corresponda.
- Scripts de desarrollo, pruebas y ejecución.

Aplicación completa:

- Generación conjunta del frontend y backend.
- Estructura de directorios definida.
- Configuración coherente de scripts y dependencias.
- Configuración documentada de la comunicación entre componentes, cuando corresponda.

**Criterio de salida:** cada combinación publicada como soportada supera sus comprobaciones de generación, instalación y ejecución.

### Fase 3 — Persistencia y bases de datos

**Objetivo:** incorporar persistencia de datos de forma mantenible y verificable.

Actividades:

- Ejecutar una prueba de concepto del ORM o mecanismo de persistencia.
- Evaluar PostgreSQL y SQLite.
- Verificar la compatibilidad con JavaScript y TypeScript.
- Definir la estrategia de configuración y variables de entorno.
- Incorporar migraciones y gestión del esquema, si la solución elegida las requiere.
- Crear pruebas de integración para las combinaciones soportadas.
- Documentar los requisitos específicos de cada base de datos.

No se debe seleccionar un ORM únicamente por popularidad ni declarar ambas bases de datos compatibles sin pruebas.

**Criterio de salida:** las opciones de persistencia implementadas funcionan y disponen de instrucciones y pruebas reproducibles.

### Fase 4 — Capacidades opcionales de desarrollo

**Objetivo:** ofrecer opciones adicionales sin convertirlas en dependencias obligatorias.

Alcance de 0.1.0:

- Docker y Docker Compose.
- Documentación de API para los proyectos backend.
- Internacionalización.

Posteriores a 0.1.0:

- Configuración adicional de pruebas.
- Configuraciones adicionales de herramientas de desarrollo.

Cada capacidad debe tener dependencias, criterios de compatibilidad y pruebas definidos antes de incorporarse.

**Criterio de salida:** las capacidades se pueden activar de forma explícita y no alteran las combinaciones que no las necesitan.

### Fase 5 — Seguridad y autorización

**Objetivo:** incorporar funcionalidades de seguridad después de estabilizar la generación base.

Posibles capacidades:

- Autenticación.
- Autorización basada en roles (RBAC).
- Multitenancy.
- Políticas de autorización y control de acceso a recursos.
- Configuración segura de sesiones o tokens, según la solución elegida.
- Pruebas de acceso permitido y denegado.

Estas capacidades no deben tratarse como simples fragmentos de código. Cada una requiere un diseño coherente, documentación y pruebas de seguridad.

**Criterio de salida:** cada capacidad tiene un alcance explícito, controles aplicados a las operaciones pertinentes y pruebas negativas que comprueban que el acceso no autorizado se rechaza.

**Auth backend y generador.** T-014a está completada y registra las combinaciones acreditadas mediante verificación especializada.

**Modernización del frontend base.** T-029 incorporó Tailwind CSS v4, renovó la bienvenida de los proyectos React generados e incluyó los temas Sistema, Claro y Oscuro (D-112). T-029 está completada tras la confirmación del CI multiplataforma por parte del responsable.

**Vistas Auth.** T-014a-ui está completada. Reutiliza la base modernizada y añade al CLI de fullstack con Auth la elección entre aplicación privada (predeterminada) y landing pública con aplicación protegida (D-113). Cada despliegue público valida su topología TLS y su URL de activación.

**T-014b1 completada.** El responsable aceptó los incrementos ①–⑦ del motor RBAC, la API administrativa y la auditoría (D-121 a D-127). Véanse la matriz y la evidencia en [TASKS_POST_MVP.md](TASKS_POST_MVP.md#t-014b1--motor-rbac-api-administrativa-y-auditoría-mínima).

**v0.3.0 — Administración RBAC de aplicación.** [T-014b2](TASKS_POST_MVP.md#t-014b2--panel-de-administración) completada y aceptada. La CI final aprobó los ocho jobs de prueba tras la corrección D-066 y el ajuste del timeout de la prueba de rutas TypeScript. T-014c (multitenancy en PostgreSQL) está habilitada, sin iniciar. Tanto T-014c como T-014d (integración con RBAC) corresponden a un hito posterior.

**Evolución de Auth después de T-014a:** D-111 establece la dirección de las extensiones [T-024 a T-028](TASKS_POST_MVP.md#extensiones-futuras-de-auth-d-111). El alcance y estado de cada tarea se mantienen en ese registro.

**Prioridad tras v0.3.0 ([D-128](DECISIONS.md#d-128--consolidación-antes-de-multitenancy)).** Consolidar arquitectura y extensibilidad, corregir deficiencias y mejorar la utilidad y la experiencia de desarrolladores y usuarios. Validar con productos reales en incrementos sujetos a aprobación y evidencia. D-143 fija v0.4.0 como objetivo de la consolidación. T-014c y T-014d se difieren por prioridad, sin versión asignada. T-014d sigue dependiendo de T-014c.

### Fase 6 — Publicación y mantenimiento

**Objetivo:** distribuir Brixa de forma reproducible y facilitar su evolución.

Actividades:

- Preparar el paquete npm.
- Configurar metadatos, comandos y archivos incluidos en la distribución.
- Establecer versionado semántico (SemVer).
- Definir un procedimiento de publicación manual.
- Publicar el código fuente en GitHub.
- Documentar instalación, uso, limitaciones y combinaciones soportadas.
- Revisar la licencia antes de publicar.
- Verificar que el paquete publicado funciona en un entorno limpio.
- Configurar CI en Ubuntu, Windows y macOS antes de publicar (T-016).
- Hacer público el repositorio antes de publicar en npm, tras revisar el historial y los documentos de licencia y contribución.
- Verificar el tarball de `npm pack` en Windows antes de `npm publish`.

**Criterio de salida:** una versión puede instalarse y utilizarse desde su distribución publicada siguiendo la documentación.

## 4. Criterios transversales

Todas las fases deben cumplir los siguientes principios:

- Código legible y mantenible.
- Validación de entradas y manejo explícito de errores.
- Pruebas proporcionales al riesgo y la complejidad.
- Ausencia de secretos o credenciales en los proyectos generados.
- Documentación actualizada con el comportamiento real.
- Dependencias justificadas y versiones compatibles verificadas.
- Cambios acotados, sin refactorizaciones ajenas al objetivo.
- Compatibilidad comprobada antes de anunciar soporte.

## 5. Alcance fuera del MVP

No forman parte de la versión 0.1.0, salvo que se apruebe expresamente:

- Autenticación, RBAC y multitenancy (T-014, versión posterior).

No forman parte del MVP inicial, salvo que se apruebe expresamente:

- Un modo avanzado con gran cantidad de opciones.
- Un catálogo extenso de módulos opcionales.
- Soporte universal para cualquier combinación tecnológica.
- Publicación automática de versiones.
- Sistemas complejos de plugins o extensiones.
- Abstracciones arquitectónicas que todavía no resuelvan una necesidad real.

### Propuestas de backlog en evaluación (sin implementación aprobada)

- **Aplicaciones móviles.** Sigue pospuesta la propuesta de reutilizar React y Vite mediante Capacitor para Android y eventualmente iOS. Quedan por estudiar autenticación, almacenamiento seguro en dispositivo, comunicación con el backend y capacidades offline. La PWA web tiene planificación independiente en T-032.

## 6. Gestión de cambios

El roadmap es un documento vivo.

Para incorporar una nueva capacidad se debe:

1. Identificar la necesidad y el problema que resuelve.
2. Evaluar su impacto sobre la arquitectura y las combinaciones existentes.
3. Definir criterios de aceptación.
4. Registrar las decisiones relevantes en `DECISIONS.md`.
5. Actualizar `TASKS.md` si el cambio se aprueba.
6. Ajustar esta planificación cuando cambien las prioridades o dependencias.

Ninguna fase se considera completada únicamente porque existan archivos de código. Debe cumplir sus criterios de salida verificables.
