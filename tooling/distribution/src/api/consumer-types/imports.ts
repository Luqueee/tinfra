import { join } from 'node:path';
import ts from 'typescript';

/** Our own packages' names, per entry of tinfra, that one of them needs and does not re-export. */
export type Imported = Map<string, Set<string>>;

/**
 * Points `import … from 'tinfra'` inside the installed `directory` of kit or workspaces at the
 * entry that now has each name, one statement per name, and records what has to stay public.
 */
export async function rewriteImports(
  directory: string,
  entryOf: (name: string) => string,
  imported: Imported,
): Promise<void> {
  for (const file of ts.sys.readDirectory(join(directory, 'dist'), ['.d.ts'])) {
    const text = await Bun.file(file).text();
    // What the package's own entry re-exports moves with it, so it may stop being public.
    const reexport = file === join(directory, 'dist/index.d.ts');
    const fromEntries = (keyword: string, list: string): string =>
      list
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean)
        .map((item) => {
          const [name = item] = item.split(' as ');
          const entry = entryOf(name);
          if (!reexport) imported.set(entry, (imported.get(entry) ?? new Set()).add(name));
          return `${keyword} { ${item} } from '${entry}';`;
        })
        .join('\n');
    const next = text.replace(
      /^(import|export)( type)? \{([^}]*)\} from 'tinfra';$/gm,
      (_, keyword: string, type: string | undefined, list: string) =>
        fromEntries(`${keyword}${type ?? ''}`, list),
    );
    if (next !== text) await Bun.write(file, next);
  }
}
