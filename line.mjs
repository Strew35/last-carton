// One line, one SKU, whole units. Do not infer a pack from the receipt date.
const id = (s) => typeof s === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/.test(s);
const qty = (n) => Number.isInteger(n) && n > 0 && n <= 1_000_000;
const record = (o) => o && typeof o === 'object' && !Array.isArray(o);
const sorted = (a) => [...new Set(a)].sort((x, y) => x - y);
const requireThat = (ok, code) => {
  if (!ok) throw new Error(code);
};
function fields(obj, allowed) {
  return (
    record(obj) &&
    Object.keys(obj).length === allowed.length &&
    allowed.every((k) => Object.hasOwn(obj, k))
  );
}

export function ledger(input) {
  requireThat(
    fields(input, ['line', 'ordered', 'current', 'through', 'erp', 'packs', 'events']) &&
      typeof input.line === 'string' &&
      input.line.trim() &&
      input.line.length <= 64 &&
      qty(input.ordered) &&
      qty(input.current) &&
      ['OPEN', 'CLOSED'].includes(input.erp) &&
      record(input.packs) &&
      Array.isArray(input.events) &&
      input.events.length <= 500 &&
      Number.isInteger(input.through) &&
      input.through >= 0 &&
      input.through <= 500,
    'invalid line or incomplete watermark'
  );
  const factors = new Map([['EA', [1]]]);
  for (const [label, options] of Object.entries(input.packs)) {
    requireThat(
      id(label) &&
        label !== 'EA' &&
        Array.isArray(options) &&
        [1, 2].includes(options.length) &&
        options.every(qty) &&
        new Set(options).size === options.length,
      'invalid label options'
    );
    factors.set(label, sorted(options));
  }
  requireThat(factors.size <= 33, 'too many labels');
  const byId = new Map(),
    moves = new Map();
  for (const event of input.events) {
    requireThat(record(event) && id(event.id) && qty(event.seq), 'invalid event');
    const outgoing = Object.hasOwn(event, 'ship');
    requireThat(
      outgoing
        ? fields(event, ['id', 'seq', 'pack', 'ship']) &&
            factors.has(event.pack) &&
            qty(event.ship)
        : fields(event, ['id', 'seq', 'of', 'undo']) && id(event.of) && qty(event.undo),
      'unknown pack or malformed movement'
    );
    const canonical = [event.seq, event.pack, event.ship, event.of, event.undo].join('|');
    if (byId.has(event.id)) {
      requireThat(byId.get(event.id) === canonical, 'conflicting retry');
      continue;
    }
    requireThat(!moves.has(event.seq), 'sequence collision');
    byId.set(event.id, canonical);
    moves.set(event.seq, event);
  }
  requireThat(moves.size === input.through, 'incomplete or stale batch');
  const lots = new Map();
  for (let n = 1; n <= input.through; n++) {
    const e = moves.get(n);
    requireThat(e, 'missing movement');
    if ('ship' in e) lots.set(e.id, { pack: e.pack, units: e.ship });
    else {
      const original = lots.get(e.of);
      requireThat(original && original.units >= e.undo, 'unmatched or excessive reversal');
      original.units -= e.undo;
    }
  }
  const coefficients = new Map();
  for (const { pack, units } of lots.values()) {
    coefficients.set(pack, (coefficients.get(pack) ?? 0) + units);
  }
  for (const label of factors.keys()) {
    if (!coefficients.has(label)) factors.delete(label);
  }
  const uncertain = [...factors.keys()].filter((k) => factors.get(k).length > 1).sort();
  requireThat(uncertain.length <= 8, 'more than eight unknown labels');
  return { factors, coefficients, uncertain, retries: input.events.length - moves.size };
}

function status(total, ordered) {
  return total === ordered ? 'FILLED' : total < ordered ? 'OPEN' : 'OVER';
}

// Exact minimax depth for the status question. A branch ends as soon as
// all remaining histories agree, even if different quantities are possible.
export function inspectionPlan(rows, labels) {
  const memo = new Map();
  function visit(list, left) {
    const first = list[0].status;
    if (list.every((row) => row.status === first))
      return { depth: 0, work: 0, status: first };
    const key = list.map((row) => row.index).join(',');
    if (memo.has(key)) return memo.get(key);
    let best;
    for (const label of left) {
      const groups = new Map();
      for (const row of list) {
        const value = row.labels[label];
        if (!groups.has(value)) groups.set(value, []);
        groups.get(value).push(row);
      }
      if (groups.size < 2) continue;
      const rest = left.filter((k) => k !== label);
      const branches = [...groups].map(([value, subset]) => [value, visit(subset, rest)]);
      const depth = 1 + Math.max(...branches.map(([, b]) => b.depth));
      const work = list.length + branches.reduce((s, [, b]) => s + b.work, 0);
      if (!best || depth < best.depth || (depth === best.depth && work < best.work))
        best = { label, depth, work, branches: Object.fromEntries(branches) };
      if (depth === 1) break;
    }
    requireThat(best, 'inconsistent histories');
    memo.set(key, best);
    return best;
  }
  return visit(rows, labels);
}

export function analyze(input, readings = {}) {
  const { factors, coefficients, uncertain, retries } = ledger(input);
  requireThat(record(readings), 'invalid readings');
  for (const [label, value] of Object.entries(readings)) {
    requireThat(
      uncertain.includes(label) && factors.get(label).includes(value),
      'label reading contradicts manifest'
    );
    factors.set(label, [value]);
  }
  let rows = [{ labels: {}, total: 0 }];
  let repriced = 0;
  for (const [label, units] of coefficients) {
    repriced += units * (label === 'EA' ? 1 : input.current);
    rows = rows.flatMap((row) =>
      factors.get(label).map((value) => ({
        labels: { ...row.labels, [label]: value },
        total: row.total + units * value,
      }))
    );
  }
  const histories = rows.map((row, index) => ({
    ...row,
    index,
    status: status(row.total, input.ordered),
  }));
  const active = uncertain.filter(
    (k) => factors.get(k).length > 1 && coefficients.get(k) > 0
  );
  const plan = inspectionPlan(histories, active);
  const verdict = plan.status ?? 'HOLD';
  const delivered = sorted(histories.map((h) => h.total));
  const remaining = sorted(delivered.map((n) => input.ordered - n));
  const witness = plan.label
    ? [histories[0], histories.find((h) => h.status !== histories[0].status)]
    : [];
  return {
    line: input.line,
    verdict,
    next: plan.label ?? null,
    delivered,
    remaining,
    worlds: histories.length,
    coefficients: Object.fromEntries(coefficients),
    repriced,
    closedAtRisk: input.erp === 'CLOSED' && verdict !== 'FILLED',
    retries,
    plan,
    witness,
    histories,
  };
}
