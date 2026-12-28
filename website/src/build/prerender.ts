import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { createServer } from 'vite';
import type * as RenderSite from './render-site';

const isRenderSite = (module: object): module is typeof RenderSite =>
  'renderSite' in module && typeof module.renderSite === 'function';

async function write(file: string, content: string) {
  await mkdir(dirname(`dist/${file}`), { recursive: true });
  await writeFile(`dist/${file}`, content);
}

const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom' });
try {
  // Loaded through Vite so that virtual content modules and `?raw` imports resolve.
  const site: object = await vite.ssrLoadModule('/src/build/render-site.ts');
  if (!isRenderSite(site)) throw new Error('render-site.ts exports no renderSite');
  for (const [file, content] of site.renderSite(await readFile('dist/index.html', 'utf8'))) {
    await write(file, content);
    if (file.endsWith('.html')) console.log(`Prerendered dist/${file}`);
  }
} finally {
  await vite.close();
}
