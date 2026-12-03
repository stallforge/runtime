/** Pure analyzer for soak deliveries: [{ entity, version, at }]. */
export function analyze(deliveries) {
  const byEntity = new Map();
  let order_violations = 0;
  for (const row of deliveries) {
    const key = row.entity;
    const prev = byEntity.get(key) ?? 0;
    if (row.version !== prev + 1) order_violations += 1;
    byEntity.set(key, Math.max(prev, row.version));
  }
  let expected = 0;
  for (const last of byEntity.values()) expected += last;
  const skipped = Math.max(0, expected - deliveries.length);
  return { skipped, order_violations, delivered: deliveries.length, entities: byEntity.size };
}
