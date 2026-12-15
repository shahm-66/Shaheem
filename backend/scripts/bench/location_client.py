"""Times PUT /captain/location (loopback, seeded test Captain, synthetic fixture password never printed).
Usage: location_client.py PORT DB N WARMUP -> stored (new samples) and ignored (same sample repeated) latencies."""
import datetime, json, os, re, statistics, subprocess, sys, time, urllib.request
CONTAINER = os.environ.get('BENCH_CONTAINER', 'shahm-bench-pg')
# Disposable containers only: never the Debug container or database.
if CONTAINER == 'shahm-pg-postgis-test' or 'debug' in CONTAINER or any('shahm_debug' in a for a in sys.argv[1:]):
    sys.exit('Refusing the Debug container or database: benchmarks run on a disposable container only.')
TEST_SOURCES = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'tests', 'Integration', 'Infrastructure', 'ApiClient.cs')
port, db, n, warm = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4])
password = re.search(r'StrongPassword = "([^"]+)"', open(TEST_SOURCES).read()).group(1)
user = subprocess.run(['docker','exec',CONTAINER,'psql','-U','postgres','-tA','-d',db,'-c',
  "select u.username from auth.users u join auth.user_roles ur on ur.user_id=u.id join auth.roles r on r.id=ur.role_id join accounts.captains c on c.user_id=u.id where r.name='Captain' and u.is_active order by u.created_at limit 1"],
  capture_output=True, text=True, check=True).stdout.strip()
base = f'http://127.0.0.1:{port}/api/v1'
def call(method, path, body, token=None):
    h = {'Content-Type': 'application/json'}
    if token: h['Authorization'] = 'Bearer ' + token
    r = urllib.request.Request(base + path, data=json.dumps(body).encode(), headers=h, method=method)
    t = time.perf_counter(); out = urllib.request.urlopen(r).read(); return (time.perf_counter() - t) * 1000, out
token = json.loads(call('POST', '/auth/login', {'username': user, 'password': password, 'clientType': 'captain_mobile'})[1])['accessToken']
t0 = datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(minutes=1)
def report(i): return call('PUT', '/captain/location', {'latitude': 31.96, 'longitude': 35.91, 'accuracyMeters': 15, 'capturedAt': (t0 + datetime.timedelta(milliseconds=i)).isoformat()}, token)
i = 0
for _ in range(warm): i += 1; report(i)
stored = []; ignored = []
for _ in range(n):
    i += 1; dt, body = report(i); assert json.loads(body)['accepted'] is True; stored.append(dt)
    dt, body = report(i); assert json.loads(body)['accepted'] is False; ignored.append(dt)
def s(x): x = sorted(x); return {'p50_ms': round(statistics.median(x), 2), 'p95_ms': round(x[int(len(x)*0.95)-1], 2), 'p99_ms': round(x[int(len(x)*0.99)-1], 2)}
print(json.dumps({'n': n, 'stored': s(stored), 'ignored': s(ignored)}))
