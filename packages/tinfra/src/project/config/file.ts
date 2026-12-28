import { loadConfigFromFile } from 'vite';

/** The default export of a user's TypeScript or JavaScript file. It runs the file: trusted code. */
export async function loadDefaultExport(file: string, cwd: string): Promise<unknown> {
  const loaded = await loadConfigFromFile({ command: 'serve', mode: 'test' }, file, cwd, 'silent');
  if (!loaded) throw new Error(`Cannot load ${file}`);
  return loaded.config;
}
