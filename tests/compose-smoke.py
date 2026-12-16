"""Run in a disposable checkout with a local Docker Engine."""

import http.client
import json
from pathlib import Path
import secrets
import ssl
import subprocess
import sys
import tempfile
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import hollyplay as hp


def run(*args, password=None):
    with patch.object(sys, "argv", ["hollyplay.py", *args]):
        if password:
            with patch.object(sys.stdin, "readline", return_value=password):
                hp.main()
        else:
            hp.main()


def check():
    password = secrets.token_hex(24)
    run("install", "--server", "127.0.0.1", "--port", "18443",
        "--password-stdin", "--skip-pairing", password=password)
    assert password not in hp.ENV.read_text()
    assert not json.loads((hp.STATE / "config.json").read_text())["web_server"]["first_login_create_admin"]
    cert = hp.CA.read_bytes()
    trust = ssl.create_default_context(cafile=str(hp.CA))
    origin = "https://127.0.0.1:18443"

    def request(path, status, cookie="", data=None):
        client = http.client.HTTPSConnection("127.0.0.1", 18443, context=trust, timeout=10)
        try:
            client.request("POST" if data else "GET", path, json.dumps(data) if data else None,
                           headers={"Origin": origin, "Cookie": cookie, "Content-Type": "application/json"})
            response = client.getresponse()
            assert response.status == status, (path, response.status)
            return response.getheader("Set-Cookie", "").split(";")[0], response.read()
        finally:
            client.close()

    def login(value, status=200):
        challenge, _ = request("/api/auth/config", 200)
        return request("/api/auth/local", status, challenge, {"password": value})[0]

    assert b'data-direct="true"' in request("/", 200)[1]
    assert b"%{" not in request("/stream.html", 200)[1]
    request("/config.js", 200)
    request("/notice.txt", 200)
    request("/license.txt", 200)
    request("/admin-pair.html", 404)
    request("/.hollyplay/server.env", 404)
    request("/api/library.json", 401)
    login("wrong", 401)
    old = login(password)
    assert json.loads(request("/api/library.json", 200, old)[1]) == []
    request("/api/admin/users", 404, old)
    run("stop")
    run("start")
    request("/api/user", 200, old)
    new_password = secrets.token_hex(24)
    run("password", "--password-stdin", password=new_password)
    request("/api/user", 401, old)
    login(password, 401)
    request("/api/user", 200, login(new_password))
    assert cert == hp.CA.read_bytes()
    hp.setup()
    print("PASS clean install, TLS, local identity, isolated gateway, restart and password reset")


if __name__ == "__main__":
    # Use a unique project, port and fresh checkout. Never operate on an existing installation.
    with tempfile.TemporaryDirectory() as tmp:
        hp.PROJECT = "hp-test-" + secrets.token_hex(6)
        hp.ROOT = Path(tmp)
        tracked = subprocess.check_output(["git", "ls-files", "-z"]).decode().split("\0")
        for entry in filter(None, tracked):
            target = hp.ROOT / entry
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(Path(entry).read_bytes())
        hp.STATE = hp.ROOT / ".hollyplay"
        hp.ENV = hp.STATE / "server.env"
        hp.CA = hp.STATE / "root.crt"
        try:
            check()
        finally:
            if hp.ENV.exists():
                hp.compose("down", "--volumes", "--rmi", "local")
