import { defineComponent, localFiles } from '../../src';

/** The shape TypeScript gives a JSON import of a packed descriptor. */
declare const imported: {
  version: number;
  manifest: { version: number; id: string; runtimes: string[] };
  archive: { file: string; size: number; sha256: string };
};

defineComponent({ id: 'demo', source: localFiles(), manifest: imported });
