import { spawn, spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

export const root = fileURLToPath(new URL('.', import.meta.url));
export const read = (f) => JSON.parse(readFileSync(f, 'utf8'));
export const save = (f, obj) => writeFileSync(f, JSON.stringify(obj, null, 2) + '\n');
export const hash = (f) => createHash('sha256').update(readFileSync(f)).digest('hex');

export function local(home) {
  // Only the protocol and system basics cross into child processes.
  const env = { HOME: home, USERPROFILE: home, TMP: home, TEMP: home, TMPDIR: home };
  for (const k of ['SystemRoot', 'WINDIR', 'PATH', 'COMSPEC', 'PATHEXT'])
    if (process.env[k]) env[k] = process.env[k];
  const options = { env, cwd: home, windowsHide: true };
  const binary = (pkg, command) =>
    join(root, 'node_modules', '@knolo', pkg, 'bin', command + '.mjs');
  const cli = (...args) => {
    const r = spawnSync(process.execPath, [binary('cli', 'knolo'), ...args], {
      ...options,
      encoding: 'utf8',
      timeout: 20000,
    });
    if (r.error) throw r.error;
    if (r.status !== 0) throw new Error('knolo ' + args[0] + ' failed ' + r.stderr);
    return r.stdout.trim();
  };
  async function search(config, cards) {
    const args = config
      ? [binary('mcp', 'knolo-mcp'), '--config', config]
      : [join(root, 'host.mjs')];
    const child = spawn(process.execPath, args, {
      ...options,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const lines = createInterface({ input: child.stdout, crlfDelay: Infinity })[
      Symbol.asyncIterator
    ]();
    let errorText = '',
      id = 0;
    child.stderr.on('data', (str) => {
      errorText += str;
    });
    const send = (msg) =>
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...msg }) + '\n');
    async function request(method, params) {
      send({ id: ++id, method, params });
      for (;;) {
        const { value, done } = await lines.next();
        if (done) throw new Error('MCP disconnected ' + errorText);
        const msg = JSON.parse(value);
        if (msg.id !== id) continue;
        if (msg.error || msg.result?.isError)
          throw new Error(JSON.stringify(msg.error ?? msg.result.content));
        return msg.result;
      }
    }
    const tool = async (name, args) =>
      (await request('tools/call', { name, arguments: args })).structuredContent;
    const closed = once(child, 'close');
    const timer = setTimeout(() => child.kill(), 30000);
    try {
      const init = await request('initialize', {
        protocolVersion: '2025-11-25',
        capabilities: {},
        clientInfo: { name: 'last-carton', version: '1.0.0' },
      });
      assert.equal(init.serverInfo.name, 'knolo');
      send({ method: 'notifications/initialized' });
      const { results } = await tool('knolo_verify', { imageId: 'files' });
      assert.equal(results[0].valid, true);
      const matches = {};
      for (const { id: key, query, body } of cards) {
        const result = await tool('knolo_search', { query, imageIds: ['files'] });
        const [hit] = result.hits;
        assert.equal(result.hits.length, 1, query);
        assert.equal(hit.imageId, 'files');
        const { objectId, imageId, stateRoot } = hit;
        const loaded = await tool('knolo_get', { objectId, imageId, stateRoot });
        assert.ok(loaded.content.trim().endsWith(body.trim()), query + ' full text');
        const { receiptId } = result.receipts[0];
        assert.match(receiptId, /^qr_[0-9a-f]+$/);
        matches[key] = { receiptId, objectId, stateRoot };
      }
      return matches;
    } finally {
      child.stdin.end();
      const kill = setTimeout(() => child.kill(), 1500);
      kill.unref();
      try {
        await closed;
      } finally {
        clearTimeout(kill);
        clearTimeout(timer);
      }
    }
  }
  return { cli, search };
}
