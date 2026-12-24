import assert from 'node:assert/strict';

const distinct = (values) => [...new Set(values)].sort((a, b) => a - b);

// Independent oracle for valid inputs. Each ternary digit is a low scan (0),
// a high scan (1), or no scan yet (2). Fixing a digit always lowers the key.
// This lets us prove the depth bound bottom-up, without trusting the plan.
function bounds(unknown, histories) {
  const table = [];
  for (let key = 0; key < 3 ** unknown.length; key++) {
    let index = 0,
      size = 1;
    const choices = [];
    for (const [i, label] of unknown.entries()) {
      const place = 3 ** i;
      const digit = Math.floor(key / place) % 3;
      if (digit !== 2) {
        index = 2 * index + digit;
        continue;
      }
      size *= 2;
      const low = table[key - 2 * place],
        high = table[key - place];
      choices.push({
        label,
        low,
        high,
        depth: 1 + Math.max(low.depth, high.depth),
        work: low.work + high.work,
      });
    }
    // Agreement on both halves of any one partition certifies a constant state.
    const split = choices[0];
    if (!split || (split.low.status && split.low.status === split.high.status)) {
      const status = split ? split.low.status : histories[index].status;
      table.push({ status, depth: 0, work: 0 });
    } else {
      choices.sort(
        (a, b) =>
          a.depth - b.depth ||
          a.work - b.work ||
          (a.label < b.label ? -1 : a.label > b.label ? 1 : 0)
      );
      const best = choices[0];
      best.work += size;
      table.push(best);
    }
  }
  return table.at(-1);
}

function checkPlan(node, bound, options) {
  if (bound.status) {
    assert.deepEqual(node, bound, 'leaf must settle every matching history');
    return;
  }
  const { label, depth, work, low, high } = bound;
  assert.ok(node && node.branches, 'missing inspection');
  const { branches, ...decision } = node;
  assert.deepEqual(decision, { label, depth, work }, 'incorrect inspection or cost');
  const [small, large] = options.get(label);
  assert.deepEqual(Object.keys(branches).sort(), [String(small), String(large)].sort());
  checkPlan(branches[small], low, options);
  checkPlan(branches[large], high, options);
}

export function check(input, readings = {}, result) {
  // Count each sequence once. Apply signed events directly in each world.
  const moves = [...new Map(input.events.map((e) => [e.seq, e])).values()].sort(
    (a, b) => a.seq - b.seq
  );
  const picks = moves.filter((e) => 'ship' in e);
  const signed = moves.map((e) =>
    'ship' in e ? [e.pack, e.ship] : [picks.find((p) => p.id === e.of).pack, -e.undo]
  );
  const names = [...new Set(picks.map((p) => p.pack))];
  const options = new Map(
    names.map((name) => [
      name,
      name === 'EA'
        ? [1]
        : Object.hasOwn(readings, name)
          ? [readings[name]]
          : distinct(input.packs[name]),
    ])
  );
  const unknown = names.filter((name) => options.get(name).length === 2);
  const totalFor = (factor) => signed.reduce((sum, [name, n]) => sum + n * factor(name), 0);
  const histories = [];
  for (let index = 0; index < 2 ** unknown.length; index++) {
    const labels = Object.fromEntries(names.map((name) => [name, options.get(name)[0]]));
    unknown.forEach((name, i) => {
      const bit = (index >> (unknown.length - i - 1)) & 1;
      labels[name] = options.get(name)[bit];
    });
    const total = totalFor((name) => labels[name]);
    const delta = input.ordered - total;
    const status = delta > 0 ? 'OPEN' : delta < 0 ? 'OVER' : 'FILLED';
    histories.push({ index, labels, total, status });
  }
  assert.ok(result && typeof result === 'object');
  assert.equal(result.line, input.line);
  assert.equal(result.retries, input.events.length - moves.length);
  const coefficients = Object.fromEntries(
    names.map((name) => [name, totalFor((k) => Number(k === name))])
  );
  assert.deepEqual(result.coefficients, coefficients);
  assert.equal(
    result.repriced,
    totalFor((name) => (name === 'EA' ? 1 : input.current))
  );
  assert.deepEqual(result.histories, histories);
  assert.equal(result.worlds, histories.length);
  assert.deepEqual(result.delivered, distinct(histories.map((h) => h.total)));
  assert.deepEqual(result.remaining, distinct(histories.map((h) => input.ordered - h.total)));
  const first = histories[0],
    other = histories.find((h) => h.status !== first.status);
  const verdict = other ? 'HOLD' : first.status;
  assert.equal(result.verdict, verdict);
  assert.equal(result.closedAtRisk, input.erp === 'CLOSED' && verdict !== 'FILLED');
  assert.deepEqual(result.witness, other ? [first, other] : []);
  const bound = bounds(unknown, histories);
  assert.equal(result.next, bound.label ?? null);
  checkPlan(result.plan, bound, options);
  return true;
}
