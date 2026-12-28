import { describe, expect, it } from 'vitest';
import { buildFailure, imageTag } from '../../../../src/runtime/resources/containers';

describe('imageTag', () => {
  const base = {
    context: '/work/api',
    dockerfile: 'Dockerfile',
    target: 'prod',
    args: { A: '1', B: '2' },
  };

  it('gives the same reference for the same options, whatever the order of the arguments', () => {
    expect(imageTag(base)).toMatch(/^tinfra-build:[0-9a-f]{16}$/);
    expect(imageTag({ ...base, args: { B: '2', A: '1' } })).toBe(imageTag(base));
  });

  it('changes with anything that changes the image', () => {
    const tags = [
      imageTag(base),
      imageTag({ ...base, context: '/work/web' }),
      imageTag({ ...base, dockerfile: 'Dockerfile.dev' }),
      imageTag({ ...base, target: 'dev' }),
      imageTag({ ...base, args: { A: '2', B: '2' } }),
      imageTag({ context: '/work/api' }),
    ];
    expect(new Set(tags).size).toBe(tags.length);
  });
});

describe('buildFailure', () => {
  it('names the reference and keeps only the end of the output, where the failing step is', () => {
    const output = Array.from({ length: 50 }, (_, index) => `step ${index}`).join('\n');
    const { message } = buildFailure('tinfra-build:x', `${output}\n\nRUN exit 1`);
    expect(message).toContain('tinfra-build:x');
    expect(message).toContain('RUN exit 1');
    expect(message).not.toContain('step 0\n');
  });
});
