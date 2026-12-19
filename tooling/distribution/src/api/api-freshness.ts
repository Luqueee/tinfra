import { exec } from '../process';
import { apiReports } from './api-report';
import type { ApiReport } from './api-report';

export async function freshApiReports(
  root: string,
  build: () => void | Promise<void> = () => {
    exec('bun', ['tooling/distribution/src/build/build.ts'], {
      cwd: root,
      stdio: 'inherit',
    });
  },
): Promise<ApiReport[]> {
  await build();
  return apiReports(root);
}
