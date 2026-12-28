import { Machine } from 'nestlet';

// `await using` destroys the machine when the script ends, also on a thrown error.
await using machine = await Machine.start({ image: 'alpine' });

const result = await machine.exec('echo "hello from $(uname -s) $(uname -m)"', { timeoutMs: 30_000 });
const text = new TextDecoder();
if (result.exitCode !== 0) {
  throw new Error(`command failed with ${result.exitCode}: ${text.decode(result.stderr)}`);
}
process.stdout.write(text.decode(result.stdout));
