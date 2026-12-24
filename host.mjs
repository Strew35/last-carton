// Start a local, read-only MCP host for the eight public objects.
// The server writes query receipts in its own temporary directory.
import { createKnoloMcp } from '@knolo/mcp';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { root, read } from './knolo.mjs';

const proof = join(root, 'proof');
const auditDir = mkdtempSync(join(tmpdir(), 'last-carton-audit-'));
process.on('exit', () => rmSync(auditDir, { recursive: true, force: true }));
const { sha256, stateRoot } = read(join(proof, 'pin.json'));
const { server } = await createKnoloMcp({
  agentId: 'reader',
  auditDir,
  mounts: [
    {
      id: 'files',
      path: join(proof, 'image.v5'),
      policyPath: join(proof, 'policy.json'),
      sha256,
      stateRoot,
      agents: ['reader'],
      principal: 'box:reader',
    },
  ],
});
serveStdio(() => server);
