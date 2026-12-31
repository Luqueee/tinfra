import { container } from '../../../../src/infrastructure';
import type { ContainerOptions } from '../../../../src/infrastructure';
import { expect, it } from 'vitest';
import { compose } from '../../../../src/project/generation/compose-adapter';

interface Plan {
  readonly image: string;
  readonly ports: readonly number[];
  readonly env: Readonly<Record<string, string>>;
}

const fromCode = ({ image = '', endpoints, env }: ContainerOptions): Plan => ({
  image,
  ports: [...new Set(Object.values(endpoints ?? {}).map(({ port }) => port))],
  env: Object.fromEntries(
    Object.entries(env ?? {}).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string',
    ),
  ),
});

it('plans the same services whether they are written in Compose or in code', () => {
  const imported = compose({
    services: {
      db: {
        image: 'postgres:16',
        ports: ['5432:5432'],
        environment: { POSTGRES_PASSWORD: 'secret' },
      },
      worker: { image: 'busybox:1.36' },
    },
  });
  const options = {
    db: {
      image: 'postgres:16',
      endpoints: { url: { protocol: 'postgres', port: 5432 } },
      env: { POSTGRES_PASSWORD: 'secret' },
    },
    worker: { image: 'busybox:1.36', ready: { type: 'exec', command: ['true'] } },
  } as const;
  const code = { db: container(options.db), worker: container(options.worker) };
  const fromCompose = Object.fromEntries(
    Object.entries(imported.topology.services).map(([name, { image, ports, environment }]) => [
      name,
      { image, ports, env: environment },
    ]),
  );
  expect(fromCompose).toEqual({
    db: fromCode(code.db.config),
    worker: fromCode(code.worker.config),
  });
  expect(code.db.provider.outputs).toEqual(['url']);
  expect(code.worker.provider.outputs).toEqual([]);
  for (const name of ['db', 'worker'] as const)
    expect(imported.resources[name]?.provider.ownership).toBe(code[name].provider.ownership);
  expect(imported.resources.db?.provider.outputs).toEqual(expect.arrayContaining(['host', 'port']));
});
