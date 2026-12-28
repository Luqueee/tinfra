import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Machine, Network } from 'nestlet';

const text = new TextDecoder();

async function step(machine: Machine, label: string, command: string): Promise<void> {
  const result = await machine.exec(`cd /work && ${command}`, { timeoutMs: 300_000, maxOutputBytes: 256 * 1024 });
  if (result.exitCode !== 0) {
    throw new Error(`${label} failed with ${result.exitCode}\n${text.decode(result.stdout)}${text.decode(result.stderr)}`);
  }
  console.log(`${label}: ok`);
}

// NAT lets npm download packages. It also lets the guest reach your local network.
await using machine = await Machine.start({ image: 'node:22-alpine' }, { network: Network.nat() });

// Upload the files one by one: a parent directory must exist first.
await machine.exec('mkdir -p /work/src /work/test');
for (const file of ['package.json', 'build.js', 'src/durations.js', 'test/durations.test.js']) {
  await machine.files.upload(fileURLToPath(new URL(`sample/${file}`, import.meta.url)), `/work/${file}`);
}

await step(machine, 'install', 'npm install --no-audit --no-fund');
await step(machine, 'build', 'npm run build');
await step(machine, 'test', 'npm test');

const artifact = await machine.files.read('/work/dist/durations.json');
await writeFile('durations.json', artifact);
process.stdout.write(text.decode(artifact));
