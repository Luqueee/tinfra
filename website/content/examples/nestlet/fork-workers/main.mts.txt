import { Machine } from 'nestlet';

async function sh(machine: Machine, command: string): Promise<string> {
  const result = await machine.exec(command);
  const text = new TextDecoder();
  if (result.exitCode !== 0) throw new Error(`${command}: ${text.decode(result.stderr)}`);
  return text.decode(result.stdout);
}

await using base = await Machine.start({ image: 'alpine' });
await sh(base, 'mkdir /work && echo "prepared once" > /work/base.txt');

// An installed host runs 4 machines at once by default: the base and 3 forks.
const workers: Machine[] = [];
try {
  for (const name of ['worker-1', 'worker-2', 'worker-3']) {
    workers.push(await base.fork({ name }));
  }
  const reports = await Promise.all(
    workers.map(async (worker) => {
      await sh(worker, `echo "written by ${worker.name}" > /work/own.txt`);
      return sh(worker, 'cat /work/base.txt /work/own.txt');
    }),
  );
  console.log(reports.join(''));
  console.log('base:', await sh(base, 'ls /work'));
} finally {
  await Promise.all(workers.map((worker) => worker.destroy()));
}
