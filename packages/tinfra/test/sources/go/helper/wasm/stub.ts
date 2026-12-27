import type { Embedded } from '../../../../../src/infrastructure/embedded';

/** Where the "packaged" analyzer is read from; unset, the loader behaves as it does unmocked. */
export const packaged: { directory?: URL } = {};

const handles = new Map<string, Embedded>();

/** Stands in for `embedded`, resolving the default directory from `packaged` when it is used. */
export function redirected(open: (directory?: URL) => Embedded) {
  const current = () => {
    const directory = packaged.directory;
    const key = directory?.href ?? '';
    let handle = handles.get(key);
    if (!handle) handles.set(key, (handle = open(directory)));
    return handle;
  };
  return (directory?: URL): Embedded =>
    directory
      ? open(directory)
      : { file: (id) => current().file(id), wasm: (id) => current().wasm(id) };
}
