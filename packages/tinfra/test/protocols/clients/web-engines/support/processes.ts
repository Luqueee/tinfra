import { readdirSync, readFileSync } from 'node:fs';

function processParent(entry: string): number | undefined {
  try {
    const status = readFileSync(`/proc/${entry}/status`, 'utf8');
    const parent = /^PPid:\s+(\d+)/m.exec(status);
    return parent ? Number(parent[1]) : undefined;
  } catch (error) {
    if (
      error &&
      typeof error === 'object' &&
      'code' in error &&
      (error.code === 'ENOENT' || error.code === 'ESRCH')
    )
      return undefined;
    throw error;
  }
}

// Linux CI counts actual descendants rather than driver wrappers; a reparented process is not counted.
export function openProcesses(): number {
  if (process.platform !== 'linux') throw new Error('Process leak checks require Linux /proc');
  const parents = new Map<number, number>();
  for (const entry of readdirSync('/proc')) {
    if (!/^\d+$/.test(entry)) continue;
    const parent = processParent(entry);
    if (parent !== undefined) parents.set(Number(entry), parent);
  }
  const descendants = new Set([process.pid]);
  let added = true;
  while (added) {
    added = false;
    for (const [pid, parent] of parents) {
      if (descendants.has(parent) && !descendants.has(pid)) {
        descendants.add(pid);
        added = true;
      }
    }
  }
  return descendants.size - 1;
}
