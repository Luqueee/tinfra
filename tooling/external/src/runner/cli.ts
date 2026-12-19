import { run } from './run';

const input = process.argv.slice(2);
const args = input[0] === '--' ? input.slice(1) : input;
if (args.length !== 1 || !args[0]) {
  console.error('Usage: bun run test:external -- <case-id>');
  process.exitCode = 1;
} else {
  try {
    await run(args[0]);
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'External case failed');
    process.exitCode = 1;
  }
}
