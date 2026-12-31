---
title: Automate project setup
description: Use @tinfra/kit to inspect a project from a script, write its configuration and check that it starts.
group: Guides
order: 110
---

Use `@tinfra/kit` when a script or a coding assistant has to set up a project and check the result. Kit reads the project, writes the configuration you describe and probes it; choosing how the application starts remains your job. If you are working in a terminal, [`tinfra add`](/reference/cli#add) does the inspect and write steps for you.

## Before you start

You need Node.js 24 and Git. No Docker. In an empty directory, install the two packages and copy the sample script and service from the release tag:

```sh title="Terminal"
npm init -y
npm pkg set type=module
npm install --save-dev tinfra @tinfra/kit
git clone --branch "v$(npm view tinfra version)" --depth 1 https://github.com/tinfra-dev/tinfra.git checkout
cp checkout/examples/kit/setup.ts .
cp -r checkout/examples/kit/sample sample
```

The sample is a greeter that exits if `GREETING` is not set.

## Write the script

`setup.ts` inspects the project, plans a configuration, validates it, writes it and then probes it. The script, not Kit, decides the command and the environment variables.

```ts title="setup.ts"
import { join, resolve } from 'node:path';
import { inspect, manifest, probe, validate, write } from '@tinfra/kit';

const dir = resolve(process.argv[2] ?? 'examples/kit/sample');

// 1. Facts. Nothing is chosen here, and no project code runs.
const facts = await inspect(dir);
console.log(`${facts.classification.kind}: ${facts.classification.evidence.join('; ')}`);
console.log('starts:', facts.starts.map((start) => start.via).join(', '));
console.log('required:', facts.requiredEnv.join(', ') || '(none)');

// 2. Your judgment: the command, the port variable and the plain settings.
const config = manifest.plan().service('greeter', {
  command: ['node', 'server.js'],
  listen: { env: 'PORT' },
  env: { GREETING: 'hello' },
  ready: { type: 'http', path: '/', timeoutMs: 10_000 },
});

// 3. Validate, then write. An existing configuration is extended, never regenerated.
const problems = validate(config);
if (problems.length > 0) {
  for (const problem of problems)
    console.error(`${problem.code}: ${problem.message} (${problem.hint})`);
  process.exit(1);
}
const written = await write(config, join(dir, 'tinfra.config.ts'));
console.log(`${written.status}: ${written.file}`);

// 4. Probe. This runs project code, so you allow commands by name.
const result = await probe(config, { root: dir, allow: ['node'], deadlineMs: 30_000 });
if (!result.ok) {
  for (const problem of result.problems)
    console.error(
      `${problem.name} ${problem.code}: ${problem.message}\n  ${problem.hint}\n${problem.logTail ?? ''}`,
    );
  process.exit(1);
}
console.log(`ready: ${result.ready.join(', ')}`);
```

```sh title="Terminal"
node setup.ts sample
```

```text title="Output"
service: starts via npm run start (package.json)
starts: npm run start
required: GREETING
created: …/sample/tinfra.config.ts
ready: greeter
```

If you run it again, the fourth line says `unchanged` instead of `created`. A validation problem stops the script before anything is written. A failed probe happens after the write, so `tinfra.config.ts` is already on disk; the script prints a hint and, if there is one, the end of the service log. Correct the plan and run the script again.

## Wait for more than one condition

To check both the port and the HTTP response, replace `ready` in the greeter example with:

```ts
ready: {
  all: [
    { type: 'tcp' },
    { type: 'http', path: '/', status: 200 },
  ],
  timeoutMs: 10_000,
},
```

Use `any` if one successful check is enough. Each group needs at least one check. Kit validates every branch before it writes a file or starts a process, even if a different branch could succeed.

A container can use `exec` and `imageHealth`; a service cannot. For a container with several listeners, put `endpoint` on each TCP or HTTP check that needs it. A manifest is JSON, so it can't hold a regular expression for `log` or a function for `probe`. Declare those checks in a [TypeScript project](/reference/container-options/#wait-for-readiness) instead.

## Migrate a saved manifest

`manifest.plan()` creates a version 2 manifest. If you saved a version 1 manifest, `validate`, `write` and `probe` reject it before anything runs. Rebuild it with `manifest.plan()` rather than changing just the version number.

- Move a service's port variable out of `env` and into `listen.env`. Use `listen.port` for a fixed number.
- Give each container listener a name such as `endpoints: { url: { protocol: 'http', port: 8080 } }`. Update `manifest.ref` to use the declared name.
- Move the image of a database into `container`, for example `.database('db', { engine: 'postgres', container: { image: 'postgres:17' } })`.

## Review before you trust it

| Step            | Check                                                                                                                                                                                                                |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `inspect`       | It reads files and runs no project code. Compare the classification, candidate starts, port settings and required variable names with the project's README. A lockfile is not permission to install or run anything. |
| `manifest.plan` | Check the working directory and the port the server actually uses. Choose `listen` or an argument containing `{port}`, not both.                                                                                     |
| `validate`      | Fix every problem before `write`, then read the written file. Keep credentials out of the manifest and the configuration.                                                                                            |
| `probe`         | It runs the allowed commands. Allow only commands you reviewed, set a deadline and use a disposable environment.                                                                                                     |

A successful probe shows that the planned services became ready once with these settings; it does not test what they do. If the probe fails, compare the command, working directory, environment and health path with the application. Read logs locally, since they can contain application data.

## Optional: compare a frontend start plan

For a supported fixed-port plan, `serviceFromStartPlan(start, projectRoot)` builds the service spec, and `compareStartPlan(start, spec, projectRoot)` lists differences and the fields it cannot verify. The comparison does not evaluate existing configuration or prove that the service starts. Before you probe, resolve any package manager conflict, ambiguous port or working directory outside the project yourself.

For signatures, see the [Kit API report](https://github.com/tinfra-dev/tinfra/blob/v{{tinfraVersion}}/packages/kit/etc/index.api.md). For pages in a web application, see [web discovery](/guides/browser#static-routes-and-observed-pages).
