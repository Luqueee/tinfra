import type { OpenApiImportOptions } from './openapi';
// Protocol parsers load only when their standalone capability is invoked.
export async function importOpenApi(path: string, options: OpenApiImportOptions) {
  return (await import('./openapi')).importOpenApi(path, options);
}
export async function importCancellableOpenApi(
  path: string,
  options: OpenApiImportOptions,
  signal: AbortSignal,
) {
  return (await import('./openapi')).importCancellableOpenApi(path, options, signal);
}
