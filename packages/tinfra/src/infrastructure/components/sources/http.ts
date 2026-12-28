import type { ComponentSource } from '../model';
import { download, logicalPath, under } from './transport';
import type { Timing } from './transport';

export interface HttpArtifactsOptions {
  readonly headers?: Readonly<Record<string, string>>;
  /** Other origins a redirect may lead to; they never receive `headers`. */
  readonly redirects?: readonly string[];
}

/** `httpArtifacts` with injectable timeouts. */
export function httpSource(
  base: string | URL,
  options: HttpArtifactsOptions,
  timing?: Timing,
): ComponentSource {
  return {
    fetch: async ({ name }, context) => {
      const url = under(base, logicalPath(name));
      return download({ ...options, url, file: name, context, timing });
    },
  };
}

/** Files below `base`, named by their relative path. */
export function httpArtifacts(
  base: string | URL,
  options: HttpArtifactsOptions = {},
): ComponentSource {
  return httpSource(base, options);
}
