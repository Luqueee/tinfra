import { describe, expect, it } from 'vitest';
import { ComposeError, validateTopology } from '../../../../src/sources/compose/topology';

describe('validateTopology', () => {
  it('reports all unsupported service and top-level keys', () => {
    try {
      validateTopology(
        [],
        {
          secrets: {},
          services: {
            api: { build: '.', privileged: true },
            db: { image: 'db', volumes: ['./data:/data'] },
          },
        },
        {},
      );
      throw new Error('expected failure');
    } catch (error) {
      expect(error).toBeInstanceOf(ComposeError);
      if (!(error instanceof ComposeError)) throw error;
      expect(error.code).toBe('invalid_compose');
      expect(error.issues.map(({ path }) => path)).toEqual(
        expect.arrayContaining([
          ['secrets'],
          ['api', 'build'],
          ['api', 'image'],
          ['api', 'privileged'],
          ['db', 'volumes'],
        ]),
      );
      expect(error.message).toContain('service "api": privileged: unsupported service key');
      expect(error.message).toContain('secrets: unsupported top-level key');
    }
  });

  it('reports a bad port by its position, without quoting it', () => {
    const document = { services: { db: { image: 'db', ports: ['hunter2'] } } };
    expect(() => validateTopology([], document, {})).toThrow(
      expect.objectContaining({
        issues: [{ path: ['db', 'ports'], message: 'entry 1 is not a TCP container port' }],
      }),
    );
  });

  it('normalizes container ports, dependencies, environment and hints', () => {
    const result = validateTopology(
      [],
      {
        services: {
          db: {
            image: 'db',
            ports: ['127.0.0.1:9000:5432', { target: 5433 }],
            environment: ['KEY', 'X=value'],
            depends_on: { cache: { condition: 'service_healthy' } },
            'x-tinfra': { schema: './schema.sql' },
          },
        },
      },
      { KEY: 'value' },
    );
    expect(result.services.db).toMatchObject({
      ports: [5432, 5433],
      environment: { KEY: 'value', X: 'value' },
      dependsOn: ['cache'],
      hints: { schema: './schema.sql' },
    });
  });
});
