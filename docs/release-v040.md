# Brixa v0.4.0 — Del proyecto generado al primer módulo

**Candidato local · GO CON LIMITACIONES aceptado.** La versión 0.4.0 reúne los 47 cambios de consolidación entre v0.3.0 y `622ce59`. El desarrollo funcional de T-024 a T-028 y T-030 a T-033 está cerrado. La publicación en GitHub y npm sigue pendiente.

## Qué cambia para quien desarrolla

- **Primer módulo.** Sigue `docs/development.md` del proyecto para incorporar rutas, servicios, validación y pruebas. Puedes integrar permisos y auditoría de recursos en las escrituras sensibles y reutilizar el cliente HTTP en la interfaz.
- **Acceso y cuenta.** Fullstack permite combinar contraseña y [Google OIDC](google-oidc.md), vincular identidades y habilitar el registro explícito con Google en una portada pública. La [recuperación administrada](t026-t027.md) conserva la cuenta. Account settings reúne los métodos de acceso y el [segundo factor TOTP](t028.md).
- **Experiencia web.** La interfaz mejora en pantallas pequeñas y con teclado. La indexación se configura para la portada pública. La [PWA opcional](t032.md) ofrece instalación donde el navegador lo permite y una pantalla de reintento sin datos privados.
- **Arranque.** El CLI protege el destino y prepara los archivos antes de entregarlos. El [setup](t033.md) explica cómo retomar pasos pendientes. Para builds Docker reproducibles, genera y versiona un lockfile por aplicación antes de construir.

## Antes de adoptar la versión

Usa Node.js 24.x o >=26.0.0 y npm. Elige una carpeta nueva o vacía con un nombre sencillo como `mi-app`. El generador rechaza enlaces simbólicos finales y nombres incompatibles. Los proyectos existentes conservan su versión y sus migraciones. No hay actualización automática. Si adaptas una aplicación anterior, revisa el esquema, los permisos y las variables del backend con las guías generadas. Google requiere cookies y HTTPS del mismo origen. Conserva la clave de cifrado TOTP fuera del repositorio y los respaldos separados del autenticador.

## Evidencia y límites

La [acreditación local](acreditacion-v040.md) cubre 37 variantes de generación con auditoría npm, 15 recorridos de seguridad, cinco servidores y dos interfaces Auth. La misma suite de 444 pruebas pasó en Node 24 y 26. Se comprobaron Docker, migraciones, bootstrap, HTTPS, pegado nativo y recuperación con un autenticador de software. Los conjuntos se solapan. Las muestras de Google, registro, MFA, PWA y SEO mantienen su carácter experimental conforme al [inventario](../src/verified-variants.ts).

Quedan como P2 Android/iOS físicos, Safari, el segundo QR con autenticador físico y el retorno específico de Google `access_denied`. La cancelación 409 observada en una invitación cubre otro recorrido. Falta la CI multiplataforma del candidato. La evidencia es interna. Multitenancy continúa aplazado sin versión asignada.

## Distribución

Tras la autorización de push, revisar los ocho trabajos de [CI](../.github/workflows/ci.yml) del mismo commit en Ubuntu, macOS y Windows con Node 24 y 26, incluidos los grupos A y B de Windows. Full Scope en Linux y [Verify Auth](../.github/workflows/verify-auth.yml) son manuales. Reservarlos para cambios o fallos que invaliden la evidencia local. Comprobar el resultado antes de autorizar el tag.

GitHub puede distribuir el código desde un tag aprobado aunque npm siga bloqueado. T-015 registra un rechazo 403 del nombre `brixa` por similitud con `urix`. El responsable debe confirmar la respuesta de soporte de npm antes de reintentar. Se conserva el nombre sin scope conforme a D-060.
