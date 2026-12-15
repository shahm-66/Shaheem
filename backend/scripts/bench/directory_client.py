"""Local benchmark client (loopback only). Signs in as a seeded test Admin with the synthetic fixture password read
from the test sources (never printed) and times GET requests. Usage: directory_client.py PORT DB PATH N WARMUP"""
import json, os, re, statistics, subprocess, sys, time, urllib.request
CONTAINER = os.environ.get('BENCH_CONTAINER', 'shahm-bench-pg')
# Disposable containers only: never the Debug container or database.
if CONTAINER == 'shahm-pg-postgis-test' or 'debug' in CONTAINER or any('shahm_debug' in a for a in sys.argv[1:]):
    sys.exit('Refusing the Debug container or database: benchmarks run on a disposable container only.')
TEST_SOURCES = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'tests', 'Integration', 'Infrastructure', 'ApiClient.cs')
port, db, path, n, warm = sys.argv[1], sys.argv[2], sys.argv[3], int(sys.argv[4]), int(sys.argv[5])
src = open(TEST_SOURCES).read()
password = re.search(r'StrongPassword = "([^"]+)"', src).group(1)
user = subprocess.run(['docker','exec',CONTAINER,'psql','-U','postgres','-tA','-d',db,'-c',
  "select u.username from auth.users u join auth.user_roles ur on ur.user_id=u.id join auth.roles r on r.id=ur.role_id where r.name='Admin' and u.is_active order by u.created_at limit 1"],
  capture_output=True, text=True, check=True).stdout.strip()
base = f'http://127.0.0.1:{port}/api/v1'
req = urllib.request.Request(base + '/auth/login', data=json.dumps({'username': user, 'password': password, 'clientType': 'admin_web'}).encode(),
  headers={'Content-Type': 'application/json', 'Origin': 'http://localhost:5173'})
token = json.load(urllib.request.urlopen(req))['accessToken']
def get():
    r = urllib.request.Request(base + path, headers={'Authorization': 'Bearer ' + token})
    t = time.perf_counter(); body = urllib.request.urlopen(r).read(); return time.perf_counter() - t, body
for _ in range(warm): get()
times = []; body = b''
for _ in range(n):
    dt, body = get(); times.append(dt * 1000)
times.sort(); q = lambda p: times[min(len(times)-1, int(round(p/100*len(times)))-1)]
print(json.dumps({'n': n, 'p50_ms': round(statistics.median(times),2), 'p95_ms': round(q(95),2), 'p99_ms': round(q(99),2), 'max_ms': round(times[-1],2), 'bytes': len(body)}))
open(sys.argv[6] if len(sys.argv) > 6 else '/dev/null','wb').write(body)
