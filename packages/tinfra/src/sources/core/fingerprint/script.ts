const escaped = /\\(?:x[0-9a-f]{2}|u[0-9a-f]{4})/i;
/** A path into a directory that the fingerprint leaves out, so what it names is not hashed. */
const unhashed = /(?:^|[/\\])\.(?:tinfra|git)(?:[/\\]|['"])/;
const testFile = /\.(?:test|spec)\.[cm]?[jt]sx?$/;
/** A test file that a service imports would carry its own imports into the service. */
const testImport = /['"]\.{1,2}\/[^'"\n]*\.(?:test|spec)(?:\.[cm]?[jt]sx?)?['"]/;

/**
 * Refuses a source whose dependencies the fingerprint may miss. Tests are not part of the service,
 * and they import the generated project view, so they are free to name it.
 */
export function inspectScriptSource(name: string, text: string): void {
  if (testFile.test(name)) return;
  if (escaped.test(text) || unhashed.test(text) || testImport.test(text))
    throw new Error('Unsupported source input');
}
