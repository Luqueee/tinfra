import { access } from 'node:fs/promises';
import { resolve } from 'node:path';

/** Where the generated contract of a binding is; the runtime knows it when it makes the client. */
export interface GeneratedContext {
  readonly binding: string;
  readonly outputRoot: string;
  readonly outputProject?: string;
}

function contractOf(module: unknown, binding: string): unknown {
  const named =
    typeof module === 'object' &&
    module !== null &&
    'format' in module &&
    module.format === 1 &&
    'binding' in module &&
    module.binding === binding &&
    'contract' in module;
  return named ? module.contract : undefined;
}

/** The `contract` of `contracts/<binding>.mjs`, as `isContract` of its protocol accepts it. */
export async function generatedContract<TContract>(
  context: GeneratedContext,
  isContract: (value: unknown) => value is TContract,
): Promise<TContract> {
  const { binding, outputRoot, outputProject = process.cwd() } = context;
  const file = resolve(outputProject, outputRoot, 'contracts', `${binding}.mjs`);
  const again = `Run tinfra generate ${binding}.`;
  await access(file).catch((cause: unknown) => {
    throw new Error(`Cannot read the generated contract of "${binding}" at ${file}. ${again}`, {
      cause,
    });
  });
  // Vite, not `import()`: the architecture rules refuse computed paths. A regenerated module loads anew.
  const { loadConfigFromFile } = await import('vite');
  const env = { command: 'serve', mode: 'test' } as const;
  const loaded = (await loadConfigFromFile(env, file, outputProject, 'silent'))?.config;
  const contract = contractOf(loaded, binding);
  if (!isContract(contract))
    throw new Error(`${file} is not the generated contract of "${binding}". ${again}`);
  return contract;
}
