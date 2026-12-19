import type { SessionOutputs } from '../../environment/types';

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

/** What `tinfra test --runner=<process runner>` hands to each test process, as JSON in `TINFRA_OUTPUTS`. */
export function readOutputs(): SessionOutputs | undefined {
  const raw = process.env['TINFRA_OUTPUTS'];
  if (raw === undefined) return undefined;
  const parsed: unknown = JSON.parse(raw);
  if (!isOutputs(parsed)) throw new Error('TINFRA_OUTPUTS is not the outputs of a tinfra project');
  return parsed;
}
