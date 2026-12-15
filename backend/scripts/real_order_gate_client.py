"""Real-order gate end-to-end client (loopback only; D-A127, D-A128). Signs in as the fixture's Merchant (synthetic test
password read from the test sources, never printed), takes a quote and tries to create an order. Prints the order
request's HTTP status (403 when the gate refuses with orders_not_enabled, otherwise "status:code").

Usage: real_order_gate_client.py PORT CONTAINER DATABASE [--origin ORIGIN] [--team-env VAR] [--header NAME:VALUE]...
  --origin    browser Origin for the merchant_web sign-in (default http://localhost:5173)
  --team-env  name of the environment variable holding the team access token (the token never appears in argv)
  --header    extra header on every request, e.g. Host or forwarding headers sent through a test proxy"""
import argparse, json, os, re, subprocess, sys, urllib.error, urllib.request, uuid

parser = argparse.ArgumentParser()
parser.add_argument('port'); parser.add_argument('container'); parser.add_argument('db')
parser.add_argument('--origin', default='http://localhost:5173')
parser.add_argument('--team-env', default=None, help='name of the environment variable holding the team token')
parser.add_argument('--header', action='append', default=[])
args = parser.parse_args()
if args.container == 'shahm-pg-postgis-test' or 'debug' in args.container or 'shahm_debug' in args.db:
    sys.exit('Refusing the Debug container or database.')

src = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'tests', 'Integration', 'Infrastructure', 'ApiClient.cs')
password = re.search(r'StrongPassword = "([^"]+)"', open(src).read()).group(1)
q = lambda sql: subprocess.run(['docker', 'exec', args.container, 'psql', '-U', 'postgres', '-tA', '-d', args.db, '-c', sql],
                               capture_output=True, text=True, check=True).stdout.strip()
user = q("select u.username from auth.users u join accounts.merchants m on m.user_id = u.id limit 1")
area = q("select p.area_id from pricing.merchant_area_prices p join accounts.merchants m on m.id = p.merchant_id where p.is_active limit 1")
base = f'http://127.0.0.1:{args.port}/api/v1'
extra = dict(h.split(':', 1) for h in args.header)
team = os.environ.get(args.team_env) if args.team_env else None


def call(path, body, token=None, key=None):
    headers = {'Content-Type': 'application/json', 'Origin': args.origin, **extra}
    if team: headers['X-Shahm-Team-Access'] = team
    if token: headers['Authorization'] = 'Bearer ' + token
    if key: headers['Idempotency-Key'] = key
    req = urllib.request.Request(base + path, data=json.dumps(body).encode(), headers=headers, method='POST')
    try:
        with urllib.request.urlopen(req) as r: return r.status, json.loads(r.read() or b'{}')
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or b'{}')


status, login = call('/auth/login', {'username': user, 'password': password, 'clientType': 'merchant_web'})
if status != 200: sys.exit(f'login failed: {status} {login.get("code")}')
token = login['accessToken']
status, quote = call('/merchant/delivery-quotes', {'destinationAreaId': area}, token)
if status != 201: sys.exit(f'quote failed: {status} {quote.get("code")}')
status, body = call('/merchant/orders', {'quoteId': quote['quoteId'], 'destinationAreaId': area}, token, str(uuid.uuid4()))
print(status if status != 403 or body.get('code') == 'orders_not_enabled' else f'{status}:{body.get("code")}')
