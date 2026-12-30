import { $ } from 'bun';
import { resolve } from 'node:path';
import { apiDrift } from './api-report';
import { freshApiReports } from './api-freshness';
import { publicEntries } from './entries';
import { effectLeaks, inventoryErrors, readInventory, readSurfaces } from './gates';

const root = resolve(import.meta.dir, '../../../..');
const [command, destination, ...extra] = process.argv.slice(2);
if (command === 'check' && !destination && extra.length === 0) {
  const reports = await freshApiReports(root);
  const entries = await publicEntries(root);
  const errors = [
    ...(await apiDrift(root, reports)),
    ...inventoryErrors(await readInventory(root), readSurfaces(entries)),
    ...effectLeaks(root, entries),
  ];
  if (errors.length) {
    console.error(errors.join('\n'));
    process.exitCode = 1;
  }
} else if (command === 'propose' && destination && extra.length === 0) {
  const reports = await freshApiReports(root);
  const output = resolve(destination);
  await $`mkdir ${output}`.quiet();
  // The output directory is new and baselines are unique, so nothing is overwritten.
  for (const report of reports) await Bun.write(resolve(output, report.baseline), report.content);
  console.log(`Candidate reports written to ${output}; review before updating baselines.`);
} else {
  throw new Error('Usage: api.ts check | api.ts propose <new-directory>');
}
