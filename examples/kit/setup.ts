// The script an assistant writes once to set a project up: read the facts, decide, write the
// configuration, check that it starts. Run it with `bun examples/kit/setup.ts <project>`.
import { join, resolve } from 'node:path';
import { inspect, manifest, probe, validate, write } from '@tinfra/kit';

const dir = resolve(process.argv[2] ?? 'examples/kit/sample');

// 1. Facts: what the project looks like. Nothing is chosen here, and no project code runs.
const facts = await inspect(dir);
console.log(`${facts.classification.kind}: ${facts.classification.evidence.join('; ')}`);
console.log('starts:', facts.starts.map((start) => start.via).join(', '));
console.log('required:', facts.requiredEnv.join(', ') || '(none)');

// 2. Judgment, which is the assistant's: `npm start` is the real entry point, `PORT` is the
// server's port, and `GREETING` is plain configuration (a credential would use `manifest.secret(...)`).
const config = manifest.plan().service('greeter', {
  command: ['node', 'server.js'],
  listen: { env: 'PORT' },
  env: { GREETING: 'hello' },
  ready: { type: 'http', path: '/', timeoutMs: 10_000 },
});

// 3. Validate, then write: an existing configuration is extended, never regenerated.
const problems = validate(config);
if (problems.length > 0) {
  for (const problem of problems)
    console.error(`${problem.code}: ${problem.message} (${problem.hint})`);
  process.exit(1);
}
const written = await write(config, join(dir, 'tinfra.config.ts'));
console.log(`${written.status}: ${written.file}`);

// 4. Probe: start it for real. It runs project code, so the commands are allowed by name.
const result = await probe(config, { root: dir, allow: ['node'], deadlineMs: 30_000 });
if (!result.ok) {
  for (const problem of result.problems)
    console.error(
      `${problem.name} ${problem.code}: ${problem.message}\n  ${problem.hint}\n${problem.logTail ?? ''}`,
    );
  process.exit(1);
}
console.log(`ready: ${result.ready.join(', ')}`);
