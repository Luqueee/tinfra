// Where a foreign error happened: a file of the user and numbers, never any of its text.
import { readFileSync, realpathSync } from 'node:fs';
import { isAbsolute, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { framesOf, ofTinfra } from './origin';
import { field } from './read';

// A bundle that the loader wrote and removed: its lines are not lines of any file of the user.
const temporary = /[\\/]node_modules[\\/]\.vite-temp[\\/]|\.timestamp-\d+-[\da-f]+\.mjs$/;
// The module runner of Vite evaluates rewritten code under the names of the original files.
const rewritten = /[\\/]vite[\\/]dist[\\/]node[\\/]module-runner\.js:/;

const number = (value: unknown) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : undefined;

/** `file` relative to the working directory; only for a file that exists inside it. */
function inside(file: unknown): string | undefined {
  if (typeof file !== 'string') return undefined;
  try {
    const path = file.startsWith('file:') ? fileURLToPath(file) : file;
    const within = relative(realpathSync(process.cwd()), realpathSync(path));
    if (within === '' || isAbsolute(within) || within.split(sep)[0] === '..') return undefined;
    return within.split(sep).join('/');
  } catch {
    return undefined;
  }
}

/**
 * The loader writes its own code in front of the first line of a bundled file, below a `#!` line if
 * there is one: the columns of that line are not the columns of the file.
 */
const shifted = (path: string, line: number) =>
  line === 1 || (line === 2 && readFileSync(path, 'utf8').startsWith('#!'));

function written(file: unknown, line: unknown, column: unknown): string | undefined {
  const path = inside(file);
  const at = number(line);
  if (path === undefined || at === undefined) return path;
  const across = number(column);
  return across === undefined || shifted(path, at) ? `${path}:${at}` : `${path}:${at}:${across}`;
}

function fromStack(error: object): string | undefined {
  const frames = framesOf(error);
  if (frames.some((frame) => rewritten.test(frame))) return undefined;
  for (const frame of frames) {
    const found = /^\s+at (?:async )?(?:.*? \()?(.+?):(\d+):(\d+)\)?$/.exec(frame);
    const [, file = '', line, column] = found ?? [];
    if (temporary.test(file)) return undefined;
    const path = file.startsWith('file:') || isAbsolute(file);
    if (!path || /[\\/]node_modules[\\/]/.test(file) || ofTinfra(frame)) continue;
    return written(file, Number(line), Number(column));
  }
  return undefined;
}

/**
 * `path:line:column` of `error` relative to the working directory: what the loader recorded for an
 * error of the bundler, or else the first frame in the user's code. Nothing when it is not certain.
 */
export function positionOf(error: object): string | undefined {
  const recorded = field(error, Symbol.for('tinfra.position'));
  if (recorded === undefined) return fromStack(error);
  return written(field(recorded, 'file'), field(recorded, 'line'), field(recorded, 'column'));
}

/** The short code that the loader recorded for an error of the bundler. */
export const recordedCode = (error: object): unknown =>
  field(field(error, Symbol.for('tinfra.position')), 'code');
