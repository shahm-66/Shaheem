-- Bench seed (disposable DB only): 26 area records under the prototype order's governorate, 50,000 orders + quotes.
\set ON_ERROR_STOP on
CREATE TEMP TABLE proto AS SELECT o.*, a.governorate_id AS gov FROM orders.orders o JOIN reference.areas a ON a.id = o.destination_area_id ORDER BY o.order_number LIMIT 1;
CREATE TEMP TABLE bench_areas (n int, id uuid, parent uuid);
INSERT INTO bench_areas SELECT g, gen_random_uuid(), NULL FROM generate_series(1,20) g;
INSERT INTO bench_areas SELECT 20+g, gen_random_uuid(), (SELECT id FROM bench_areas WHERE n = g) FROM generate_series(1,6) g;
INSERT INTO reference.areas (id, governorate_id, parent_area_id, name_ar, is_active, aliases, created_at, updated_at)
SELECT b.id, p.gov, b.parent, 'منطقة قياس ' || lpad(b.n::text, 2, '0'), true, '{}', now(), now() FROM bench_areas b, proto p ORDER BY b.parent NULLS FIRST, b.n;
CREATE TEMP TABLE plan AS
SELECT g, gen_random_uuid() AS qid, gen_random_uuid() AS oid,
       CASE WHEN :'shape' = 'concentrated' THEN (SELECT id FROM bench_areas WHERE n = 1)
            ELSE (SELECT id FROM bench_areas WHERE n = 1 + (g % 26)) END AS area
FROM generate_series(1, 50000) g;
INSERT INTO orders.delivery_quotes (id, merchant_id, destination_area_id, delivery_fee_fils, created_by_user_id, created_at, expires_at)
SELECT pl.qid, p.merchant_id, pl.area, p.delivery_fee_fils, p.created_by_user_id, p.created_at, p.created_at + interval '15 minutes' FROM plan pl, proto p;
INSERT INTO orders.orders (id, merchant_id, created_by_user_id, pickup_location_id, destination_area_id, quote_id, order_kind, status,
  merchant_name_snapshot, pickup_point_snapshot, destination_label_snapshot, delivery_fee_fils, created_at, updated_at, origin)
SELECT pl.oid, p.merchant_id, p.created_by_user_id, p.pickup_location_id, pl.area, pl.qid, 'instant', 'pending_dispatch',
  p.merchant_name_snapshot, p.pickup_point_snapshot, 'قياس', p.delivery_fee_fils, p.created_at, p.created_at, 'merchant_portal' FROM plan pl, proto p;
SELECT :'shape' AS shape, (SELECT count(*) FROM orders.orders) AS orders, (SELECT count(*) FROM bench_areas) AS bench_areas;
