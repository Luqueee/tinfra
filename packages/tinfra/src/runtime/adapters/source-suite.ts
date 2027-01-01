import assert from 'node:assert/strict';
import { readdir, readFile, readlink } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { generateServiceContract } from '../../artifacts';
import { inTemporaryDirectory } from '../../infrastructure/components';
import { SourceError } from '../../sources/core';
import type { SourceAdapter } from '../../sources/core';

/** Writes what it needs into `cwd`, an empty directory, and returns a configured `source`. */
type SourceFixture = (cwd: string) => Promise<unknown>;

export interface SourceAdapterConformanceOptions {
  /** An adapter of HTTP contracts. */
  readonly adapter: SourceAdapter<Parameters<typeof generateServiceContract>[1]>;
  /** A source the adapter supports. */
  readonly supported: SourceFixture;
  /**
   * Edits, by name, that change the contract of the supported source: each gets the directory
   * `supported` wrote. One that changes the configured `source` returns the new one.
   */
  readonly changes: Readonly<Record<string, (cwd: string) => Promise<unknown>>>;
  /** Sources, by name, that the adapter must refuse with a `SourceError` of its own kind. */
  readonly unsupported: Readonly<Record<string, SourceFixture>>;
}

/** One check of the port; `run` rejects when the adapter breaks it. */
export interface SourceAdapterConformanceCheck {
  readonly name: string;
  readonly run: () => Promise<void>;
}

interface Directory {
  readonly cwd: string;
  readonly signal: AbortSignal;
}

const inDirectory = (
  fixture: SourceFixture,
  use: (source: unknown, context: Directory) => Promise<void>,
) =>
  inTemporaryDirectory(async (cwd) => {
    await use(await fixture(cwd), { cwd, signal: new AbortController().signal });
  });

async function snapshot(cwd: string) {
  const entries = await readdir(cwd, { recursive: true, withFileTypes: true });
  const files = await Promise.all(
    entries.map(async (entry) => {
      const path = join(entry.parentPath, entry.name);
      const content = entry.isSymbolicLink()
        ? await readlink(path)
        : entry.isFile()
          ? await readFile(path, 'base64')
          : null;
      return [relative(cwd, path), content] as const;
    }),
  );
  return files.toSorted(([a], [b]) => a.localeCompare(b));
}

function supportedChecks({ adapter, supported }: SourceAdapterConformanceOptions) {
  const check = (name: string, use: Parameters<typeof inDirectory>[1]) => ({
    name,
    run: () => inDirectory(supported, use),
  });
  return [
    check('discovers a contract that Tinfra can emit', async (source, context) => {
      const { contract } = await adapter.discover(source, context);
      assert.ok(contract.operations.length > 0, 'The contract has no operations');
      await generateServiceContract('conformance', contract);
    }),
    check('discovers the same contract from the same inputs', async (source, context) => {
      const first = await adapter.discover(source, context);
      assert.deepEqual((await adapter.discover(source, context)).contract, first.contract);
    }),
    check('writes nothing in the project', async (source, context) => {
      const before = await snapshot(context.cwd);
      await adapter.fingerprint(source, context);
      await adapter.discover(source, context);
      assert.deepEqual(await snapshot(context.cwd), before, 'Discovery changed the project');
    }),
    check('keeps its fingerprint while nothing changes', async (source, context) => {
      const first = await adapter.fingerprint(source, context);
      assert.equal(await adapter.fingerprint(source, context), first);
    }),
    check('stops when its signal is aborted', async (source, { cwd }) => {
      const signal = AbortSignal.abort();
      await assert.rejects(async () => adapter.discover(source, { cwd, signal }));
    }),
  ];
}

function changeChecks({ adapter, supported, changes }: SourceAdapterConformanceOptions) {
  return Object.entries(changes).map(([name, change]) => ({
    name: `notices ${name}`,
    run: () =>
      inDirectory(supported, async (source, context) => {
        const fingerprint = await adapter.fingerprint(source, context);
        const { contract } = await adapter.discover(source, context);
        const next = (await change(context.cwd)) ?? source;
        const changed = await adapter.discover(next, context);
        assert.notDeepEqual(changed.contract, contract, 'The discovered contract did not change');
        // An adapter without a fingerprint is never cached, so it cannot be stale.
        if (fingerprint !== undefined)
          assert.notEqual(
            await adapter.fingerprint(next, context),
            fingerprint,
            'The fingerprint did not change with the contract',
          );
      }),
  }));
}

function unsupportedChecks({ adapter, unsupported }: SourceAdapterConformanceOptions) {
  return Object.entries(unsupported).map(([name, fixture]) => ({
    name: `refuses ${name}`,
    run: () =>
      inDirectory(fixture, async (source, context) => {
        await assert.rejects(
          async () => adapter.discover(source, context),
          (error) => error instanceof SourceError && error.kind === adapter.kind,
          `Expected a SourceError of kind ${adapter.kind}`,
        );
      }),
  }));
}

/** The checks every source adapter must pass; run each one as a test of your runner. */
export function runSourceAdapterConformance(
  options: SourceAdapterConformanceOptions,
): readonly SourceAdapterConformanceCheck[] {
  return [...supportedChecks(options), ...changeChecks(options), ...unsupportedChecks(options)];
}
