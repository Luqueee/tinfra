import type { SessionOutputs } from '../types';

function isRecord(value: unknown): value is object {
  return typeof value === 'object' && value !== null;
}

function isOutputs(value: unknown): value is SessionOutputs {
  if (!isRecord(value)) return false;
  const groups: unknown[] = Object.values(value);
  return groups.every((group) => {
    if (!isRecord(group)) return false;
    const outputs: unknown[] = Object.values(group);
    return outputs.every((output) => typeof output === 'string');
  });
}

/**
 * The outputs `tinfra test` hands to a test process that is not in-process with it (`node:test`, Bun),
 * as JSON in `TINFRA_OUTPUTS`; `undefined` outside `tinfra test`.
 */
export function outputsFromEnvironment(): SessionOutputs | undefined {
  const raw = process.env['TINFRA_OUTPUTS'];
  if (raw === undefined) return undefined;
  const parsed: unknown = JSON.parse(raw);
  if (!isOutputs(parsed)) throw new Error('TINFRA_OUTPUTS is not the outputs of a tinfra project');
  return parsed;
}
