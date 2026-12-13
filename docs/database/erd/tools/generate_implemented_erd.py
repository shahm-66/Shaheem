"""Generate an editable draw.io ERD from the PostgreSQL catalog of a migrated SHAHM database.

Usage: PGHOST=… PGPORT=… PGUSER=… PGDATABASE=<migrated db> python3 -I generate_implemented_erd.py <out.drawio> [page name] [diagram id]
Reads only pg_catalog. Column types come from format_type(), so precision, scale, lengths, arrays and
PostGIS types are rendered exactly as stored (numeric(3,2), varchar(100), text[], geography(Point,4326)).
The catalog views include named UNIQUE constraints, unique indexes (with predicates), and CHECK constraints.
Stored generated columns are marked GENERATED. Only the tables that exist are drawn, so the same script
serves R1 and later migrations; add new tables to `grid` when a migration adds them.

2026-12-05: types now read from format_type (fixes numeric shown without precision/scale); schemas
reference and pricing added for migration CatalogueMerchantsPricingR2.
2026-12-06: accounts.captain_registration_requests added for migration CaptainRegistrationR3 (D-A103).
2026-12-06: schema orders (delivery_quotes, orders, order_assignments) added for migration OrdersR4 (D-A104–D-A106).
2026-12-09: finance.wallet_recharges and finance.wallet_entries added for migration FinanceWalletR5 (D-A109).
2026-12-11: schema dispatch (order_offers), orders.order_events and tracking.captain_latest_locations added for
migration DispatchPrivateOfferC1 (D-A117); C2 and OrdersAdminExternalR7 add columns only.
"""
import html
import subprocess
import sys
import textwrap
import xml.etree.ElementTree as ET

def q(sql):
    out = subprocess.run(["psql", "-X", "-AtF", "\t", "-c", sql], capture_output=True, text=True, check=True).stdout
    return [l.split("\t") for l in out.splitlines() if l]

SCHEMAS = "('auth','accounts','finance','tracking','system','reference','pricing','orders','dispatch')"

def short_type(t):
    """Keeps the catalog type but uses the usual short spellings."""
    return (t.replace("character varying", "varchar")
             .replace("timestamp with time zone", "timestamptz")
             .replace("public.geography", "geography"))

def append_catalog_constraints(document, diagram_id, records):
    """Add editable constraint definitions and per-table links without changing the FK layout."""
    master = document.find("diagram/mxGraphModel/root")
    by_table = {}
    for table, name, kind, definition in records:
        by_table.setdefault(table, []).append((name, kind, definition))

    def cell(root, cell_id, value, x, y, width, height, style, link=None, attributes=None):
        props = {"id": cell_id, "value": value, "vertex": "1", "parent": "1", "style": style}
        if link:
            # Draw.io reads the page link from the cell's XML value object.
            metadata = {"id": props.pop("id"), "label": props.pop("value"), "link": "data:page/id," + link}
            metadata.update(attributes or {})
            root = ET.SubElement(root, "object", metadata)
        else:
            props.update(attributes or {})
        node = ET.SubElement(root, "mxCell", props)
        ET.SubElement(node, "mxGeometry", {
            "as": "geometry", "x": str(x), "y": str(y), "width": str(width), "height": str(height)
        })

    text = "text;html=1;whiteSpace=wrap;verticalAlign=middle;align=left;spacingLeft=10;strokeColor=none;fillColor=none;fontFamily=Arial;"
    button = "rounded=1;html=1;whiteSpace=wrap;align=center;fontFamily=Arial;fontSize=13;fillColor=#EAF4EE;strokeColor=#72917A;fontColor=#214E36;"
    heading = "rounded=0;html=1;whiteSpace=wrap;verticalAlign=middle;align=left;spacingLeft=12;fontFamily=Arial;fontSize=16;fontStyle=1;fillColor=#EAF4EE;strokeColor=#72917A;fontColor=#214E36;"
    item = "rounded=0;html=1;whiteSpace=wrap;verticalAlign=middle;align=left;spacingLeft=12;spacingRight=12;fontFamily=Arial;fontSize=14;fillColor=#FFFFFF;strokeColor=#D1D9D4;fontColor=#26382D;"
    summary_id = diagram_id + "-constraints"

    def tab(page_id, title, introduction):
        page = ET.SubElement(document, "diagram", {"id": page_id, "name": title})
        model = ET.SubElement(page, "mxGraphModel", {
            "dx": "1400", "dy": "900", "grid": "1", "gridSize": "10", "page": "0",
            "pageWidth": "1540", "pageHeight": "1100", "background": "#FCFCFA"
        })
        root = ET.SubElement(model, "root")
        ET.SubElement(root, "mxCell", {"id": "0"})
        ET.SubElement(root, "mxCell", {"id": "1", "parent": "0"})
        cell(root, "title", title, 40, 30, 1130, 48, text + "fontSize=28;fontStyle=1;fontColor=#214E36;")
        cell(root, "intro", introduction, 40, 87, 1460, 50, text + "fontSize=15;fontColor=#475569;")
        cell(root, "master", "← Tables and FKs", 1300, 37, 200, 36, button, diagram_id)
        return model, root

    schemas = sorted({table.split(".")[0] for table in by_table})
    page_id_for = {schema: f"{summary_id}-{schema}" for schema in schemas}
    check_count = sum(kind == "CHECK" for _, _, kind, _ in records)
    unique_count = len(records) - check_count
    cell(master, "catalog-constraints", f"Constraints → {unique_count} UNIQUE · {check_count} CHECK",
         40, -55, 300, 38, button, summary_id)
    cell(master, "catalog-key", "PK = primary key · FK = foreign key · columns without NOT NULL are nullable",
         370, -55, 890, 38, text + "fontSize=14;")
    for table in list(master):
        name = table.get("value")
        if name not in by_table or not table.get("style", "").startswith("swimlane;"):
            continue
        geo = table.find("mxGeometry")
        x, y, height, width = (int(geo.get(key)) for key in ("x", "y", "height", "width"))
        checks = sum(kind == "CHECK" for _, kind, _ in by_table[name])
        uniques = len(by_table[name]) - checks
        label = " · ".join(f"{count} {kind}" for count, kind in ((uniques, "UNIQUE"), (checks, "CHECK")) if count)
        cell(master, f"constraints-{table.get('id')}", f"{label} →", x, y + height + 5, width, 27,
             button, page_id_for[name.split(".")[0]], {"catalogTable": name})

    _, key = tab(summary_id, "Implemented constraints · index",
        f"{unique_count} UNIQUE constraints/indexes and {check_count} CHECK constraints from PostgreSQL. Primary keys are shown on the table diagram.")
    for index, schema in enumerate(schemas):
        same_schema = [r for r in records if r[0].startswith(schema + ".")]
        count_check = sum(r[2] == "CHECK" for r in same_schema)
        cell(key, "schema-" + schema,
             f"{schema} · {len(same_schema) - count_check} UNIQUE · {count_check} CHECK →",
             40 + (index % 2) * 744, 170 + (index // 2) * 75, 714, 56, button, page_id_for[schema])
    cell(key, "legend", "UNIQUE constraint = named alternate key. UNIQUE INDEX includes predicates and NULLS NOT DISTINCT where present. CHECK text is the PostgreSQL catalog definition.",
         40, 489, 1460, 56, text + "fontSize=15;")

    for schema in schemas:
        model, root = tab(page_id_for[schema], f"Constraints · {schema}",
            "Definitions from pg_get_constraintdef / pg_get_indexdef. Filtered indexes include their WHERE predicate.")
        cell(root, "key", "← Constraint index", 1070, 37, 200, 36, button, summary_id)
        y = 160
        index = 0
        for table, constraints in sorted(by_table.items()):
            if not table.startswith(schema + "."):
                continue
            cell(root, f"table-{index}", table, 40, y, 1460, 38, heading)
            y += 38
            for name, kind, definition in constraints:
                lines = textwrap.wrap(definition, width=143, break_long_words=True, break_on_hyphens=False)
                value = (f"<b>{html.escape(name)}</b> &nbsp;·&nbsp; {kind}"
                         '<div style="font:13px monospace;line-height:1.35;margin-top:4px">'
                         + "<br/>".join(html.escape(line) for line in lines) + "</div>")
                height = 40 + 19 * len(lines)
                cell(root, f"constraint-{index}", value, 40, y, 1460, height, item,
                     attributes={"catalogTable": table, "catalogKind": kind, "catalogName": name, "catalogDefinition": definition})
                index += 1
                y += height
            y += 27
        model.set("pageHeight", str(max(820, y + 30)))
    return unique_count, check_count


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
          "reference": "#ffe6cc", "pricing": "#f8cecc", "orders": "#b1ddf0", "dispatch": "#fad9d5"}
grid = [["auth.users", "auth.user_sessions", "auth.refresh_tokens", "system.audit_events"],
        ["auth.roles", "auth.user_roles", "auth.username_reservations", "system.idempotency_records"],
        ["accounts.user_profiles", "accounts.captains", "finance.wallets", "tracking.captain_availability"],
        ["auth.user_claims", "auth.user_logins", "auth.user_tokens", "auth.role_claims"],
        ["reference.governorates", "reference.areas", "reference.merchant_categories"],
        ["accounts.merchants", "accounts.merchant_pickup_locations", "pricing.merchant_area_prices", "pricing.merchant_area_coverage"],
        ["accounts.captain_registration_requests"],
        ["orders.delivery_quotes", "orders.orders", "orders.order_assignments"],
        ["finance.wallet_recharges", "finance.wallet_entries"],
        ["dispatch.order_offers", "orders.order_events", "tracking.captain_latest_locations"]]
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
              "finance.wallet_recharges", "finance.wallet_entries",
              "dispatch.order_offers", "orders.order_events", "tracking.captain_latest_locations"]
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
constraints = q(f"""select n.nspname||'.'||t.relname, c.conname,
    case c.contype when 'u' then 'UNIQUE constraint' else 'CHECK' end,
    pg_get_constraintdef(c.oid)
  from pg_constraint c join pg_class t on t.oid=c.conrelid join pg_namespace n on n.oid=t.relnamespace
  where n.nspname in {SCHEMAS} and t.relname<>'__ef_migrations_history' and c.contype in ('u','c')""")
unique_indexes = q(f"""select n.nspname||'.'||t.relname, idx.relname,
    case when i.indpred is null then 'UNIQUE INDEX' else 'PARTIAL UNIQUE INDEX' end,
    pg_get_indexdef(idx.oid)
  from pg_index i join pg_class t on t.oid=i.indrelid join pg_class idx on idx.oid=i.indexrelid
  join pg_namespace n on n.oid=t.relnamespace
  where n.nspname in {SCHEMAS} and t.relname<>'__ef_migrations_history' and i.indisunique and i.indisvalid
  and not exists (select 1 from pg_constraint c where c.conindid=idx.oid and c.contype in ('p','u','x'))""")
page = html.escape(sys.argv[2] if len(sys.argv) > 2 else "Implemented schema")
diagram_id = html.escape(sys.argv[3] if len(sys.argv) > 3 else "implemented")
xml = f'''<mxfile host="generated" version="24.0.0"><diagram id="{diagram_id}" name="{page}"><mxGraphModel dx="1600" dy="1000" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="0" pageScale="1" math="0" shadow="0"><root><mxCell id="0"/><mxCell id="1" parent="0"/>{''.join(cells)}</root></mxGraphModel></diagram></mxfile>
'''
document = ET.fromstring(xml)
records = sorted(constraints + unique_indexes)
if records:
    unique_count, check_count = append_catalog_constraints(document, document.find("diagram").get("id"), records)
else:
    unique_count, check_count = 0, 0
ET.indent(document, space="  ")
ET.ElementTree(document).write(sys.argv[1], encoding="utf-8", xml_declaration=True)
print(len(tables), "tables", sum(len(v) for v in tables.values()), "columns", len(fks), "fks", unique_count, "unique", check_count, "checks")
