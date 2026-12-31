import { postgres, redis } from 'tinfra/resources';
import type { Binding, Manifest } from 'tinfra/project';
import type { ProbeOptions, ProbeProblem } from './model';

interface Run {
  /** What `allow` is matched against: the executable, the image, or `build:<context>`. */
  readonly id: string;
  readonly text: string;
}

const defaults: Readonly<Record<string, string>> = {
  postgres: postgres.spec.defaultImage,
  redis: redis.spec.defaultImage,
};

function databaseRun({ name, engine, container }: Extract<Binding, { kind: 'database' }>): Run {
  const image = container?.image ?? defaults[engine] ?? engine;
  return { id: image, text: `database "${name}": ${engine}, image ${image}` };
}

function runOf(binding: Binding): Run {
  const { name } = binding;
  if (binding.kind === 'service') {
    const where = binding.cwd === undefined ? '' : ` (in ${binding.cwd})`;
    return {
      id: binding.command[0] ?? '',
      text: `service "${name}": ${binding.command.join(' ')}${where}`,
    };
  }
  if (binding.kind === 'database') return databaseRun(binding);
  if (binding.build !== undefined)
    return {
      id: `build:${binding.build.context}`,
      text: `container "${name}": docker build ${binding.build.context}`,
    };
  return { id: binding.image ?? '', text: `container "${name}": image ${binding.image ?? ''}` };
}

/** Every command, image and build the bindings named would run. */
export function runsOf(manifest: Manifest, names: ReadonlySet<string>): Run[] {
  return manifest.bindings.filter((binding) => names.has(binding.name)).map(runOf);
}

/**
 * The refusal to start anything unless the caller confirmed or allowed every command; it lists
 * exactly what would have run, because a repository can steer an assistant into running things.
 */
export function consentProblem(
  runs: readonly Run[],
  options: ProbeOptions,
): ProbeProblem | undefined {
  const allowed = new Set(options.allow ?? []);
  if (options.confirm === true || runs.every((run) => allowed.has(run.id))) return undefined;
  return {
    name: '*',
    code: 'consent-required',
    message: `Nothing was started. It would run:\n${runs.map((run) => `- ${run.text}`).join('\n')}\nServices inherit the environment of this process, credentials included.`,
    hint: 'Read the list; if it is what you expect, call probe again with confirm: true, or allow the executables and images it names',
  };
}
