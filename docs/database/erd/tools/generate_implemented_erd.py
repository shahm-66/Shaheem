"""Generate an editable draw.io ERD from the PostgreSQL catalog of a migrated SHAHM database.

Usage: PGHOST=… PGPORT=… PGUSER=… PGDATABASE=<migrated db> python3 -I generate_implemented_erd.py <out.drawio> [page name] [diagram id]
Reads only pg_catalog. Column types come from format_type(), so precision, scale, lengths, arrays and
PostGIS types are rendered exactly as stored (numeric(3,2), varchar(100), text[], geography(Point,4326)).
Stored generated columns are marked GENERATED. Only the tables that exist are drawn, so the same script
serves R1 and later migrations; add new tables to `grid` when a migration adds them.

2026-12-05: types now read from format_type (fixes numeric shown without precision/scale); schemas
reference and pricing added for migration CatalogueMerchantsPricingR2.
2026-12-06: accounts.captain_registration_requests added for migration CaptainRegistrationR3 (D-A103).
2026-12-06: schema orders (delivery_quotes, orders, order_assignments) added for migration OrdersR4 (D-A104–D-A106).
2026-12-09: finance.wallet_recharges and finance.wallet_entries added for migration FinanceWalletR5 (D-A109).
"""
import subprocess, sys, html

def q(sql):
    out = subprocess.run(["psql", "-X", "-AtF", "\t", "-c", sql], capture_output=True, text=True, check=True).stdout
    return [l.split("\t") for l in out.splitlines() if l]

SCHEMAS = "('auth','accounts','finance','tracking','system','reference','pricing','orders')"

def short_type(t):
    """Keeps the catalog type but uses the usual short spellings."""
    return (t.replace("character varying", "varchar")
             .replace("timestamp with time zone", "timestamptz")
             .replace("public.geography", "geography"))

cols = q(f"""select n.nspname||'.'||c.relname, a.attname, format_type(a.atttypid, a.atttypmod),
  case when a.attnotnull then 'NO' else 'YES' end, a.attgenerated
  from pg_attribute a join pg_class c on c.oid=a.attrelid join pg_namespace n on n.oid=c.relnamespace
  where c.relkind='r' and n.nspname in {SCHEMAS} and c.relname<>'__ef_migrations_history' and a.attnum>0 and not a.attisdropped
  order by n.nspname, c.relname, a.attnum""")
pk = set((r[0], r[1]) for r in q(f"""select conrelid::regclass::text, a.attname from pg_constraint k join pg_attribute a on a.attrelid=k.conrelid and a.attnum=any(k.conkey) where k.contype='p' and connamespace::regnamespace::text in {SCHEMAS}"""))
fks = q(f"""select k.conname, conrelid::regclass::text, a.attname, confrelid::regclass::text from pg_constraint k join pg_attribute a on a.attrelid=k.conrelid and a.attnum=k.conkey[1] where k.contype='f' and connamespace::regnamespace::text in {SCHEMAS} order by 1""")
fkcols = set((r[1], r[2]) for r in fks)
tables = {}
for t, c, ty, nullable, generated in cols:
    tables.setdefault(t, []).append((c, short_type(ty) + (" GENERATED" if generated == "s" else ""), nullable))

colors = {"auth": "#dae8fc", "accounts": "#d5e8d4", "finance": "#fff2cc", "tracking": "#e1d5e7", "system": "#f5f5f5",
          "reference": "#ffe6cc", "pricing": "#f8cecc", "orders": "#b1ddf0"}
grid = [["auth.users", "auth.user_sessions", "auth.refresh_tokens", "system.audit_events"],
        ["auth.roles", "auth.user_roles", "auth.username_reservations", "system.idempotency_records"],
        ["accounts.user_profiles", "accounts.captains", "finance.wallets", "tracking.captain_availability"],
        ["auth.user_claims", "auth.user_logins", "auth.user_tokens", "auth.role_claims"],
        ["reference.governorates", "reference.areas", "reference.merchant_categories"],
        ["accounts.merchants", "accounts.merchant_pickup_locations", "pricing.merchant_area_prices", "pricing.merchant_area_coverage"],
        ["accounts.captain_registration_requests"],
        ["orders.delivery_quotes", "orders.orders", "orders.order_assignments"],
        ["finance.wallet_recharges", "finance.wallet_entries"]]
laid_out = [t for row in grid for t in row]
missing = set(tables) - set(laid_out)
assert not missing, f"add to grid: {missing}"
# Drawing order (cell ids) stays the R1 order first, so regenerating an older diagram changes only real differences.
draw_order = ["auth.users", "auth.roles", "auth.user_roles", "auth.username_reservations", "auth.user_sessions", "auth.refresh_tokens",
              "auth.user_claims", "auth.user_logins", "auth.user_tokens", "auth.role_claims",
              "accounts.user_profiles", "accounts.captains", "finance.wallets", "tracking.captain_availability",
              "system.idempotency_records", "system.audit_events",
              "reference.governorates", "reference.areas", "reference.merchant_categories",
              "accounts.merchants", "accounts.merchant_pickup_locations", "pricing.merchant_area_prices", "pricing.merchant_area_coverage",
              "accounts.captain_registration_requests",
              "orders.delivery_quotes", "orders.orders", "orders.order_assignments",
              "finance.wallet_recharges", "finance.wallet_entries"]
assert set(draw_order) == set(laid_out)
order = [t for t in draw_order if t in tables]

W, RH, HDR = 300, 22, 28
cells, ids, positions = [], {}, {}
y = 40
for row in grid:
    present = [t for t in row if t in tables]
    if not present:
        continue
    h = max(HDR + RH * len(tables[t]) for t in present)
    for i, t in enumerate(present):
        positions[t] = (40 + i * (W + 120), y)
    y += h + 90
n = 2
for t in order:
    tid = f"t{n}"; n += 1; ids[t] = tid; x, yy = positions[t]; schema = t.split(".")[0]
    cells.append(f'<mxCell id="{tid}" value="{html.escape(t)}" style="swimlane;fontStyle=1;childLayout=stackLayout;horizontal=1;startSize={HDR};horizontalStack=0;resizeParent=1;resizeLast=0;collapsible=1;marginBottom=0;fillColor={colors[schema]};strokeColor=#666666;rounded=0;" vertex="1" parent="1"><mxGeometry x="{x}" y="{yy}" width="{W}" height="{HDR + RH * len(tables[t])}" as="geometry"/></mxCell>')
    for j, (c, ty, nl) in enumerate(tables[t]):
        tag = ("PK " if (t, c) in pk else "") + ("FK " if (t, c) in fkcols else "")
        label = f"{tag}{c} : {ty}{'' if nl == 'YES' else ' NOT NULL'}"
        style = "text;strokeColor=none;fillColor=none;align=left;verticalAlign=middle;spacingLeft=6;overflow=hidden;rotatable=0;" + ("fontStyle=1;" if (t, c) in pk else "")
        cells.append(f'<mxCell id="{tid}c{j}" value="{html.escape(label)}" style="{style}" vertex="1" parent="{tid}"><mxGeometry y="{HDR + RH * j}" width="{W}" height="{RH}" as="geometry"/></mxCell>')
for k, (name, src, col, dst) in enumerate(fks):
    cells.append(f'<mxCell id="e{k}" value="{html.escape(name)}" style="edgeStyle=orthogonalEdgeStyle;rounded=0;html=1;endArrow=ERmandOne;startArrow=ERmany;fontSize=9;labelBackgroundColor=#ffffff;" edge="1" parent="1" source="{ids[src]}" target="{ids[dst]}"><mxGeometry relative="1" as="geometry"/></mxCell>')
page = html.escape(sys.argv[2] if len(sys.argv) > 2 else "Implemented schema")
diagram_id = html.escape(sys.argv[3] if len(sys.argv) > 3 else "implemented")
xml = f'''<mxfile host="generated" version="24.0.0"><diagram id="{diagram_id}" name="{page}"><mxGraphModel dx="1600" dy="1000" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="0" pageScale="1" math="0" shadow="0"><root><mxCell id="0"/><mxCell id="1" parent="0"/>{''.join(cells)}</root></mxGraphModel></diagram></mxfile>
'''
open(sys.argv[1], "w").write(xml)
print(len(tables), "tables", sum(len(v) for v in tables.values()), "columns", len(fks), "fks")
