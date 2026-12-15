"""SQL-level A/B of the directory row statement (current correlated counts vs grouped order count), 30 runs each."""
import json, os, statistics, subprocess, sys
CONTAINER = os.environ.get('BENCH_CONTAINER', 'shahm-bench-pg')
# Disposable containers only: never the Debug container or database.
if CONTAINER == 'shahm-pg-postgis-test' or 'debug' in CONTAINER or any('shahm_debug' in a for a in sys.argv[1:]):
    sys.exit('Refusing the Debug container or database: benchmarks run on a disposable container only.')
TEST_SOURCES = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'tests', 'Integration', 'Infrastructure', 'ApiClient.cs')
db, page_json = sys.argv[1], sys.argv[2]
ids = [i['areaId'] for i in json.load(open(page_json))['items']]
arr = "ARRAY[" + ",".join(f"'{i}'::uuid" for i in ids) + "]"
cols = "a.id, a.governorate_id, a.parent_area_id, a.name_ar, a.name_en, a.is_active, a.aliases, a.admin_notes, (SELECT count(*)::int FROM reference.areas AS a0 WHERE a0.parent_area_id = a.id), (SELECT count(*)::int FROM pricing.merchant_area_coverage AS m WHERE m.area_id = a.id)"
A = f"SELECT {cols}, (SELECT count(*)::int FROM orders.orders AS o WHERE o.destination_area_id = a.id), a.created_at, a.updated_at FROM reference.areas AS a WHERE a.id = ANY ({arr})"
B = f"SELECT {cols}, coalesce(oc.n, 0), a.created_at, a.updated_at FROM reference.areas AS a LEFT JOIN (SELECT o.destination_area_id, count(*)::int AS n FROM orders.orders AS o WHERE o.destination_area_id = ANY ({arr}) GROUP BY o.destination_area_id) AS oc ON oc.destination_area_id = a.id WHERE a.id = ANY ({arr})"
def run(sql):
    out = subprocess.run(['docker','exec',CONTAINER,'psql','-U','postgres','-X','-tA','-d',db,'-c',"EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) " + sql], capture_output=True, text=True, check=True).stdout
    p = json.loads(out)[0]; return p['Execution Time'], p['Plan'].get('Shared Hit Blocks', 0) + p['Plan'].get('Shared Read Blocks', 0), p
res = {}
for name, sql in (('A_correlated', A), ('B_grouped', B)):
    for _ in range(3): run(sql)
    runs = [run(sql) for _ in range(30)]
    res[name] = {'median_ms': round(statistics.median(r[0] for r in runs), 3), 'p95_ms': round(sorted(r[0] for r in runs)[28], 3), 'buffers': runs[-1][1]}
    json.dump(runs[-1][2], open(f"{page_json}.{db}.{name}.plan.json", 'w'), indent=1)
# Same results?
q = lambda sql: subprocess.run(['docker','exec',CONTAINER,'psql','-U','postgres','-X','-tA','-d',db,'-c',sql + " ORDER BY 1"], capture_output=True, text=True, check=True).stdout
res['identical_rows'] = q(A) == q(B)
print(db, json.dumps(res))
