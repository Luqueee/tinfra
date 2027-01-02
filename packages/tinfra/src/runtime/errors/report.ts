import type { CheckFinding } from './diagnostic';
import { field, isOpaque, members } from './read';

const maxText = 200;
const maxViolations = 20;
// The facts that a check states about a violation. Free text of an assertion is never among them.
const facts = [
  'scenario',
  'stage',
  'evidence',
  'operation',
  'answer',
  'outcome',
  'fault',
  'submission',
  'attempt',
];

/** What was known and left out, and whether anything was cut. */
export interface Notes {
  readonly omitted: Set<string>;
  truncated: boolean;
}

/** One line of Tinfra's own report: bounded, without URL credentials and bearer tokens. */
function line(value: string, notes: Notes): string {
  const masked = value
    .replaceAll(/\b([a-z][\w+.-]*:\/\/)[^\s/?#'"]*@/gi, '$1***@')
    .replaceAll(/\bBearer\s+[\w.~+/=-]{8,}/gi, 'Bearer ***');
  if (masked.length <= maxText) return masked;
  notes.truncated = true;
  return masked.slice(0, maxText);
}

function violation(value: unknown, notes: Notes): Record<string, string | number> {
  const found: Record<string, string | number> = {};
  for (const key of facts) {
    const fact = field(value, key);
    if (typeof fact === 'number' && Number.isFinite(fact)) found[key] = fact;
    else if (typeof fact === 'string') found[key] = line(fact, notes);
  }
  if (isOpaque(value) && Object.keys(value).some((key) => !facts.includes(key)))
    notes.omitted.add('report.violations');
  return found;
}

/** The finding of a `CheckError`, without its traces; `undefined` for any other shape. */
export function finding(report: unknown, notes: Notes): CheckFinding | undefined {
  const verdict = field(report, 'verdict');
  if (verdict === 'incomplete') {
    const reason = field(report, 'reason');
    return {
      verdict,
      reason: typeof reason === 'string' ? line(reason, notes) : '',
    };
  }
  if (verdict !== 'failed') return undefined;
  const { items, cut } = members(field(report, 'violations'), maxViolations);
  if (cut) notes.truncated = true;
  return { verdict, violations: items.map((item) => violation(item, notes)) };
}
