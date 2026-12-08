import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import './generate.js';

const files = fs
  .readdirSync('plugins/arabic')
  .filter(file => file.endsWith('.ts') && !file.endsWith('.broken.ts'))
  .sort();
const knownDown = new Set();
for (const entry of fs.readdirSync('plugins/multisrc', {
  withFileTypes: true,
})) {
  const metadata = path.join('plugins/multisrc', entry.name, 'sources.json');
  if (!entry.isDirectory() || !fs.existsSync(metadata)) continue;
  for (const source of JSON.parse(fs.readFileSync(metadata, 'utf8'))) {
    if (source.options?.lang === 'Arabic' && source.options.down === true) {
      const name = source.sourceName.replace(/[\s-.]+/g, '');
      knownDown.add(`${name}[${entry.name}].ts`);
    }
  }
}
const requested = process.argv.slice(2);
const results = [];
fs.mkdirSync('.arabic-health', { recursive: true });

for (const file of files) {
  if (requested.length && !requested.includes(file)) continue;
  const run = spawnSync(
    process.execPath,
    ['scripts/live-check-plugin.js', path.join('plugins/arabic', file)],
    { encoding: 'utf8', timeout: 150_000, maxBuffer: 2 * 1024 * 1024 },
  );
  const output = (run.stdout || '') + (run.stderr || '');
  const table = output.split(/\r?\n/).filter(line => /^\| `/.test(line));
  const historicallyDown = knownDown.has(file);
  const failedChecks = table.some(line => /\| ❌ FAIL \|/.test(line));
  const status =
    run.error?.code === 'ETIMEDOUT'
      ? 'INCONCLUSIVE'
      : run.error || !table.length
        ? 'FAIL'
        : run.status !== 0
          ? historicallyDown && run.status === 1 && failedChecks
            ? 'KNOWN_DOWN'
            : 'FAIL'
          : output.includes('Result: ⚠️')
            ? 'INCONCLUSIVE'
            : 'PASS';
  results.push({
    file,
    status,
    historicallyDown,
    checks: table,
    error:
      run.error?.message || (!table.length ? output.slice(-2000) : undefined),
  });
  console.log(`${status}: ${file}`);
  fs.writeFileSync(
    '.arabic-health/report.json',
    JSON.stringify({ checkedAt: new Date().toISOString(), results }, null, 2) +
      '\n',
  );
}
if (!results.length) throw new Error('No Arabic plugins selected');
fs.writeFileSync(
  '.arabic-health/report.json',
  JSON.stringify({ checkedAt: new Date().toISOString(), results }, null, 2) +
    '\n',
);
const report = [
  '# Arabic plugin health',
  '',
  'All published sources are probed. KNOWN_DOWN means a source already marked down in source metadata still failed a live check. INCONCLUSIVE means the probe could not establish whether the plugin works. New failures and checker errors fail the workflow.',
  '',
  '| Plugin | Result |',
  '| --- | --- |',
  ...results.map(
    result =>
      `| ${result.file} | ${result.status}${result.historicallyDown ? ' (historically down)' : ''} |`,
  ),
  '',
  ...results.flatMap(result => [
    `## ${result.file}`,
    '',
    '| Check | Result | Details |',
    '| --- | --- | --- |',
    ...result.checks,
    '',
  ]),
].join('\n');
fs.writeFileSync('.arabic-health/report.md', report);
if (process.env.GITHUB_STEP_SUMMARY) {
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, report);
}
if (results.some(result => result.status === 'FAIL')) process.exitCode = 1;
