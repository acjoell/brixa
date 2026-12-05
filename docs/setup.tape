Output docs/assets/setup.gif

Set Shell "bash"
Set FontFamily "Cascadia Code"
Set FontSize 20
Set Width 1200
Set Height 800
Set Padding 24
Set Theme "Catppuccin Mocha"
Set TypingSpeed 45ms
Set WindowBar Colorful
Set BorderRadius 10
Set Margin 20
Set MarginFill "#0b1020"

Require node
Require npm

# Desde la raíz del repositorio, después de npm run build.
# La creación automática del .env en este recorrido requiere Linux.
Hide
Type@1ms `PROMPT_COMMAND='if (( $? )); then PS1="! "; elif [[ $PWD == "$demo_dir" ]]; then PS1="$ "; else PS1="\W $ "; fi'; umask 077; demo_dir=$(mktemp -d "${TMPDIR:-/tmp}/brixa-setup.XXXXXXXX") || exit; trap 'rm -rf -- "$demo_dir"' EXIT`
Enter
Type@1ms `node --input-type=module -e 'import { generate } from "./dist/generator/generate.js"; const result = await generate({ modality: "fullstack", language: "js", database: "sqlite", auth: true, authAppMode: "public", docker: false, apiDocs: false, i18n: false, outputDir: process.argv[1] }); if (!result.ok) { console.error(result.error); process.exitCode = 1; }' "$demo_dir/my-app" && cd -- "$demo_dir" && clear || exit`
Enter
Wait+Line@20s /^\$ *$/

Show

Sleep 1s
Type "cd my-app"
Sleep 700ms
Enter
Wait+Line@5s /^my-app \$ *$/
Sleep 800ms
Type "npm run setup"
Sleep 1s
Enter

# Instalación del backend
Wait+Line@30s /Instalando dependencias en (backend|frontend)|Aplicando migraciones pendientes|Correo electrónico: *$|^! *$/
Sleep 3500ms
Hide

# Instalación del frontend
Wait+Line@300s /Instalando dependencias en frontend|Aplicando migraciones pendientes|Correo electrónico: *$|^! *$/
Show
Sleep 3500ms
Hide

# Migraciones
Wait+Line@300s /Aplicando migraciones pendientes|Correo electrónico: *$|^! *$/
Show
Sleep 3s
Hide

# Administrador inicial
Wait+Line@300s /Correo electrónico: *$|^! *$/
Show

Wait+Line@5s /Correo electrónico: *$/
Sleep 2s
Type "admin@example.test"
Sleep 800ms
Enter

# Contraseña
Wait+Line@10s /^[ \t]+[❯>] *$/
Sleep 2s
Type "Ficticia-Solo-Para-Demo-9274"
Sleep 600ms
Enter

# Confirmación de contraseña
Sleep 500ms
Wait+Line@10s /^[ \t]+[❯>] *$/
Sleep 1500ms
Type "Ficticia-Solo-Para-Demo-9274"
Sleep 600ms
Enter

# Resultado final
Wait+Line@30s /^my-app \$ *$/
Sleep 6s

Hide
Type@1ms `cd / && rm -rf -- "$demo_dir" && trap - EXIT`
Enter
Sleep 500ms
