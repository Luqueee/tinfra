import { realpath } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { inspect } from '../../inspect';
import { apply } from './apply';
import { choose } from './choose';
import type { AddDecision, AddOptions, AddResult } from './types';

/** The folder name as a binding name: lowercase, hyphens, starting with a letter. */
function nameOf(directory: string): string {
  const base = basename(directory)
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, '-')
    .replaceAll(/^-+|-+$/g, '');
  if (base === '') return 'app';
  return /^[a-z]/.test(base) ? base : `p-${base}`;
}

/** Why nothing is written, or undefined when the decision can be declared. */
function refusal(decision: AddDecision, yes: boolean | undefined): string | undefined {
  if (decision.chosen === 'none') return `${decision.why}; no file changed`;
  if (decision.chosen === 'container' && decision.port.kind === 'none')
    return `${decision.why}: ${decision.port.why}. A container without a port needs an exec readiness check that only you can name; no file changed`;
  if (yes === true && decision.confidence === 'low')
    return 'Low confidence: not written by --yes. Run tinfra add without --yes to decide.';
  return undefined;
}

/**
 * Reads one project, decides how to start it and declares it in `tinfra.config.ts` after the
 * caller approves. It never runs project code. A library, a module or a project it does not
 * recognize changes nothing. An existing configuration is extended with the new binding; a shape
 * that cannot be extended is left alone and the binding to add is returned as `text`.
 *
 * @param options - The project, how to answer questions and how to start it when there is a choice.
 * @returns What was chosen and whether the configuration changed.
 * @throws {ProjectError} `answer_required` if a question or the write approval has nothing to answer
 * it, `answer_invalid` if an answer is not one of the choices.
 */
export async function addProject(options: AddOptions): Promise<AddResult> {
  const { signal, onEvent } = options;
  signal?.throwIfAborted();
  const cwd = await realpath(options.cwd ?? process.cwd());
  const directory = resolve(cwd, options.path);
  const name = nameOf(directory);
  onEvent?.({ type: 'inspecting' });
  const facts = await inspect(directory);
  signal?.throwIfAborted();
  onEvent?.({ type: 'project', name, facts });
  const decision = await choose(facts, options);
  onEvent?.({ type: 'decision', name, facts, decision });
  const found = {
    chosen: decision.chosen,
    alternatives: decision.alternatives.map((start) => start.via),
  };
  const reason = refusal(decision, options.yes);
  if (reason !== undefined) {
    onEvent?.({ type: 'refused', reason });
    return { ...found, name, wrote: false, reason };
  }
  const reviewed = { cwd, directory, name, decision, requiredEnv: facts.requiredEnv };
  return { ...found, ...(await apply(reviewed, options)) };
}
