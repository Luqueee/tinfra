import { expect, it } from 'bun:test';
import { withVersion } from '../../src/build/release-version';

it('changes only the version of the website release file', () => {
  const text = '{\n  "version": "0.8.1",\n  "license": "MIT",\n  "node": "24"\n}\n';
  expect(withVersion(text, '0.10.0')).toBe(text.replace('0.8.1', '0.10.0'));
});

it('refuses a release file without a version', () => {
  expect(() => withVersion('{}\n', '0.10.0')).toThrow('no version');
});
