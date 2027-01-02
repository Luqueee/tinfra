import { check } from 'tinfra/checks';
import type {
  CheckEvidence,
  CheckFinding,
  CheckReport,
  Excuse,
  ScenarioResult,
  Step,
  Trace,
} from 'tinfra/checks';

export const swept: Promise<CheckReport> = check.sweep(async (step: Step) => {
  await step('passes', () => {});
});

export const results = (report: CheckEvidence): readonly ScenarioResult[] =>
  report.scenarios.map(({ result }) => result);
export const excuses = (report: CheckEvidence): readonly Excuse[] => report.excused;
export const why = (report: CheckReport): CheckFinding | undefined =>
  report.verdict === 'passed' ? undefined : report;
export const attempted = (traces: readonly Trace[]): number =>
  traces.reduce((count, { attempts }) => count + attempts.length, 0);
