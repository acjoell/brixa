Output docs/assets/setup-docker.gif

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

# Reproducir con bash docs/record-setup-docker.sh desde la raíz.
# VHS abrevia solo el progreso repetitivo. Los resultados y tiempos son los del asistente.
Hide
Type@1ms `PROMPT_COMMAND='if (( $? )); then PS1="! "; elif [[ $PWD == "$BRIXA_DEMO_DIR" ]]; then PS1="$ "; else PS1="\W $ "; fi'; bash docs/record-setup-docker.sh --prepare && cd -- "$BRIXA_DEMO_DIR" && clear || exit`
Enter
Wait+Line@30s /^\$ *$/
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

# Con el par TLS existente, setup solicita reanudar. VHS lee la fila física
# del cursor: el ajuste de línea puede dejar solo el final de [y/N] en ella.
Wait+Line@30s /(?:\[y\/N\]|^(?:y\/N|\/N|N)?\]) *$/
Sleep 1500ms
Type "y"
Sleep 700ms
Enter

# Construcción del frontend y comprobación del par TLS por Nginx.
Wait+Line@60s /Construyendo la imagen frontend|Crear y aprovisionar un PostgreSQL local dedicado|^! *$/
Sleep 3500ms
Hide
Wait+Line@600s /Crear y aprovisionar un PostgreSQL local dedicado|Continuar más tarde|Opción \[|^! *$/
Show

Wait+Line@5s /¿Crear y aprovisionar un PostgreSQL local dedicado\?/
Sleep 1500ms
Type "y"
Sleep 700ms
Enter

# Arranque de PostgreSQL. Conservar la comprobación y los resultados de los roles.
Wait+Line@60s /Iniciando solo PostgreSQL|Aprovisionando los roles|Construyendo las imágenes de la aplicación|^! *$/
Sleep 3500ms
Hide
Wait+Line@150s /Identificando el contenedor PostgreSQL|Esperando la conexión de red de PostgreSQL|Aprovisionando los roles|Asignando una credencial SCRAM|Verificando la conexión TCP|Construyendo las imágenes de la aplicación|^! *$/
Show

# Imagen backend y migraciones.
Wait+Line@90s /Construyendo las imágenes de la aplicación|Aplicando migraciones pendientes|Correo electrónico: *$|^! *$/
Sleep 3500ms
Hide
Wait+Line@600s /Aplicando migraciones pendientes|Correo electrónico: *$|^! *$/
Show
Sleep 3s
Hide
Wait+Line@150s /Correo electrónico: *$|^! *$/
Show

Wait+Line@5s /Correo electrónico: *$/
Sleep 2s
Type "admin@example.test"
Sleep 800ms
Enter

Wait+Line@10s /^[ \t]+[❯>] *$/
Sleep 2s
Type "Ficticia-Solo-Para-Demo-9274"
Sleep 600ms
Enter
Sleep 500ms
Wait+Line@10s /^[ \t]+[❯>] *$/
Sleep 1500ms
Type "Ficticia-Solo-Para-Demo-9274"
Sleep 600ms
Enter

# Arranque de los servicios y salud HTTP verificada por HTTPS con la CA de la toma.
Wait+Line@45s /Iniciando los servicios y esperando su salud|^my-app \$ *$|^! *$/
Sleep 3500ms
Hide
Wait+Line@150s /^my-app \$ *$|^! *$/
Show
Wait+Line@5s /^my-app \$ *$/
Sleep 6s
