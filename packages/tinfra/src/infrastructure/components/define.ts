import { limits } from './format/paths';
import { parseDescriptor, serialize } from './format/schemas';
import type { Component } from './model';

/** Describes a component. Pure: nothing is read, fetched or validated until an operation runs. */
export function defineComponent(component: Component): Component {
  return Object.freeze({ ...component });
}

/** What a component says it holds. */
export interface ComponentOutline {
  readonly entry?: string;
  readonly files: readonly string[];
}

/** The files and entry of a declaration or descriptor, as written; they are checked at acquire. */
export function outline({ manifest }: Component): ComponentOutline {
  const { entry, files } =
    'archive' in manifest ? parseDescriptor(serialize(manifest), limits).manifest : manifest;
  const paths = files.map((file) => (typeof file === 'string' ? file : file.path));
  return { ...(entry === undefined ? {} : { entry }), files: paths };
}
