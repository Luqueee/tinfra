import { readFile } from 'node:fs/promises';
import { inferNeeds } from './infer-needs';

export async function readPlan(files: readonly string[]) {
  if (files.length === 0) throw new Error('No test files found for Tinfra dependency inference');
  const needs = new Set<string>();
  const changes = new Map<string, string>();
  for (const file of files) {
    const source = await readFile(file, 'utf8');
    const result = inferNeeds(source, file);
    for (const name of result.needs) needs.add(name);
    if (result.code !== source) changes.set(file, result.code);
  }
  return { needs: [...needs], changes };
}
