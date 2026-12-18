"""Run against a generated Auth backend with its dependencies installed.

Usage: python3 scripts/test-bootstrap-tty.py BACKEND sqlite|postgres
       python3 scripts/test-bootstrap-tty.py FRESH_BACKEND sqlite setup
       python3 scripts/test-bootstrap-tty.py TS_AUTH_BACKEND sqlite|postgres compile
       python3 scripts/test-bootstrap-tty.py FRONTEND frontend presentation|prompts
Setup mode installs dependencies and creates .env and the SQLite database.
Requires a POSIX pseudo-terminal. With no fixture URL, PostgreSQL mode only
exercises rejected configuration. Use the bootstrap-tty mode of
test-postgres-audit-privileges.sh for successful PostgreSQL bootstrap.
"""
import fcntl
import os
import pty
import re
import select
import signal
import struct
import subprocess
import sys
import tempfile
import termios
import time
from pathlib import Path
from urllib.parse import urlsplit

COMMAND = ("npm", "run", "auth:bootstrap")
SECRET = b" test-only-PHRASE-94! "
OTHER = b"test-only-PHRASE-94!"
URL_SECRET = "test-only-connection-secret"
EMAIL = b"initial@example.test\r"
EMAIL_PROMPT = "Correo electrónico: ".encode()
HIDDEN_PROMPT = b"      > "
SGR = re.compile(rb"\x1b\[[0-9;]*m")


def interactive(backend, env, steps, expected, code, command=COMMAND, columns=54):
    master, slave = pty.openpty()
    fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack("HHHH", 24, columns, 0, 0))
    original = termios.tcgetattr(slave)
    child = None
    output = bytearray()

    def read_until(condition):
        deadline = time.monotonic() + 12
        while not condition():
            remaining = max(0, deadline - time.monotonic())
            if not select.select([master], [], [], remaining)[0]:
                raise AssertionError("La sesión PTY no alcanzó el estado esperado")
            output.extend(os.read(master, 8192))

    try:
        child = subprocess.Popen(
            command, cwd=backend, env=env, stdin=slave, stdout=slave, stderr=slave,
        )

        def plain_output():
            return SGR.sub(b"", output).replace("❯".encode(), b">")

        offset = 0
        for prompt, answer in steps:
            read_until(lambda: plain_output().find(prompt, offset) != -1)
            offset = plain_output().index(prompt, offset) + len(prompt)
            if answer is None:
                child.send_signal(signal.SIGTERM)
            else:
                assert not termios.tcgetattr(slave)[3] & termios.ECHO
                os.write(master, answer)
        read_until(lambda: expected in output)
        assert child.wait(timeout=12) == code
        while select.select([master], [], [], 0)[0]:
            output.extend(os.read(master, 8192))
        sensitive = [SECRET, OTHER, URL_SECRET.encode(), b"$argon2"]
        for key in ("DATABASE_URL", "MIGRATION_DATABASE_URL"):
            value = env.get(key, "")
            if value.startswith(("postgres:", "postgresql:")):
                sensitive.append(value.encode())
                password = urlsplit(value).password
                if password:
                    sensitive.append(password.encode())
        assert not any(value in output for value in sensitive)
        assert termios.tcgetattr(slave) == original
        return bytes(output)
    finally:
        if child is not None and child.poll() is None:
            child.kill()
            child.wait(timeout=12)
        termios.tcsetattr(slave, termios.TCSANOW, original)
        os.close(slave)
        os.close(master)


def corrected_credentials():
    return [
        (EMAIL_PROMPT, b"bad-email\r"),
        (EMAIL_PROMPT, EMAIL),
        (HIDDEN_PROMPT, b"short-secret\r"),
        (HIDDEN_PROMPT, EMAIL.upper()),
        (HIDDEN_PROMPT, SECRET + b"\r"),
        (HIDDEN_PROMPT, OTHER + b"\r"),
        (HIDDEN_PROMPT, SECRET + b"\r"),
        (HIDDEN_PROMPT, SECRET + b"\r"),
    ]


def assert_corrections(output):
    assert output.count(EMAIL_PROMPT) == 2
    assert output.count(b"Correo validado") == 1
    assert output.count(b"Usa entre 14 y 40 caracteres.") == 1
    assert b"Introduce un correo v" in output
    assert b"debe tener entre 14 y 40 caracteres." in output
    assert b"contrase\xc3\xb1a debe ser distinta de tu correo" in output
    assert b"Las contrase\xc3\xb1as no coinciden." in output
    assert b"short-secret" not in output and EMAIL.upper().strip() not in output


def setup(backend, env):
    # Usa un proyecto generado desechable SQLite con Auth, sin .env inicial.
    location = backend / ".env"
    assert not location.exists()
    env.pop("DATABASE_URL", None)
    env.pop("LOGIN_ABUSE_HMAC_KEY", None)
    env.update(AUTH_PASSWORD_MIN_LENGTH="14", AUTH_PASSWORD_MAX_LENGTH="40")
    output = interactive(
        backend, env, corrected_credentials(), b"Administrador inicial creado.", 0,
        ("npm", "run", "setup"),
    )
    assert_corrections(output)
    assert len(re.findall(rb"Backend {2,}\d+\.\d s\r\n", output)) == 1
    assert len(re.findall(rb"Migraciones {2,}Completadas\r\n", output)) == 1
    assert output.count(b"Creado con permisos 0600") == 1
    before = location.read_bytes()
    key = next(
        line.split(b"=", 1)[1] for line in before.splitlines()
        if line.startswith(b"LOGIN_ABUSE_HMAC_KEY=")
    )
    assert len(key) == 64 and key not in output
    subsequent = subprocess.run(
        (*COMMAND, "--", "--if-needed"), cwd=backend, env=env, capture_output=True, timeout=12,
    )
    assert subsequent.returncode == 0 and b"ya est" in subsequent.stdout
    assert EMAIL_PROMPT not in subsequent.stdout and location.read_bytes() == before
    print("SQLite setup PTY: corrección, etapas únicas y .env conservado")


def presentation(frontend, env):
    # Fake only npm installation, to make the elapsed time and interruption deterministic.
    with tempfile.TemporaryDirectory(prefix="brixa-setup-tty-") as directory:
        fake = Path(directory) / "npm.mjs"
        fake.write_text(
            'if (process.argv.includes("install")) setTimeout(() => {'
            'console.error("test-only-connection-secret");'
            'process.exit(Number(process.env.INSTALL_STATUS ?? 0)); }, 420);',
            encoding="utf8",
        )
        env = {
            **env, "TERM": "xterm-256color", "COLORTERM": "truecolor",
            "LC_ALL": "C.UTF-8", "TERM_PROGRAM": "WezTerm", "npm_execpath": str(fake),
        }
        env.pop("NO_COLOR", None)
        env.pop("FORCE_COLOR", None)
        env.pop("TMUX", None)
        env.pop("STY", None)
        command = ("node", "scripts/setup.mjs")
        spinner_label = b"Instalando dependencias"
        clear = b"\x1b[2K"
        violet = b"\x1b[38;2;180;160;255m"
        ready = b"Preparaci\xc3\xb3n completada"
        success = interactive(frontend, env, [], ready, 0, command)
        assert violet in success and success.count(spinner_label) >= 3
        assert clear in success and "│".encode() in success and b"Siguientes pasos" in success
        assert b"$ npm run dev" in success
        assert b"Tailwind CSS" not in success and b"React" not in success
        readme = (frontend.resolve() / "README.md").as_uri().encode()
        assert b"\x1b]8;;" + readme + b"\x1b\\README.md\x1b]8;;\x1b\\" in success
        without_links = interactive(
            frontend, {**env, "TERM_PROGRAM": "", "TMUX": "fixture"}, [], ready, 0, command,
        )
        assert b"README.md" in without_links and b"\x1b]8;" not in without_links
        for overrides in ({"NO_COLOR": "1"}, {"TERM": "dumb"}):
            plain = interactive(frontend, {**env, **overrides}, [], ready, 0, command)
            assert b"\x1b" not in plain and spinner_label not in plain
            if overrides.get("TERM") == "dumb":
                assert b"[OK]" in plain
        narrow = interactive(frontend, env, [], ready, 0, command, columns=30)
        assert b"Siguientes pasos" in narrow and b"$ npm run dev" in narrow
        assert "┌".encode() not in narrow
        for failure_env, steps, message, code in (
            ({**env, "INSTALL_STATUS": "31"}, [], b"fall\xc3\xb3 (c\xc3\xb3digo 31)", 1),
            (env, [(spinner_label, None)], b"preparaci\xc3\xb3n interrumpida", 130),
        ):
            failure = interactive(frontend, failure_env, steps, message, code, command)
            assert clear in failure and failure.rfind(clear) < failure.index(message)
            assert spinner_label not in failure[failure.index(message):]
            assert b"Preparaci\xc3\xb3n completada" not in failure
    print("Setup PTY: color, texto plano, animación y limpieza al completar, fallar o cancelar")


def setup_prompts(project, env):
    env = {**env, "TERM": "xterm-256color", "COLORTERM": "truecolor", "LC_ALL": "C.UTF-8"}
    env.pop("NO_COLOR", None)
    env.pop("FORCE_COLOR", None)
    command = ("node", "--input-type=module", "-e", """
import { terminalView as view } from "./scripts/setup-terminal.mjs";
try {
  const tls = await view.select("HTTPS", [
    {label: "Existentes", value: "existing"},
    {label: "Generar", value: "generate"},
    {label: "Más tarde", value: "later"},
  ], 0);
  const confirmed = await view.confirm("¿Continuar?");
  console.log(tls + ":" + confirmed);
} catch (error) {
  if (error.name !== "AbortError") throw error;
  console.log("Cancelado");
  process.exitCode = 130;
}
""")
    confirm = b"[y/N] "
    output = interactive(project, env, [
        (b"> Existentes", b"\x1b[B"),
        (b"> Generar", b"\x1b[B"),
        ("> Más tarde".encode(), b"\x1b[A"),
        (b"> Generar", b"\r"),
        (confirm, b"s\r"),
        (confirm, b"Y\r"),
    ], b"generate:true", 0, command)
    assert b"Respuesta" not in output
    assert b"Responde y o n." in output and b"\x1b[38;2;180;160;255m" in output
    narrow = interactive(project, {**env, "NO_COLOR": "1"}, [
        (b"[1]: ", b"8\r"),
        (b"[1]: ", b"\r"),
        (confirm, b"\r"),
    ], b"existing:false", 0, command, columns=29)
    assert b"Respuesta" in narrow
    assert b"1. Existentes" in narrow and b"Elige un n" in narrow and not SGR.search(narrow)
    for key in (b"\x03", b"\x04", None):
        interactive(project, env, [(b"> Existentes", key)], b"Cancelado", 130, command)
    interactive(project, env, [(b"> Existentes", b"\r"), (confirm, b"\x04")],
                b"Cancelado", 130, command)
    print("Setup PTY: flechas, Enter, confirmaciones, entradas inválidas, modo estrecho y cancelación")


def recovery(backend, engine, env):
    command = ("npm", "run", "auth:recover-admin")
    first = ("Contraseña: ".encode(), SECRET + b"\r")
    confirm = ("Confirma la contraseña: ".encode(), SECRET + b"\r")
    prompts = [first, confirm]
    failure = b"No se pudo recuperar"
    non_tty = subprocess.run(command, cwd=backend, env=env, input=SECRET, capture_output=True, timeout=12)
    assert non_tty.returncode == 1 and b"terminal interactiva" in non_tty.stderr
    assert SECRET not in non_tty.stdout + non_tty.stderr
    for key in (b"\x03", b"\x04"):
        interactive(backend, env, [(first[0], key)], b"cancelada", 130, command)
    interactive(backend, env, [first, (confirm[0], OTHER + b"\r")], b"no coinciden", 1, command)
    interactive(backend, env, [], b"sin argumentos.", 1, (*command, "--", "fixture-argument"))
    if engine == "postgres":
        owner = env.pop("BRIXA_TEST_BOOTSTRAP_OWNER_URL")
        interactive(backend, env, prompts, failure, 1, command)
        interactive(backend, {**env, "MIGRATION_DATABASE_URL": env["DATABASE_URL"]}, prompts, failure, 1, command)
        interactive(backend, {**env, "MIGRATION_DATABASE_URL": owner}, prompts, b"recuperada.", 0, command)
    else:
        with tempfile.TemporaryDirectory(prefix="brixa-recovery-tty-") as directory:
            env["DATABASE_URL"] = "file:" + str(Path(directory) / "auth.db")
            migration = (
                ("node", "--import", "tsx", "src/db/migrate.ts")
                if (backend / "src/db/migrate.ts").exists()
                else ("npm", "run", "db:migrate")
            )
            subprocess.run(migration, cwd=backend, env=env, check=True, timeout=20)
            interactive(backend, env, prompts, failure, 1, command)
            interactive(
                backend, env, [(EMAIL_PROMPT, EMAIL), (HIDDEN_PROMPT, first[1]), (HIDDEN_PROMPT, confirm[1])],
                b"Administrador inicial creado.", 0,
            )
            alternate = [(first[0], OTHER + b"\r"), (confirm[0], OTHER + b"\r")]
            interactive(backend, env, alternate, b"recuperada.", 0, command)
    print(f"{engine} PTY: recuperación, confirmación exacta, cancelación y terminal restaurada")


def local_account(backend, engine, env):
    # PostgreSQL usa la base desechable del contrato local-account.test.
    with tempfile.TemporaryDirectory(prefix="brixa-local-tty-") as directory:
        current = b"new-root@example.test\r"
        if engine == "sqlite":
            env["DATABASE_URL"] = "file:" + str(Path(directory) / "auth.db")
            subprocess.run(("npm", "run", "db:migrate"), cwd=backend, env=env, check=True, timeout=20)
            interactive(backend, env, [(EMAIL_PROMPT, current), (HIDDEN_PROMPT, OTHER + b"\r"),
                                       (HIDDEN_PROMPT, OTHER + b"\r")], b"Administrador inicial creado.", 0)
        target = (b"Correo actual: ", current)
        password = ("npm", "run", "auth:recover-password")
        change = ("npm", "run", "auth:change-email")
        first = ("Contraseña: ".encode(), SECRET + b"\r")
        confirm = "Confirma la contraseña: ".encode()
        steps = [target, first, (confirm, SECRET + b"\r")]
        for cmd in [password, change]:
            interactive(backend, env, [], b"sin argumentos.", 1, (*cmd, "--", "fixture-argument"))
            interactive(backend, env, [(target[0], b"\x03")], b"cancelada", 130, cmd)
        interactive(backend, env, [target, first, (confirm, OTHER + b"\r")], b"no coinciden", 1, password)
        if engine == "postgres":
            owner = env.pop("BRIXA_TEST_LOCAL_ACCOUNT_POSTGRES_URL")
            for config in [env, {**env, "MIGRATION_DATABASE_URL": env["DATABASE_URL"]}]:
                interactive(backend, config, steps, b"No se pudo", 1, password)
            env["MIGRATION_DATABASE_URL"] = owner
        else:
            interactive(backend, {**env, "DATABASE_URL": ":memory:"}, steps, b"No se pudo", 1, password)
        interactive(backend, env, steps, b"completada.", 0, password)
        new = b"changed@example.test\r"
        output = interactive(backend, env, [target, (b"Nuevo correo: ", new),
                             (b"Confirma el nuevo correo: ", new)], b"completada.", 0, change)
        assert current.strip() not in output and new.strip() not in output
        interactive(backend, env, steps, b"No se pudo", 1, password)
        interactive(backend, env, [(target[0], new), *steps[1:]], b"completada.", 0, password)
    print(f"{engine} PTY: recuperación y correo locales, separación de conexión y cancelación")


def main():
    backend, engine = Path(sys.argv[1]), sys.argv[2]
    env = {**os.environ}
    env.pop("MIGRATION_DATABASE_URL", None)
    env.pop("POSTGRES_PASSWORD", None)
    if sys.argv[3:] == ["compile"]:
        assert (backend / "src/auth/bootstrap-console.ts").is_file()
        subprocess.run(("npm", "run", "build"), cwd=backend, env=env, check=True, timeout=60)
        return
    if sys.argv[3:] == ["prompts"]:
        setup_prompts(backend, env)
        return
    if sys.argv[3:] == ["presentation"]:
        assert engine == "frontend"
        presentation(backend, env)
        return
    if sys.argv[3:] == ["local-account"]:
        local_account(backend, engine, env)
        return
    if sys.argv[3:] == ["recover"]:
        recovery(backend, engine, env)
        return
    if sys.argv[3:] == ["setup"]:
        assert engine == "sqlite"
        setup(backend, env)
        return
    prompts = [
        (EMAIL_PROMPT, EMAIL),
        (HIDDEN_PROMPT, SECRET + b"\r"),
        (HIDDEN_PROMPT, SECRET + b"\r"),
    ]
    non_tty = subprocess.run(
        COMMAND, cwd=backend, env=env, input=EMAIL + SECRET, capture_output=True, timeout=12,
    )
    assert non_tty.returncode == 1 and b"terminal interactiva" in non_tty.stderr
    assert OTHER not in non_tty.stdout + non_tty.stderr
    if engine == "postgres":
        fixture_url = env.pop("BRIXA_TEST_BOOTSTRAP_OWNER_URL", None)
        runtime_url = env.get("DATABASE_URL")
        env["DATABASE_URL"] = f"postgres://app_exec:{URL_SECRET}@localhost:1/test"
        failure = b"No se pudo completar el bootstrap."
        interactive(backend, env, [], failure, 1)
        env["MIGRATION_DATABASE_URL"] = env["DATABASE_URL"]
        interactive(backend, env, [], failure, 1)
        print("PostgreSQL PTY: URL privilegiada ausente y credencial runtime rechazada")
        if fixture_url:
            assert runtime_url
            env["DATABASE_URL"] = runtime_url
            env["MIGRATION_DATABASE_URL"] = fixture_url
            interactive(backend, env, prompts, b"Administrador inicial creado.", 0)
            interactive(backend, env, [], b"ya est", 1)
            print("PostgreSQL PTY: alta y reintento con conexión privilegiada aislada")
        return
    assert engine == "sqlite"
    with tempfile.TemporaryDirectory(prefix="brixa-tty-") as directory:
        env["DATABASE_URL"] = "file:" + str(Path(directory) / "auth.db")
        migration = (
            ("node", "--import", "tsx", "src/db/migrate.ts")
            if (backend / "src/db/migrate.ts").exists()
            else ("npm", "run", "db:migrate")
        )
        subprocess.run(migration, cwd=backend, env=env, check=True, timeout=20)
        for key in (b"\x03", b"\x04"):
            interactive(backend, env, prompts[:1] + [(prompts[1][0], key)], b"Bootstrap cancelado.", 130)
        interactive(backend, env, prompts[:2] + [(prompts[2][0], b"\x04")], b"Bootstrap cancelado.", 130)
        broken = interactive(backend, {**env, "DATABASE_URL": ":memory:"}, [], b"No se pudo completar", 1)
        assert EMAIL_PROMPT not in broken
        configured = {**env, "AUTH_PASSWORD_MIN_LENGTH": "14", "AUTH_PASSWORD_MAX_LENGTH": "40"}
        output = interactive(backend, configured, corrected_credentials(), b"Administrador inicial creado.", 0)
        assert_corrections(output)
        interactive(backend, env, [], b"ya est", 1)
    print("SQLite PTY: entrada oculta, terminal restaurada, cancelación, validación, éxito y reintento")


if __name__ == "__main__":
    main()
