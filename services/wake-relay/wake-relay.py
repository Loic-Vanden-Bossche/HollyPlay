import ssl
import ipaddress
import os
import re
import socket
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


bind = ipaddress.IPv4Address(os.environ["WAKE_BIND"])
lan_address = ipaddress.IPv4Address(os.environ["WAKE_LAN_ADDRESS"])
network = ipaddress.IPv4Network(os.environ["WAKE_LAN"])
host = ipaddress.IPv4Address(os.environ["WAKE_HOST"])
mac = os.environ["WAKE_MAC"]
origin = os.environ["WAKE_ORIGIN"]
if (not network.is_private or not bind.is_private or bind in network
        or lan_address not in network or host not in network
        or {lan_address, host} & {network.network_address, network.broadcast_address}
        or host == lan_address or not re.fullmatch(r"[0-9a-fA-F]{12}", mac)):
    raise ValueError("Invalid Wake-on-LAN target or relay credentials")

packet = b"\xff" * 6 + bytes.fromhex(mac) * 16
lock = threading.Lock()
last_wake = float("-inf")


class WakeHandler(BaseHTTPRequestHandler):
    def setup(self):
        self.request.settimeout(4)
        super().setup()

    def respond(self, status):
        self.send_response(status)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_GET(self):
        self.respond(200 if self.path == "/healthz" else 404)

    def do_POST(self):
        global last_wake
        if self.path != "/wake":
            self.respond(404)
            return
        if self.headers.get("Origin") != origin:
            self.respond(403)
            return

        with lock:
            if time.monotonic() - last_wake >= 15:
                try:
                    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sender:
                        sender.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
                        sender.bind((str(lan_address), 0))
                        for attempt in range(3):
                            if attempt:
                                time.sleep(0.1)
                            sender.sendto(packet, (str(network.broadcast_address), 9))
                    last_wake = time.monotonic()
                    print("Wake-on-LAN packet sent", flush=True)
                except OSError as error:
                    self.log_error("Wake-on-LAN send failed: %s", error)
                    self.respond(503)
                    return
        self.respond(202)

    def log_request(self, code="-", size="-"):
        if self.path != "/healthz":
            super().log_request(code, size)


class WakeServer(ThreadingHTTPServer):
    # Perform the bounded handshake in the worker, never in the accept loop.
    def finish_request(self, request, client_address):
        request.settimeout(4)
        try:
            with context.wrap_socket(request, server_side=True) as secure:
                super().finish_request(secure, client_address)
        except (ssl.SSLError, TimeoutError, ConnectionResetError):
            return


context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
context.load_cert_chain("/relay/server.crt", "/relay/server.key")
context.load_verify_locations("/relay/client-ca.crt")
context.verify_mode = ssl.CERT_REQUIRED
WakeServer((str(bind), int(os.environ["WAKE_PORT"])), WakeHandler).serve_forever()
