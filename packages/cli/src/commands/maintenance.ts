import {
  cleanProjects as clean,
  doctorProjects as doctor,
  introspectProject as introspect,
} from 'tinfra/project';
import type { CleanupOptions, DoctorOptions, IntrospectionOptions } from 'tinfra/project';
import { log } from '../report';

export async function introspectProject(options: IntrospectionOptions): Promise<void> {
  const path = await introspect(options);
  log.success(`${options.check ? 'Up to date' : 'Wrote'} ${path}`);
}
export async function cleanProjects(options: CleanupOptions = {}): Promise<readonly string[]> {
  const removed = await clean(options);
  log.success(
    removed.length === 0
      ? 'No leftover containers to remove'
      : `Removed ${removed.length} container(s) left by runs that ended without cleaning up`,
  );
  return removed;
}

/** Prints one line per executable a service needs and cannot find; fails when there is any. */
export async function doctorProjects(options: DoctorOptions = {}): Promise<void> {
  const missing = await doctor(options);
  for (const { binding, bin, hint } of missing)
    process.stderr.write(`✗ ${binding} needs \`${bin}\` in PATH${hint ? ` → ${hint}` : ''}\n`);
  if (missing.length > 0) throw new Error(`${missing.length} required executable(s) not found`);
  log.success('All required executables were found');
}
