export interface Limits {
  readonly files: number;
  readonly fileBytes: number;
  readonly totalBytes: number;
  readonly archiveBytes: number;
  readonly manifestBytes: number;
}

export const limits: Limits = {
  files: 4096,
  fileBytes: 256 * 1024 * 1024,
  totalBytes: 512 * 1024 * 1024,
  archiveBytes: 512 * 1024 * 1024,
  manifestBytes: 4 * 1024 * 1024,
};

const segmentPattern = /^[A-Za-z0-9._@+-]+$/;
const reserved = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\.|$)/i;

function isSegment(segment: string) {
  return (
    segment.length <= 100 &&
    segmentPattern.test(segment) &&
    !segment.endsWith('.') &&
    !reserved.test(segment)
  );
}

export function isLogicalPath(path: string): boolean {
  return path.length <= 200 && path.split('/').every(isSegment);
}

export function isId(id: string): boolean {
  return /^[a-z0-9]+(-[a-z0-9]+)*$/.test(id) && isSegment(id);
}

/** The first path that is invalid, duplicated ignoring case, or both a file and a directory. */
export function conflictingPath(paths: readonly string[]): string | undefined {
  const files = new Set<string>();
  const directories = new Map<string, string>();
  for (const path of paths) {
    const key = path.toLowerCase();
    if (!isLogicalPath(path) || files.has(key) || directories.has(key)) return path;
    files.add(key);
    const segments = path.split('/');
    for (let depth = 1; depth < segments.length; depth++) {
      const directory = segments.slice(0, depth).join('/');
      const folded = directory.toLowerCase();
      if (files.has(folded) || (directories.get(folded) ?? directory) !== directory) return path;
      directories.set(folded, directory);
    }
  }
  return undefined;
}
