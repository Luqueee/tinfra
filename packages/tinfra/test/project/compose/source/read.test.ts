import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readTopology } from '../../../../src/sources/compose/source';
import { ComposeError } from '../../../../src/sources/compose/topology';

describe('readTopology', () => {
  it('merges files, handles tags, and uses only the explicit and project environment', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'tinfra-compose-test-'));
    try {
      writeFileSync(join(cwd, '.env'), 'IMAGE=redis:7\nPROJECT=from-file\n');
      writeFileSync(
        join(cwd, 'base.yaml'),
        'services:\n  db:\n    image: ${IMAGE}\n    ports: ["5432:5432"]\n    environment:\n      FIRST: ${PROJECT}\n      LITERAL: "$$HOME"\n',
      );
      writeFileSync(
        join(cwd, 'over.yaml'),
        'services:\n  db:\n    ports: !override ["6379"]\n    environment:\n      FIRST: !reset null\n      SECOND: ${MISSING:-default}\n',
      );
      const topology = readTopology(['base.yaml', 'over.yaml'], {
        cwd,
        env: { PROJECT: 'explicit' },
      });
      expect(topology.services.db).toMatchObject({
        image: 'redis:7',
        ports: [6379],
        environment: { LITERAL: '$HOME', SECOND: 'default' },
      });
      expect(topology.services.db?.environment.FIRST).toBeUndefined();
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  it('collects interpolation and validation failures', () => {
    try {
      readTopology(
        [{ services: { bad: { image: '${MISSING}', build: '.', profiles: ['dev'] } } }],
        { env: {} },
      );
      throw new Error('expected failure');
    } catch (error) {
      expect(error).toBeInstanceOf(ComposeError);
      if (!(error instanceof ComposeError)) throw error;
      expect(error.issues.map(({ path }) => path?.at(-1))).toEqual(
        expect.arrayContaining(['inline-1.yaml', 'image', 'build', 'profiles']),
      );
    }
  });

  it('appends sequences and recursively merges maps', () => {
    const topology = readTopology([
      { services: { db: { image: 'redis', ports: ['1234'], environment: { A: 'one' } } } },
      { services: { db: { ports: ['5678'], environment: { B: 'two' } } } },
    ]);
    expect(topology.services.db).toMatchObject({
      ports: [1234, 5678],
      environment: { A: 'one', B: 'two' },
    });
  });
});
