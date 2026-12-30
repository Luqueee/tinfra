import { componentError } from '../errors';
import type { ComponentSource } from '../model';
import { packageArtifact } from './npm';
import { download, under } from './transport';
import type { Timing } from './transport';

/** jsDelivr builds these on request, so their bytes are not the published ones. */
function assertPublished(path: string): void {
  if (path.split('/').some((segment) => segment.startsWith('+')))
    throw componentError('input-failed', 'jsDelivr generates `+` paths such as +esm on request');
  if (/\.min\.(js|css)$/i.test(path))
    throw componentError(
      'input-failed',
      'jsDelivr may minify .min.js and .min.css on request; use componentSources.npm',
    );
}

/** `jsdelivr` against another base, with injectable timeouts. */
export function jsdelivrSource(base: string, timing?: Timing): ComponentSource {
  return {
    fetch: async ({ name }, context) => {
      const { pkg, version, path } = packageArtifact(name);
      assertPublished(path);
      const url = under(base, `${pkg}@${version}/${path}`);
      return download({ url, file: name, context, timing });
    },
  };
}

/** Published npm files from jsDelivr, named `pkg@1.2.3/path` or `@scope/pkg@1.2.3/path`. */
export function jsdelivr(): ComponentSource {
  return jsdelivrSource('https://cdn.jsdelivr.net/npm');
}
