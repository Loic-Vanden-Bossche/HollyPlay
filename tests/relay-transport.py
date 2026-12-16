"""Exercise the real nginx template and wake TLS listener in a networkless namespace."""
import base64
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time

web, worker = sys.argv[1:]
openssl = shutil.which("openssl") or r"C:\Program Files\Git\usr\bin\openssl.exe"


def run(*args, **kw):
    return subprocess.check_output(args, text=True, **kw).strip()


with tempfile.TemporaryDirectory() as folder:
    tmp = Path(folder) / "relay"
    tmp.mkdir()
    tmp.chmod(0o755)  # Readable from the container, inside a private host directory.
    shutil.copy("apps/infrastructure/app/ui-nginx.conf", tmp / "template")
    def cert(name, issuer=None):
        def generate(*args):
            run(openssl, *args, cwd=tmp, stderr=subprocess.PIPE)
        generate("req", "-new", "-nodes", "-newkey", "rsa:2048", "-keyout", name+".key",
                 "-subj", "/CN="+name+".hollyplay.internal", "-out", name+".csr")
        flags = ["-CA", issuer+".crt", "-CAkey", issuer+".key", "-CAcreateserial"] if issuer else ["-signkey", name+".key"]
        (tmp/"ext").write_text("basicConstraints=critical,CA:TRUE\nkeyUsage=critical,keyCertSign,cRLSign\nsubjectKeyIdentifier=hash" if not issuer else
                               "subjectAltName=DNS:"+name+".hollyplay.internal\nauthorityKeyIdentifier=keyid:always\nsubjectKeyIdentifier=hash")
        generate("x509", "-req", "-days", "1", "-in", name+".csr", "-out", name+".crt",
                 "-extfile", "ext", *flags)
    cert("ca")
    cert("client-ca")
    cert("wake-client", "client-ca")
    cert("next-client", "client-ca")
    cert("control-client", "ca")
    cert("controller-client", "ca")
    cert("other", "ca")
    cert("wake", "ca")
    for item in ("crt", "key"):
        shutil.copy(tmp / ("wake."+item), tmp / ("server."+item))
    # Only disposable keys inside a private temp directory. The image runs as uid 101.
    for file in tmp.glob("*.key"):
        file.chmod(0o644)
    mount = ["-v", str(tmp)+":/relay:ro"]
    for enabled in ("true", "false"):
        address = '"127.0.0.1"' if enabled == "true" else "null"
        options = f'admin_pairing_enabled={enabled},dualsense_enabled={enabled},session_control_enabled={enabled},wake_relay_address={address}'
        expr = 'base64encode(templatefile("template",{'+options+',admin_port=8081,portal_hostname="hp.test",gateway="127.0.0.1",host="127.0.0.1",port=48144,session_port=48146,wake_port=48147}))'
        data = run("terraform", "console", "-no-color", input=expr+"\n", cwd=tmp)
        conf = tmp / (enabled+".conf")
        conf.write_bytes(base64.b64decode(data.strip('"')))
        run("docker","run","--rm","--network","none","--read-only","--tmpfs","/tmp",*mount,
            "--entrypoint","/usr/sbin/nginx",web,"-t","-c","/relay/"+conf.name)
    env = dict(WAKE_BIND="127.0.0.1", WAKE_HOST="192.168.10.2", WAKE_LAN_ADDRESS="192.168.10.1",
               WAKE_LAN="192.168.10.0/24", WAKE_MAC="000000000000", WAKE_ORIGIN="https://hp.test", WAKE_PORT="48147")
    container = run("docker","run","-d","--rm","--network","none",*mount,
        *[arg for k,v in env.items() for arg in ("-e",k+"="+v)],worker,"python","-BI","/code/wake-relay.py")
    try:
        # Never submit a wake request. Only the authenticated health endpoint is read.
        probe = """
import ssl,socket,sys
ctx=ssl.create_default_context(cafile='/relay/ca.crt')
if sys.argv[1]!='missing':
    ctx.load_cert_chain('/relay/'+sys.argv[1]+'.crt','/relay/'+sys.argv[1]+'.key')
try:
    with ctx.wrap_socket(socket.create_connection(('127.0.0.1',48147),3),server_hostname='wake.hollyplay.internal') as s:
        s.sendall(b'GET /healthz HTTP/1.0\\r\\n\\r\\n')
        print('ok' if b'200' in s.recv(64) else 'denied')
except (ssl.SSLError,ConnectionResetError) as error:
    if sys.argv[1] in ('wake-client','next-client'): raise
    print('denied')
"""
        time.sleep(1)
        for name in ("wake-client","missing","other","control-client","controller-client","next-client"):
            result=run("docker","exec",container,"python","-BI","-c",probe,name)
            assert result == ("ok" if name in ("wake-client","next-client") else "denied"), (name,result)
    finally:
        run("docker","stop","-t","1",container)
    print("PASS nginx feature combinations, authenticated wake health, missing and untrusted clients")
