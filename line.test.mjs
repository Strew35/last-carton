import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { analyze } from './line.mjs';
import { check } from './check.mjs';

const { split, late, adaptive } = JSON.parse(
  readFileSync(new URL('./fixtures.json', import.meta.url))
);
const review = (input, readings = {}) => {
  const result = analyze(input, readings);
  assert.equal(check(input, readings, result), true);
  return result;
};

test('same four cartons, opposite answers, exactly one useful scan', () => {
  const r = review(split);
  assert.equal(r.verdict, 'HOLD');
  assert.equal(r.next, 'A');
  assert.deepEqual(r.delivered, [44, 48]);
  assert.deepEqual(r.coefficients, { A: 2, C: 0, B: 2 });
  assert.equal(r.repriced, 48);
  assert.equal(r.closedAtRisk, true);
  assert.equal(r.plan.depth, 1);
  assert.deepEqual(
    r.witness.map((w) => w.status),
    ['OPEN', 'FILLED']
  );
  assert.equal(r.witness[0].labels.C, r.witness[1].labels.C);
});
test('all nine UI states, including the irrelevant scan', () => {
  for (const a of [null, 10, 12])
    for (const c of [null, 10, 12]) {
      const r = review(split, { ...(a && { A: a }), ...(c && { C: c }) });
      assert.equal(r.worlds, (a ? 1 : 2) * (c ? 1 : 2));
      assert.equal(r.verdict, !a ? 'HOLD' : a === 10 ? 'OPEN' : 'FILLED');
      assert.equal(r.next, a ? null : 'A');
      assert.equal(r.closedAtRisk, a !== 12);
    }
});
test('a late reversal changes the answer, its retry does not', () => {
  const before = { ...late, through: 3, events: late.events.filter((e) => e.seq < 4) };
  assert.equal(review(before).verdict, 'FILLED');
  const after = review(late);
  assert.equal(after.verdict, 'OPEN');
  assert.deepEqual(after.delivered, [26]);
  assert.equal(after.retries, 1);
  assert.equal(after.repriced, 30);
  assert.deepEqual(review({ ...late, events: late.events.slice(0, -1) }).delivered, [26]);
});
test('scan C first in the three-label case, C=12 ends the inquiry', () => {
  const result = review(adaptive);
  assert.equal(result.next, 'C');
  assert.equal(result.plan.depth, 3);
  assert.equal(result.plan.work, 14);
  assert.equal(review(adaptive, { C: 12 }).verdict, 'OVER');
  assert.equal(review(adaptive, { C: 10, A: 11, B: 12 }).verdict, 'FILLED');
  assert.equal(review(adaptive, { C: 10, A: 10 }).verdict, 'OPEN');
});
test('agreement on status can leave different physical quantities', () => {
  const result = review({ ...split, ordered: 53 });
  assert.equal(result.verdict, 'OPEN');
  assert.equal(result.next, null);
  assert.deepEqual(result.remaining, [5, 9]);
  assert.equal(review({ ...split, ordered: 40 }).verdict, 'OVER');
});
test('changing the present-day catalog never changes physical evidence', () => {
  for (const current of [1, 8, 10, 12, 16, 100]) {
    const r = review({ ...split, current });
    assert.deepEqual(r.delivered, [44, 48]);
    assert.equal(r.repriced, current * 4);
  }
});
test('two picks from the same run must use the same label', () => {
  const x = structuredClone(split);
  x.events[4].pack = 'A';
  const r = review(x);
  assert.deepEqual(r.delivered, [40, 48]);
  assert.equal(r.worlds, 4);
});
test('empty, confirmed feeds have no shipments', () => {
  const r = review({ ...split, events: [], through: 0 });
  assert.deepEqual(r.delivered, [0]);
  assert.equal(r.verdict, 'OPEN');
});
function* permutations(a) {
  if (a.length === 0) yield [];
  for (const [i, x] of a.entries()) {
    for (const rest of permutations(a.filter((_, j) => j !== i))) yield [x, ...rest];
  }
}
test('all 120 arrival orders agree even with a replay', () => {
  const expected = { ...review(split), retries: 1 };
  let n = 0;
  for (const events of permutations(split.events)) {
    assert.deepEqual(review({ ...split, events: [...events, { ...events[0] }] }), expected);
    n++;
  }
  assert.equal(n, 120);
});
test('independent oracle across 864 synthetic ledger variants', () => {
  let n = 0;
  for (let a = 1; a <= 4; a++)
    for (let b = 1; b <= 3; b++)
      for (let ordered = 1; ordered <= 72; ordered++) {
        const input = structuredClone(adaptive);
        input.events[0].ship = a;
        input.events[1].ship = b;
        input.ordered = ordered;
        review(input);
        n++;
      }
  assert.equal(n, 864);
});
test('eight active labels reach the bounded worst case', () => {
  const labels = [...'ABCDEFGH'];
  const x = {
    ...split,
    ordered: 84,
    through: 8,
    packs: Object.fromEntries(labels.map((k) => [k, [11, 10]])),
    events: labels.map((pack, i) => ({ id: 'p' + i, pack, seq: i + 1, ship: 1 })),
  };
  const r = review(x);
  assert.equal(r.worlds, 256);
  assert.equal(r.plan.depth, 8);
  x.packs.I = [10, 11];
  x.events.push({ id: 'p8', pack: 'I', seq: 9, ship: 1 });
  x.through = 9;
  assert.throws(() => analyze(x), /eight/);
});

for (const [reason, mutate] of [
  ['conflicting retry', (x) => x.events.push({ ...x.events[0], ship: 1 })],
  ['sequence collision', (x) => (x.events[1].seq = 1)],
  ['missing final row', (x) => x.events.pop()],
  ['reused gap', (x) => (x.events[1].seq = 6)],
  ['extra event beyond watermark', (x) => (x.through = 4)],
  ['orphan reversal', (x) => (x.events[2].of = 'absent')],
  ['future pick reversal', (x) => (x.events[2].of = 'backorder03')],
  ['excessive reversal', (x) => (x.events[2].undo = 2)],
  ['second reversal exceeds balance', (x) => (x.events[3].of = 'pick02')],
  ['invented factor', (x) => (x.events[0].pack = 'new')],
  ['fractional cartons', (x) => (x.events[0].ship = 0.5)],
  ['substituted loose unit', (x) => (x.packs.EA = [2])],
  ['zero units', (x) => (x.events[2].undo = 0)],
  ['mixed operations', (x) => (x.events[0].undo = 1)],
  ['unbounded factor', (x) => (x.packs.A = [Number.MAX_SAFE_INTEGER])],
  ['duplicate pack options', (x) => (x.packs.A = [10, 10])],
  ['empty label', (x) => (x.packs.A = [])],
  ['foreign line field', (x) => (x.events[0].line = 'other')],
  ['blank line id', (x) => (x.line = '  ')],
  ['invalid ERP state', (x) => (x.erp = 'FILLED')],
])
  test('stop on ' + reason, () => {
    const input = structuredClone(split);
    mutate(input);
    assert.throws(() => analyze(input));
  });
test('refuse unsupported readings', () => {
  for (const readings of [{ A: 11 }, { C: '10' }, { X: 10 }, { B: 12 }])
    assert.throws(() => analyze(split, readings), /label reading/);
});
test('oracle rejects plausible fabricated decisions', () => {
  for (const alter of [
    (r) => (r.verdict = 'FILLED'),
    (r) => (r.next = 'C'),
    (r) => (r.plan.depth = 0),
    (r) => (r.plan.branches[10].status = 'FILLED'),
    (r) => (r.histories[0].total = 48),
    (r) => (r.remaining = [0]),
    (r) => (r.witness = []),
  ]) {
    const result = structuredClone(analyze(split));
    alter(result);
    assert.throws(() => check(split, {}, result));
  }
});
