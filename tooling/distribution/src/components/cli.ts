import { githubHost } from './github';
import { publishRelease } from './publish';

const usage = 'Usage: cli.ts build <directory> <out> | publish <out> <source-sha>';

async function build(directory: string, out: string): Promise<void> {
  // Loaded here: publishing runs where nothing is installed, so it must not import `tinfra`.
  const { prepareRelease } = await import('./prepare');
  const controller = new AbortController();
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => controller.abort());
  const packed = await prepareRelease(directory, out, controller.signal);
  console.log(`Prepared ${packed.id}@${packed.version} in ${out}`);
}

async function publish(out: string, sourceSha: string): Promise<void> {
  const repository = Bun.env.GITHUB_REPOSITORY;
  if (!repository) throw new Error('GITHUB_REPOSITORY is not set');
  const { tag, published } = await publishRelease(
    { directory: out, sourceSha },
    githubHost(repository),
  );
  console.log(published ? `Published ${tag}` : `${tag} is already published`);
}

async function main([action, first, second, ...rest]: readonly string[]): Promise<void> {
  const run = action === 'build' ? build : action === 'publish' ? publish : undefined;
  if (!run || first === undefined || second === undefined || rest.length > 0)
    throw new Error(usage);
  await run(first, second);
}

if (import.meta.main) await main(Bun.argv.slice(2));
