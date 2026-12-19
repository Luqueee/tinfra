import { describe, expect, it } from 'bun:test';
import { parseCase } from '../../src/runner';

const valid = {
  repository: 'https://github.com/example/project.git',
  commit: 'a'.repeat(40),
  mode: 'generate' as const,
};

describe('external cases', () => {
  it('accepts a pinned public source without provisioning', () => {
    expect(parseCase(valid)).toEqual({ ...valid, prepare: [] });
  });
  it('accepts pinned public Go cases and rejects unsafe module paths', () => {
    const go = { ...valid, toolchain: 'go1.26.0' as const, goModule: 'examples/service' };
    expect(parseCase(go)).toEqual({ ...go, prepare: [] });
    expect(parseCase({ ...go, mode: 'e2e' })).toEqual({ ...go, mode: 'e2e', prepare: [] });
    expect(parseCase({ ...valid, toolchain: 'go1.26.0' })).toEqual({
      ...valid,
      toolchain: 'go1.26.0',
      prepare: [],
    });
    const gin = { ...go, goModule: '.', goPackage: 'basic' };
    expect(parseCase({ ...gin, mode: 'e2e' })).toEqual({ ...gin, mode: 'e2e', prepare: [] });
    for (const invalid of [
      { ...go, toolchain: 'go1.27.0' },
      { ...gin, goPackage: '.' },
      { ...gin, goPackage: '../escape' },
      { ...valid, goPackage: 'basic' },
      { ...valid, goModule: 'examples/service' },
      ...['', '/absolute', '../secret', 'a/../secret', 'a//b', 'a/./b', 'a\\\\b'].map(
        (goModule) => ({ ...go, goModule }),
      ),
    ])
      expect(() => parseCase(invalid)).toThrow();
  });
  it('rejects credentials, non-HTTPS sources and non-full commits', () => {
    for (const repository of [
      'https://token@github.com/example/project.git',
      'https://github.com.evil.test/example/project.git',
      'file:///tmp/project.git',
    ]) {
      expect(() => parseCase({ ...valid, repository })).toThrow();
    }
    expect(() => parseCase({ ...valid, commit: 'abcd' })).toThrow();
  });
  it('rejects executable prepare commands and directory traversal', () => {
    expect(() =>
      parseCase({ ...valid, prepare: [{ cwd: 'repo', command: ['sh', '-c', 'echo bad'] }] }),
    ).toThrow();
    expect(() =>
      parseCase({
        ...valid,
        prepare: [{ cwd: 'repo/../secret', command: ['npm', 'ci', '--ignore-scripts'] }],
      }),
    ).toThrow();
    expect(() =>
      parseCase({
        ...valid,
        prepare: [{ cwd: 'repo', command: ['npm', 'ci', '--ignore-scripts'] }],
      }),
    ).toThrow();
  });
});
