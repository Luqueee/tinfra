import path from 'node:path';
import type { Plugin } from 'vite';

/** Serves `virtual:<name>` from the files under `content/<name>`, reloading when they change. */
export function virtualContent(
  name: string,
  load: (directory: string) => Promise<string>,
  alsoReads: string[] = [],
): Plugin {
  const virtualModuleId = `virtual:${name}`;
  const resolvedVirtualModuleId = `\0${virtualModuleId}`;
  let contentDirectory = '';
  const watched = () => [
    contentDirectory,
    ...alsoReads.map((other) => path.join(contentDirectory, '..', other)),
  ];

  return {
    name: `tinfra-${name}-content`,
    enforce: 'pre',
    configResolved(config) {
      contentDirectory = path.resolve(config.root, 'content', name);
    },
    resolveId(id) {
      return id === virtualModuleId ? resolvedVirtualModuleId : undefined;
    },
    load(id) {
      return id === resolvedVirtualModuleId ? load(contentDirectory) : undefined;
    },
    buildStart() {
      for (const directory of watched()) this.addWatchFile(directory);
    },
    configureServer(server) {
      server.watcher.add(watched());
      server.watcher.on('all', (event, file) => {
        if (event !== 'add' && event !== 'change' && event !== 'unlink') return;
        if (!watched().some((directory) => file.startsWith(`${directory}${path.sep}`))) return;
        const module = server.moduleGraph.getModuleById(resolvedVirtualModuleId);
        if (module) server.moduleGraph.invalidateModule(module);
        server.ws.send({ type: 'full-reload' });
      });
    },
  };
}
