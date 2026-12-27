import { describe, expect, it } from 'vitest';
import { resolveGoAnalyzer } from '../../../../src/sources/go/helper/resolve-analyzer';

describe('Go analyzer resolution', () => {
  it('has no executable to resolve for the packaged analyzer', () => {
    expect(() => resolveGoAnalyzer()).toThrow('omit source.analyzer');
  });

  it('uses an explicit absolute helper without requiring a platform package', () => {
    expect(resolveGoAnalyzer(process.execPath)).toBe(process.execPath);
  });

  it('rejects a relative helper path', () => {
    expect(() => resolveGoAnalyzer('custom-helper')).toThrow('absolute path');
  });

  it('explains a missing explicit helper', () => {
    expect(() => resolveGoAnalyzer(`${process.execPath}/missing-helper`)).toThrow(
      'missing or not executable',
    );
  });
});
