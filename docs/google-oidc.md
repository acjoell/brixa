# Prueba aislada de Google OIDC · T-025

Procedimiento de acreditación, independiente de las pruebas con proveedor simulado. No usar cuentas de producción. La prueba requiere un operador local y una cuenta de Google de prueba.

## Composición y entorno

Desde el checkout con dependencias disponibles, crear un proyecto fuera del repositorio con nombre único. En Linux con Node 24, Docker local y Compose, ejecutar desde la raíz de Brixa

```bash
set -e
umask 077
work=$(mktemp -d /tmp/brixa-google-real.XXXXXXXX)
node --import tsx --input-type=module - "$work/oidc-${work##*.}" <<'JS'
import {generate} from './src/generator/generate.ts'
const result = await generate({
  modality:'fullstack', language:'ts', database:'postgres', docker:true,
  auth:true, authTransport:'cookie', authAppMode:'private', rbac:true,
  google:true, apiDocs:false, i18n:false, outputDir:process.argv[2]
})
if (!result.ok) throw Error(result.error.kind)
JS
cd "$work/oidc-${work##*.}" || exit 1
node --input-type=module <<'JS'
import {readFileSync,writeFileSync} from 'node:fs'
import {randomBytes} from 'node:crypto'
const values = readFileSync('.env.example','utf8')
  .replace(/^DATABASE_URL=.*$/m,'DATABASE_URL=')
  .replace(/^LOGIN_ABUSE_HMAC_KEY=$/m,'LOGIN_ABUSE_HMAC_KEY='+randomBytes(32).toString('hex'))
writeFileSync('.env',values,{flag:'wx',mode:0o600})
JS
```

Continuar solo si ambos pasos terminan bien. Usar una terminal sin variables de otro proyecto ni trazas de comandos. No reutilizar volúmenes, certificados de producción ni perfiles de navegación con sesiones ajenas. El asistente crea las credenciales para la base dedicada. No introducir secretos de prueba en ejemplos, Git, argumentos, capturas, HAR ni registros.

## Google Cloud

1. En un proyecto aislado, abrir [Google Auth Platform](https://console.cloud.google.com/auth/overview). En **Branding → Get started** indicar nombre, correo de soporte y contacto. Elegir **External**, revisar las condiciones y crear la configuración. En **Audience** mantener **Testing**. Añadir solo las cuentas de prueba en **Test users → Add users** si aparece. Google [exceptúa los permisos básicos](https://support.google.com/cloud/answer/15549945?hl=en) del requisito de lista. No usarla para controlar el acceso a Brixa.
2. En [Data Access](https://developers.google.com/workspace/guides/configure-oauth-consent) limitar los permisos al alcance de D-137. El código solicita solo `openid`. La [tabla de parámetros de Google](https://developers.google.com/identity/openid-connect/openid-connect#authenticationuriparameters) indica acompañarlo de `email` o `profile`. Comprobar el comportamiento real. Si lo exige, registrar únicamente el tipo de error y pedir aprobación antes de cambiar el alcance.
3. [Clients → Create client → Web application](https://developers.google.com/workspace/guides/create-credentials). Poner un nombre y añadir exactamente `https://localhost:8443/api/auth/google/callback` en **Authorized redirect URIs**, sin barra final. El canje ocurre en servidor. No hace falta insertar un SDK en el navegador ni añadir orígenes JavaScript para este flujo.
4. Con un editor local, guardar `GOOGLE_CLIENT_ID` y `GOOGLE_CLIENT_SECRET` únicamente en el `.env` privado de la raíz temporal. Conservar `AUTH_PUBLIC_ORIGIN=https://localhost:8443` y `TLS_PORT=8443`. El override deriva `ACTIVATION_PAGE_URL` y restringe `AUTH_TRUSTED_PROXIES` a Nginx. Evitar variables VITE y la salida de Compose con secretos interpolados.

## Ejecución y evidencia

Con autorización para Docker, ejecutar `npm run setup` en el directorio generado. Elegir la CA local existente de mkcert o usar rutas externas TLS_CERT_PATH, TLS_KEY_PATH y TLS_CA_PATH. Verificar confianza del navegador y permisos mínimos de Nginx según `docs/deployment.md` del proyecto. Aprovisionar PostgreSQL nuevo, migrar y crear el principal local por el asistente. Comprobar `https://localhost:8443/api/health` sin omitir validaciones TLS.

1. Con el principal, invitar a una cuenta ordinaria y activarla con contraseña en un perfil distinto. Asignar un rol de prueba con un permiso consultivo. Anotar solo el número de cuentas y si coinciden UUID, roles y permisos al comparar el directorio, `GET /api/auth/session` y `GET /api/rbac/me/permissions`. No guardar respuestas completas.
2. Abrir dos sesiones locales de la misma cuenta ordinaria en perfiles independientes. Iniciar la vinculación con contraseña. Cancelar en Google si ofrece la opción. Esperar aviso, sin vínculo y sin pérdida de sesión. Si Google omite el consentimiento, distinguir cerrar la ventana de recibir una denegación del proveedor. Registrar el caso pendiente si no se observó.
3. Reiniciar y completar la vinculación dentro de cinco minutos. Verificar que ambas sesiones anteriores reciben 401. Entrar con Google, comprobar coincidencia de identidad y autoridad, cerrar sesión y verificar 401.
4. Entrar con contraseña, retirar Google con reautenticación, comprobar revocación y rechazo del posterior intento con el mismo Google. Comprobar que el acceso local sigue disponible y que el número de usuarios no cambió. Revisar eventos internos de vínculo, acceso y retirada, sin exponer identificadores ni datos sensibles.
5. Comprobar sin volcar registros que no quedaron parámetros de retorno, tokens, cookies o secretos en logs del proxy y backend. Registrar composición, revisión, navegador y resultado por paso. Detener solo esta composición con `docker compose --env-file .env -f compose.yaml -f compose.tls.yaml stop`. Acordar con el responsable la retirada del cliente de prueba y de los recursos privados cuando ya no sean necesarios.

## Evidencia en 2c38bb6

Se generó una composición privada TypeScript con PostgreSQL 17.4, cookies, RBAC y Google, sin i18n ni API Docs. Docker Engine 28.3.3 y Compose 2.39.1. Nginx en loopback, CA local existente y acceso de lectura a la clave temporal limitado al propietario y al UID comprobado del proxy. Bootstrap, migraciones y comprobaciones de privilegios satisfactorios. Tres servicios saludables y `/api/health` con 200 por HTTPS.

El responsable manejó el navegador con su cuenta Google. El conector de navegador no estaba disponible. Las comprobaciones independientes usaron la API local, consultas de solo lectura en la base dedicada y conteos de respuestas del proxy. Ningún proveedor simulado intervino en este recorrido.

| Comprobación | Evidencia |
|---|---|
| Preparación local | Alta administrada 201, activación 204, rol consultivo asignado, login 204, sesión y permisos 200. |
| Vínculo | Finalización 200 y evento de vinculación. Ambas sesiones locales anteriores revocadas al vincular. |
| Acceso con Google | Finalización 204 con el alcance original `openid`. La prueba observada no exigió ampliar permisos. |
| Continuidad | El actor del acceso corresponde al mismo UUID ordinario. Asignación y permiso activo `roles.read` conservados en BD. La lectura HTTP de permisos se midió con la sesión local. |
| Retirada y rechazo | Retirada 204, evento de retirada y revocación. Al repetir con la misma cuenta Google, finalización 401 y evento de login fallido. Dos cuentas antes y después, sin vínculo ni sesiones ordinarias vigentes al terminar esta secuencia. |
| Privacidad | Búsqueda acotada en logs de backend y frontend sin indicadores de consultas del retorno, tokens, cookies ni secreto del cliente. No comprende el historial del dispositivo ni sistemas ajenos al entorno. |
| Cierre explícito | Segunda vinculación 200 y nuevo acceso Google 204. El botón de cierre produjo 204 y un evento logout del mismo usuario ordinario. Sus cinco sesiones estaban revocadas tras la prueba de navegador. |
| Cancelación | El responsable reportó cancelación en navegador. No se observó finalización 409, por lo que la devolución real de access_denied sigue sin corroboración. El caso simulado conserva su evidencia previa. |

Al terminar, se retiró el segundo vínculo mediante la API tras reautenticación local, con respuesta 204. Quedaron dos usuarios, cero vínculos, cero intentos y ninguna sesión ordinaria sin revocar. Los tres servicios se detuvieron. Retirar el vínculo local no revoca por sí mismo la concesión en Google.

Resultado focalizado favorable. Esta prueba no acredita integralmente la variante, otras combinaciones ni el ciclo de acceso exclusivamente Google.
