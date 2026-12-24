import {
  mkdtempSync,
  mkdirSync,
  copyFileSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { buildBox, exportBox } from '@knolo/box';
import { analyze } from './line.mjs';
import { check } from './check.mjs';
import { root, hash, local, save, read } from './knolo.mjs';

const temp = mkdtempSync(join(tmpdir(), 'last-carton-'));
const { cli, search } = local(temp);
const proof = join(root, 'proof');
const fixtures = read(join(root, 'fixtures.json'));
const cards = [
  ['batch', 'LineFence', 'Check the feed'],
  ['label', 'CartonBasis', 'Bind the historical label'],
  ['undo', 'PickUndo', 'Reverse the original pick'],
  ['close', 'BalanceGate', 'Decide and request a scan'],
  ['decoy', 'ShelfEstimate', 'Planning only'],
].map(([id, query, title]) => ({
  id,
  query,
  title,
  body: readFileSync(join(root, 'rules', id + '.md'), 'utf8').replaceAll('\r\n', '\n'),
}));
for (const [id, query] of Object.entries({
  split: 'SplitManifest',
  late: 'LateManifest',
  adaptive: 'ScanManifest',
})) {
  cards.push({
    id,
    query,
    title: 'Synthetic events / ' + fixtures[id].line,
    body: '# ' + query + ' | Synthetic order log\n\n' + JSON.stringify(fixtures[id]) + '\n',
  });
}
const image = (dir) => join(dir, 'image.v5');
const receipt = (dir, id) => join(dir, id + '.receipt.json');
const mode = process.argv[2];
const scratch = join(temp, 'public');
const config = join(temp, 'receiver.json');
const packPin = join(proof, 'pin.json');

async function build() {
  const output = join(temp, 'publisher'),
    folder = join(temp, 'rules');
  mkdirSync(folder);
  for (const { id, body } of cards) writeFileSync(join(folder, id + '.md'), body);
  const box = {
    output,
    grokHome: temp,
    agents: ['reader'],
    agentId: 'reader',
    autoRebuild: false,
    scopes: {
      files: { roots: [folder] },
      skills: { roots: [] },
      memory: { roots: [] },
      transcripts: { roots: [] },
    },
  };
  const pins = await buildBox(box);
  assert.deepEqual(Object.keys(pins.scopes), ['files']);
  assert.equal(pins.skipped.length, 0);
  await exportBox({ config: box, out: scratch, license: 'Apache-2.0', scopes: ['files'] });
  const { sha256, stateRoot } = pins.scopes.files;
  const pin = { sha256, stateRoot };
  copyFileSync(join(scratch, 'files.v5'), image(scratch));
  assert.equal(hash(image(scratch)), sha256);
  cli('verify', image(scratch));
  save(config, {
    agentId: 'reader',
    auditDir: join(temp, 'audit'),
    mounts: [
      {
        id: 'files',
        path: image(scratch),
        ...pin,
        agents: ['reader'],
        principal: 'box:reader',
        policyPath: join(output, 'policy.json'),
      },
    ],
  });
  const matches = await search(config, cards);
  for (const card of cards) {
    const m = matches[card.id];
    assert.equal(m.stateRoot, stateRoot);
    cli(
      'receipt',
      'export',
      m.receiptId,
      '--config',
      config,
      '--redact',
      '--out',
      receipt(scratch, card.id)
    );
  }
  return { pin, matches };
}

// The generic CLI checks retrieval. The application additionally checks that
// each requested rule and this exact case were among the authorized hits.
function replay(dir, pin) {
  const checked = {};
  for (const { id } of cards) {
    const path = receipt(dir, id);
    const run = (verb) => JSON.parse(cli('receipt', verb, path, '--pack', image(dir)));
    const verify = run('verify'),
      cite = run('cite');
    assert.equal(verify.ok, true);
    assert.equal(verify.integrity, 'record-and-replay');
    assert.equal(verify.decision, 'allow');
    assert.equal(verify.redactedCaller, true);
    assert.equal(verify.byteSha256, pin.sha256);
    assert.equal(verify.stateRoot, pin.stateRoot);
    assert.deepEqual(cite.pack, { byteSha256: pin.sha256, stateRoot: pin.stateRoot });
    assert.equal(cite.bundleSha256, 'sha256-' + hash(path));
    const { receipt: record } = read(path);
    assert.ok(!('caller' in record) && !('recordDigest' in record));
    checked[id] = { verify, cite, record };
  }
  return checked;
}

function coverage(scenario, checked, matches) {
  const ids = ['batch', 'label', 'undo', 'close', scenario];
  return ids.map((id) => {
    const c = cards.find((card) => card.id === id);
    const evidence = checked[id];
    assert.ok(evidence, 'missing evidence ' + id);
    const hits = evidence.record.queryResult.hits;
    assert.equal(hits.length, 1);
    assert.equal(hits[0].objectId, matches[id].objectId, 'wrong evidence ' + id);
    assert.equal(evidence.record.query, c.query);
    return { id, objectId: hits[0].objectId, bundleSha256: evidence.cite.bundleSha256 };
  });
}

function interactive(pin) {
  const states = {};
  for (const a of ['?', 10, 12])
    for (const c of ['?', 10, 12]) {
      const readings = { ...(a === '?' ? {} : { A: a }), ...(c === '?' ? {} : { C: c }) };
      const checked = analyze(fixtures.split, readings);
      check(fixtures.split, readings, checked);
      const { verdict, delivered, remaining, worlds, next } = checked;
      states[a + '-' + c] = { verdict, delivered, remaining, worlds, next };
    }
  const rules = cards
    .filter((c) => ['batch', 'label', 'undo', 'close', 'split'].includes(c.id))
    .map(({ id, title }) => ({ id, title, href: 'proof/' + id + '.receipt.json' }));
  return 'window.demo = ' + JSON.stringify({ states, rules, pin }, null, 2) + ';\n';
}

function checkCoverage(checked, matches) {
  // All substitutions below are independently verified receipts for this image.
  const changed = { ...checked, label: checked.decoy };
  assert.throws(() => coverage('split', changed, matches), /wrong evidence label/);
  assert.throws(
    () => coverage('split', { ...checked, split: checked.late }, matches),
    /wrong evidence split/
  );
  assert.throws(
    () => coverage('split', { ...checked, undo: null }, matches),
    /missing evidence undo/
  );
  for (const name of Object.keys(fixtures)) coverage(name, checked, matches);
}

async function main() {
  assert.ok(mode === undefined || mode === '--write');
  const { pin, matches } = await build();
  const fresh = replay(scratch, pin);
  checkCoverage(fresh, matches);
  if (mode === '--write') {
    mkdirSync(proof, { recursive: true });
    save(packPin, pin);
    copyFileSync(image(scratch), image(proof));
    copyFileSync(join(temp, 'publisher', 'policy.json'), join(proof, 'policy.json'));
    for (const { id } of cards) copyFileSync(receipt(scratch, id), receipt(proof, id));
  }
  assert.deepEqual(read(packPin), pin);
  assert.equal(hash(image(proof)), pin.sha256);
  const host = await search(null, cards);
  for (const { id } of cards) assert.equal(host[id].objectId, matches[id].objectId);
  assert.deepEqual(
    read(join(proof, 'policy.json')),
    read(join(temp, 'publisher', 'policy.json'))
  );
  const checked = mode === '--write' ? fresh : replay(proof, pin);
  checkCoverage(checked, matches);
  const report = Object.fromEntries(
    cards.map(({ id, query }) => {
      const { verify, cite } = checked[id];
      return [id, { query, verify, cite }];
    })
  );
  const decisions = Object.fromEntries(
    Object.keys(fixtures).map((name) => [
      name,
      { evidence: coverage(name, checked, matches), result: analyze(fixtures[name]) },
    ])
  );
  for (const [name, { result }] of Object.entries(decisions))
    check(fixtures[name], {}, result);
  // Keep the evidence intact. What if an agent still asserts four times twelve?
  const asserted = structuredClone(decisions.split.result);
  asserted.verdict = 'FILLED';
  assert.throws(() => check(fixtures.split, {}, asserted), assert.AssertionError);
  for (const [name, obj] of Object.entries({
    'verification.json': report,
    'decisions.json': decisions,
  })) {
    const file = join(proof, name);
    if (mode === '--write') save(file, obj);
    assert.deepEqual(read(file), obj);
  }
  const demo = join(root, 'demo.js');
  if (mode === '--write') writeFileSync(demo, interactive(pin));
  assert.equal(readFileSync(demo, 'utf8').replaceAll('\r\n', '\n'), interactive(pin));
  console.log('Image rebuilt. Eight full objects retrieved and receipts replayed.');
  console.log(
    'Rejected a missing rule, a verified planning card and a different verified line.'
  );
  console.log('The independent checker rejected FILLED despite complete retrieval evidence.');
  console.log(JSON.stringify(report.split, null, 2));
}
try {
  await main();
} finally {
  rmSync(temp, { recursive: true, force: true });
}
