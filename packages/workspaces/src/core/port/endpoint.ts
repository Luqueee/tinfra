import type { WorkspaceEndpoint } from './model';

const loopback = ['127.0.0.1', '[::1]'];

/**
 * The origin Tinfra may probe: HTTPS for any host, plain HTTP only for loopback, and nothing that
 * carries a path, query, fragment or credentials. The message omits the URL, which may be secret.
 */
export function endpointOrigin({ url }: WorkspaceEndpoint): string {
  const invalid = new Error('Workspace returned an invalid endpoint');
  if (!URL.canParse(url)) throw invalid;
  const parsed = new URL(url);
  const transport =
    parsed.protocol === 'https:' ||
    (parsed.protocol === 'http:' && loopback.includes(parsed.hostname));
  const bare =
    parsed.pathname === '/' &&
    !parsed.search &&
    !parsed.hash &&
    !parsed.username &&
    !parsed.password;
  if (!transport || !bare) throw invalid;
  return parsed.origin;
}
