import { readFileSync } from 'node:fs';
import { analyze } from './line.mjs';
import { check } from './check.mjs';
const fixtures = JSON.parse(
  readFileSync(new URL('./fixtures.json', import.meta.url), 'utf8')
);
try {
  const [name = 'split', ...args] = process.argv.slice(2);
  if (!Object.hasOwn(fixtures, name)) throw new Error('choose split, late or adaptive');
  const readings = Object.create(null);
  for (const arg of args) {
    const match = /^([A-Za-z0-9_-]+)=([1-9][0-9]*)$/.exec(arg);
    if (!match || Object.hasOwn(readings, match[1]))
      throw new Error('use unique LABEL=number pairs');
    readings[match[1]] = Number(match[2]);
  }
  const result = analyze(fixtures[name], readings);
  check(fixtures[name], readings, result);
  console.log(JSON.stringify(result, null, 2));
} catch (error) {
  console.error(JSON.stringify({ verdict: 'REVIEW', reason: error.message }));
  process.exitCode = 2;
}
