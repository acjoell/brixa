Output docs/assets/demo.gif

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

# Ejecutar desde la raíz del repositorio después de npm run build.
Hide
Type@1ms `export PS1='$ '; BRIXA_CLI="$PWD/dist/cli.js"; brixa() ( demo_dir=$(mktemp -d "${TMPDIR:-/tmp}/brixa-demo.XXXXXXXX") || exit; trap 'rm -rf -- "$demo_dir"' EXIT; cd -- "$demo_dir" && node "$BRIXA_CLI" ); clear`
Enter
Sleep 300ms

Show

Sleep 1s
Type "brixa"
Sleep 800ms
Enter
Sleep 2s

# 1. Aplicación completa
Down
Sleep 300ms
Down
Sleep 700ms
Enter
Sleep 1200ms

# 2. JavaScript
Down
Sleep 700ms
Enter
Sleep 1200ms

# 3. SQLite
Down
Sleep 300ms
Down
Sleep 700ms
Enter
Sleep 1200ms

# 4. Docker: No
Enter
Sleep 1200ms

# 5. Documentación de API: No
Enter
Sleep 1200ms

# 6. Internacionalización: No
Enter
Sleep 1200ms

# 7. Auth: Sí
Type "y"
Sleep 500ms
Enter
Sleep 1500ms

# 8. Landing pública + aplicación protegida
Down
Sleep 900ms
Enter
Sleep 1500ms

# 9. RBAC: No
Enter
Sleep 1200ms

# 10. Directorio de destino
Type "my-app"
Sleep 800ms
Enter
Sleep 5s
