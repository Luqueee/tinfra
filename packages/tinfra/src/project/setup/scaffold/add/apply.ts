import { join, relative } from 'node:path';
import { write } from '../../render/write';
import { approve } from './ask';
import { manifestOf } from './binding';
import { hasEnv, planTemplate, writeTemplate } from './env-template';
import type { TemplateChange } from './env-template';
import type { AddDecision, AddOptions, AddResult } from './types';

export interface Reviewed {
  readonly cwd: string;
  readonly directory: string;
  readonly name: string;
  readonly decision: AddDecision;
  readonly requiredEnv: readonly string[];
}

type Done = Pick<AddResult, 'name' | 'wrote' | 'reason' | 'text'>;

/** Writes the binding under a name that is free: a taken name is never replaced, it gets a suffix. */
async function declare(reviewed: Reviewed, file: string, signal: AbortSignal | undefined) {
  const { cwd, name, decision } = reviewed;
  const directory = relative(cwd, reviewed.directory) || '.';
  for (let attempt = 1; attempt < 20; attempt += 1) {
    const candidate = attempt === 1 ? name : `${name}-${attempt}`;
    signal?.throwIfAborted();
    const result = await write(manifestOf(candidate, directory, decision), file);
    if (!result.skipped.includes(candidate)) return { result, name: candidate };
  }
  throw new Error(`Too many bindings named like ${name}`);
}

async function declareAndReport(reviewed: Reviewed, options: AddOptions): Promise<Done> {
  const file = join(reviewed.cwd, 'tinfra.config.ts');
  options.onEvent?.({ type: 'writing' });
  const { result, name } = await declare(reviewed, file, options.signal);
  if (name !== reviewed.name)
    options.onEvent?.({ type: 'renamed', requested: reviewed.name, name });
  if (result.status !== 'printed') {
    options.onEvent?.({ type: 'declared', name, file });
    return { name, wrote: true };
  }
  const text = result.text ?? '';
  options.onEvent?.({ type: 'manual', file, text });
  return { name, wrote: false, reason: `${file} is not a shape that can be extended`, text };
}

async function acceptTemplate(
  template: TemplateChange | undefined,
  options: AddOptions,
): Promise<TemplateChange | undefined> {
  if (template?.before === undefined) return template;
  const { names } = template;
  if (options.yes === true) {
    options.onEvent?.({ type: 'template-skipped', names });
    return undefined;
  }
  const message = `Add ${names.join(', ')} to the existing .env.example?`;
  return (await approve(options, { kind: 'env-template', message }, false)) ? template : undefined;
}

/** The required names Tinfra does not set itself. */
function unsetNames({ decision, requiredEnv }: Reviewed): readonly string[] {
  const managed = decision.port.kind === 'env' ? decision.port.name : undefined;
  return requiredEnv.filter((name) => name !== managed);
}

async function approveWrite(options: AddOptions): Promise<boolean> {
  if (options.yes === true) return true;
  const labels = ['Write files', 'Cancel'] as const;
  return approve(options, { kind: 'write', message: 'Write these files?' }, true, labels);
}

/** Plans `.env.example`, gets the approval and writes the binding, then the template. */
export async function apply(reviewed: Reviewed, options: AddOptions): Promise<Done> {
  const { cwd } = reviewed;
  const missing = unsetNames(reviewed);
  const envPresent = missing.length > 0 && (await hasEnv(cwd));
  const template = await acceptTemplate(await planTemplate(cwd, missing, envPresent), options);
  options.onEvent?.({
    type: 'files',
    ...(template === undefined ? {} : { template: template.names }),
    withoutEnv: envPresent ? [] : missing,
  });
  if (!(await approveWrite(options)))
    return { name: reviewed.name, wrote: false, reason: 'The write was not approved' };
  const done = await declareAndReport(reviewed, options);
  if (done.wrote && template) {
    options.signal?.throwIfAborted();
    await writeTemplate(template);
    options.onEvent?.({ type: 'template-written', created: template.before === undefined });
  }
  return done;
}
