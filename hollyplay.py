#!/usr/bin/env python3
"""Install and operate an independent, single-owner HollyPlay server."""

import argparse
import getpass
import hashlib
import ipaddress
import json
import os
from pathlib import Path
import secrets
import ssl
import subprocess
import sys
import tempfile
import time
import urllib.request

ROOT = Path(__file__).resolve().parent
STATE = ROOT / ".hollyplay"
ENV = STATE / "server.env"
CA = STATE / "root.crt"
PROJECT = "hollyplay"


def write(path, text, readable=False):
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", newline="\n",
                                     dir=STATE, delete=False) as tmp:
        tmp.write(text)
    if readable:
        # Docker's unprivileged services need to read these individual bind
        # mounts. The enclosing directory is accessible only to the operator.
        os.chmod(tmp.name, 0o644)
    os.replace(tmp.name, path)


def save(config):
    write(ENV, "".join(f"{key}={value}\n" for key, value in config.items()))


def read_config():
    if not ENV.exists():
        raise ValueError("Run python3 hollyplay.py install first.")
    return dict(line.split("=", 1) for line in ENV.read_text().splitlines())


def command(*args):
    return ["docker", "compose", "-p", PROJECT, "--env-file", str(ENV),
            "-f", str(ROOT / "deploy/compose.yaml"), *args]


# Never inherit site credentials, Compose overrides or an unrelated .env file.
CLEAN = {k: v for k, v in os.environ.items()
         if not k.upper().startswith(("HP_", "COMPOSE_"))}
CLEAN["COMPOSE_DISABLE_ENV_FILE"] = "1"


def compose(*args, capture=False, stdin=None):
    return subprocess.run(command(*args), check=True, cwd=ROOT, env=CLEAN,
                          stdout=subprocess.PIPE if capture else None,
                          input=stdin, encoding="utf-8").stdout


def lan(value):
    ip = ipaddress.IPv4Address(value)
    if not any(ip in ipaddress.ip_network(net) for net in
               ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16")):
        raise ValueError("Enter a private LAN IPv4 address.")
    return str(ip)


def password(piped):
    if piped:
        value = sys.stdin.readline().rstrip("\r\n")
    else:
        if not sys.stdin.isatty():
            raise ValueError("Use a terminal or supply the password via --password-stdin.")
        value = getpass.getpass("Choose an owner password (12 or more characters): ")
        if value != getpass.getpass("Repeat the password: "):
            raise ValueError("Passwords do not match.")
    if len(value) < 12 or len(value.encode()) > 1024 or not value.strip():
        raise ValueError("Use at least 12 characters and at most 1024 UTF-8 bytes.")
    salt = secrets.token_bytes(16)
    key = hashlib.scrypt(value.encode(), salt=salt, n=32768, r=8, p=1,
                         maxmem=67108864, dklen=32)
    return salt.hex() + ":" + key.hex()


def gateway_config(bootstrap):
    write(STATE / "config.json", json.dumps({
        "web_server": {"bind_address": "0.0.0.0:8080", "session_cookie_secure": True,
                       "first_login_create_admin": bootstrap,
                       "first_login_assign_global_hosts": False},
        "webrtc": {"ice_servers": []},
        "moonlight": {"pair_device_name": "HollyPlay"}
    }), readable=True)


def endpoint(host, port):
    bind = "127.0.0.1" if host in ("localhost", "127.0.0.1") else lan(host)
    if not 1024 <= port <= 65535:
        raise ValueError("Choose a port from 1024 to 65535.")
    return {"HP_BIND": bind, "HP_HOST": host, "HP_PORT": str(port),
            "HP_ADDRESS": f"{host}:{port}"}


def initialize(opts):
    if ENV.exists():
        print("Reusing the existing installation and password.")
        return read_config()
    for resource in ("volume", "container"):
        existing = subprocess.check_output(
            ["docker", resource, "ls", "-q", "--filter",
             "label=com.docker.compose.project=" + PROJECT], env=CLEAN)
        if existing.strip():
            raise ValueError("Existing HollyPlay resources found. Restore .hollyplay before proceeding.")
    host = opts.server or input("Server LAN IPv4 address (Enter for localhost only): ").strip() or "localhost"
    config = endpoint(host, opts.port)
    config["HP_HASH"] = password(opts.password_stdin)
    for name in ("DB", "PORTAL", "ADMIN", "PLAYER"):
        config["HP_" + name] = secrets.token_hex(24)
    STATE.mkdir(mode=0o700, exist_ok=True)
    STATE.chmod(0o700)
    write(STATE / "library.json", "[]\n", readable=True)
    gateway_config(True)
    save(config)
    return config


def setup(address=None):
    args = ["run", "--rm", "-T", "--no-deps", "setup"]
    if address:
        args.append(address)
    result = None
    with subprocess.Popen(command(*args), cwd=ROOT, env=CLEAN,
                          stdout=subprocess.PIPE, encoding="utf-8") as process:
        for line in process.stdout:
            if line.startswith("RESULT="):
                result = json.loads(line[7:])
            else:
                print(line.rstrip(), flush=True)
        if process.wait() or (address and not result):
            raise ValueError("Gateway setup failed. The previous library was preserved.")
    return result


def start(config):
    compose("up", "-d", "--wait", "web")
    url = "https://" + config["HP_ADDRESS"]
    for i in range(30):
        try:
            cert = compose("exec", "-T", "web", "cat",
                           "/data/caddy/pki/authorities/local/root.crt", capture=True)
            ctx = ssl.create_default_context(cadata=cert)
            client = urllib.request.build_opener(urllib.request.ProxyHandler({}),
                                                urllib.request.HTTPSHandler(context=ctx))
            with client.open(url + "/api/auth/config", timeout=4) as response:
                if json.load(response).get("local") is not True:
                    raise ValueError("Unexpected portal authentication mode.")
            write(CA, cert)
            fingerprint = hashlib.sha256(ssl.PEM_cert_to_DER_cert(cert)).hexdigest()
            print(f"Trust only the public certificate at {CA} on your client.")
            print("Root certificate SHA-256:", fingerprint)
            print("Open", url)
            return
        except (OSError, subprocess.CalledProcessError):
            if i == 29:
                raise ValueError("HTTPS verification failed. Check the server IP and Docker services.")
            time.sleep(1)


def install(config):
    print("Building the server. The first build can take several minutes.", flush=True)
    compose("build", "gateway", "migrate", "api", "web")
    compose("up", "-d", "--wait", "db", "gateway")
    for service in ("migrate", "grants"):
        compose("run", "--rm", "-T", "--no-deps", service)
    if not config.get("HP_READY"):
        setup()
        gateway_config(False)
        compose("up", "-d", "--force-recreate", "gateway")
        setup()
        config["HP_READY"] = "1"
        save(config)
    # Force reload of bind mounts even after an interrupted installation.
    compose("up", "-d", "--no-deps", "--force-recreate", "--wait", "api")
    compose("up", "-d", "--no-deps", "--force-recreate", "web")
    start(config)


def pair(config, address):
    if address != config.get("HP_PC"):
        print("Open the PIN page in Sunshine on your gaming PC.", flush=True)
    result = setup(lan(address))
    config.update(HP_ID=str(result["host_id"]), HP_PC=address)
    write(STATE / "library.json", json.dumps(result["games"]) + "\n", readable=True)
    save(config)
    compose("up", "-d", "--no-deps", "--force-recreate", "--wait", "api")
    print(f"Imported {len(result['games'])} apps. Refresh https://{config['HP_ADDRESS']}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="action", required=True)
    first = sub.add_parser("install", help="Build and start a private server")
    first.add_argument("--server", help="Server LAN IPv4 address or localhost")
    first.add_argument("--port", type=int, default=8443)
    change = sub.add_parser("address", help="Change the portal address or port")
    change.add_argument("server", help="Server LAN IPv4 address or localhost")
    change.add_argument("--port", type=int)
    target = first.add_mutually_exclusive_group()
    target.add_argument("--pc", help="Sunshine LAN IPv4 address")
    target.add_argument("--skip-pairing", action="store_true")
    sub.add_parser("pair", help="Connect a Sunshine host").add_argument("pc", nargs="?")
    reset = sub.add_parser("password", help="Change the password and revoke every session")
    for item in (first, reset):
        item.add_argument("--password-stdin", action="store_true", help="Read one line from stdin")
    for name in ("sync", "status", "start", "stop", "update", "down"):
        sub.add_parser(name)
    opts = parser.parse_args()
    action = opts.action
    subprocess.run(["docker", "compose", "version"], env=CLEAN, check=True, stdout=subprocess.DEVNULL)
    config = initialize(opts) if action == "install" else read_config()
    if action in ("install", "update"):
        install(config)
        if action == "install" and not opts.skip_pairing and (opts.pc or "HP_PC" not in config):
            pc = opts.pc or input("Sunshine PC LAN IPv4 address (Enter to pair later): ").strip()
            if pc:
                pair(config, pc)
    elif action == "pair":
        pair(config, opts.pc or input("Sunshine PC LAN IPv4 address: ").strip())
    elif action == "sync":
        if not config.get("HP_PC"):
            raise ValueError("Run python3 hollyplay.py pair first.")
        pair(config, config["HP_PC"])
    elif action == "address":
        config.update(endpoint(opts.server, opts.port if opts.port is not None else int(config["HP_PORT"])))
        save(config)
        start(config)
    elif action == "password":
        config["HP_HASH"] = password(opts.password_stdin)
        compose("stop", "api")
        compose("exec", "-T", "db", "psql", "-X", "-U", "postgres", "-d", "hollyplay",
                "-v", "ON_ERROR_STOP=1", "-c", 'DELETE FROM "Session";')
        save(config)
        start(config)
    elif action == "start":
        start(config)
    elif action == "status":
        compose("ps", "-a")
    else:
        compose(action)


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, subprocess.CalledProcessError, EOFError, KeyboardInterrupt) as error:
        sys.exit(f"Setup stopped. {error}")
