import { plan } from '../../manifest';
import type { Manifest } from '../../manifest';
import type { AddDecision } from './types';

/** The manifest with one binding for the decision; `directory` is the project relative to the configuration. */
export function manifestOf(name: string, directory: string, decision: AddDecision): Manifest {
  const { start, port } = decision;
  if (start === undefined) throw new Error('Nothing was chosen to declare');
  if (decision.chosen === 'container')
    return plan().container(name, {
      build: {
        context: directory,
        ...(start.file === 'Dockerfile' ? {} : { dockerfile: start.file }),
      },
      ...(port.kind === 'container'
        ? {
            endpoints: { address: { protocol: 'tcp', port: port.port } },
            ready: { type: 'tcp' },
          }
        : {}),
    });
  return plan().service(name, {
    ...(directory === '.' ? {} : { cwd: directory }),
    command: start.via.split(' '),
    ...(port.kind === 'env' ? { listen: { env: port.name } } : {}),
    ready: port.kind === 'env' ? { type: 'tcp' } : { type: 'started' },
  });
}
