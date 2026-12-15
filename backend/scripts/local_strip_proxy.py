"""A same-machine reverse proxy for the real-order gate threat test (D-A128). Loopback only.
Usage: local_strip_proxy.py LISTEN_PORT TARGET_PORT MODE
  MODE strip:   drops every forwarding header and rewrites Host to the target (a deliberately disguising proxy)
  MODE forward: adds X-Forwarded-For/Proto and keeps the caller's Host (an ordinary reverse proxy)"""
import http.client, sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

LISTEN, TARGET, MODE = int(sys.argv[1]), int(sys.argv[2]), sys.argv[3]
HOP = {'connection', 'keep-alive', 'proxy-connection', 'te', 'trailer', 'transfer-encoding', 'upgrade', 'content-length'}
FORWARDING = {'forwarded', 'x-forwarded-for', 'x-forwarded-host', 'x-forwarded-proto', 'x-forwarded-port', 'x-forwarded-prefix',
              'x-real-ip', 'via', 'x-original-for', 'x-original-host', 'x-original-proto', 'x-client-ip', 'x-cluster-client-ip',
              'cf-connecting-ip', 'true-client-ip', 'fastly-client-ip', 'x-envoy-external-address', 'x-azure-clientip'}


class Proxy(BaseHTTPRequestHandler):
    def _relay(self):
        body = self.rfile.read(int(self.headers.get('Content-Length') or 0))
        headers = {k: v for k, v in self.headers.items() if k.lower() not in HOP}
        if MODE == 'strip':
            headers = {k: v for k, v in headers.items() if k.lower() not in FORWARDING and k.lower() != 'host'}
            headers['Host'] = f'127.0.0.1:{TARGET}'
        else:
            headers['X-Forwarded-For'] = self.headers.get('X-Forwarded-For', self.client_address[0])
            headers['X-Forwarded-Proto'] = 'https'
        upstream = http.client.HTTPConnection('127.0.0.1', TARGET, timeout=30)
        upstream.request(self.command, self.path, body=body or None, headers=headers)
        answer = upstream.getresponse()
        data = answer.read()
        self.send_response(answer.status)
        for k, v in answer.getheaders():
            if k.lower() not in HOP: self.send_header(k, v)
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    do_GET = do_POST = do_PUT = do_PATCH = do_DELETE = _relay

    def log_message(self, *args):  # nothing is logged (requests carry tokens)
        pass


ThreadingHTTPServer(('127.0.0.1', LISTEN), Proxy).serve_forever()
