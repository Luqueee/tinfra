import { Image, Machine } from 'nestlet';

const jobs = { alpine: 'alpine:3.22', debian: 'debian:stable-slim', ubuntu: 'ubuntu:24.04' };

async function osName(image: string): Promise<string> {
  await using machine = await Machine.start({ image });
  const result = await machine.exec('. /etc/os-release && echo "$ID"');
  if (result.exitCode !== 0) throw new Error(new TextDecoder().decode(result.stderr));
  return new TextDecoder().decode(result.stdout).trim();
}

// A host pulls 2 images at a time, so fetch them before starting machines in parallel.
for (const image of Object.values(jobs)) await Image.pull(image);

// allSettled waits for every job, so each machine is destroyed even when another job fails.
// An installed host runs 4 machines at once by default; queue the jobs when you have more.
const results = await Promise.allSettled(Object.values(jobs).map(osName));
for (const [index, name] of Object.keys(jobs).entries()) {
  const result = results[index]!;
  console.log(`${name}: ${result.status === 'fulfilled' ? result.value : result.reason}`);
}
if (results.some((result) => result.status === 'rejected')) process.exitCode = 1;
