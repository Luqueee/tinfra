import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  fenceAttribute,
  mapFences,
  printFence,
  tabKind,
  tabKinds,
  withoutAttribute,
  type Fence,
} from '../lib/fences';
import { fail } from './docs-page';

/** Example files carry a `.txt` suffix on disk so no tool treats them as project sources. */
function readExample(file: string, examples: string, source: string) {
  const target = path.resolve(examples, source);
  if (!target.startsWith(examples + path.sep))
    fail(file, `src="${source}" is outside content/examples`);
  try {
    return readFileSync(`${target}.txt`, 'utf8').trimEnd().split('\n');
  } catch {
    return fail(file, `missing example file "${source}"`);
  }
}

function sliceRows(file: string, source: string, rows: string[], range: string | undefined) {
  if (range === undefined) return rows;
  const [from, to = from] = range.split('-').map(Number);
  if (!(from >= 1 && to >= from && to <= rows.length))
    fail(file, `lines="${range}" are outside ${source}`);
  return rows.slice(from - 1, to);
}

/** Fills each `src="..."` fence from `content/examples`, the one source of every example. */
function includeExample(file: string, examples: string, fence: Fence): Fence {
  const source = fenceAttribute(fence.meta, 'src');
  const range = fenceAttribute(fence.meta, 'lines');
  if (source === undefined) {
    if (range !== undefined) fail(file, '"lines" needs "src"');
    return fence;
  }
  if (fence.body.trim()) fail(file, `the fence with src="${source}" must be empty`);
  const rows = sliceRows(file, source, readExample(file, examples, source), range);
  // The marker must be longer than any run of it inside the example.
  const runs = rows.join('\n').match(new RegExp(`${fence.marker[0]}+`, 'g')) ?? [];
  const length = Math.max(fence.marker.length, ...runs.map((run) => run.length + 1));
  return {
    ...fence,
    marker: fence.marker[0].repeat(length),
    meta: withoutAttribute(withoutAttribute(fence.meta, 'src'), 'lines'),
    body: rows.map((row) => row && fence.indent + row).join('\n'),
  };
}

export function expandFences(file: string, markdown: string, examples: string) {
  return mapFences(markdown, (group) => {
    const tabs = group.flatMap((fence) => fenceAttribute(fence.meta, 'tab') ?? []);
    for (const tab of tabs) {
      if (!tabKinds[tabKind(tab)].includes(tab)) fail(file, `unknown tab "${tab}"`);
      if (tabKind(tab) !== tabKind(tabs[0]))
        fail(file, `tab "${tab}" cannot share a group with "${tabs[0]}"`);
    }
    if (new Set(tabs).size !== tabs.length)
      fail(file, `tab group repeats a tab: ${tabs.join(', ')}`);
    return group.map((fence) => printFence(includeExample(file, examples, fence))).join('\n\n');
  });
}
