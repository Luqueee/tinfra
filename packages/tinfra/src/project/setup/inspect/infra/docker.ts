import { excerpt } from '../facts';
import type { Detection, Detector, Start, Untrusted } from '../facts';

/** Whether a project file is a Dockerfile, with or without a suffix. */
export const isDockerfile = (path: string): boolean =>
  /(?:^|\/)Dockerfile(?:\.[\w.-]+)?$/.test(path);

function exposed(text: string): number[] {
  const ports = [...text.matchAll(/^\s*EXPOSE\s+(.+)$/gim)].flatMap((line) =>
    [...(line[1] ?? '').matchAll(/(\d{1,5})(?:\/\w+)?/g)].map((port) => Number(port[1])),
  );
  return [...new Set(ports)].toSorted((a, b) => a - b);
}

function parse(file: string, text: string): Detection {
  const command = /^\s*(?:CMD|ENTRYPOINT)\s+(.+)$/im.exec(text)?.[1];
  const outside = /^\s*(?:COPY|ADD)\s+(?:--\S+\s+)*\.\.\//im.test(text);
  const ports = exposed(text);
  const start: Start = { via: 'Dockerfile', file, ...(ports.length ? { exposes: ports } : {}) };
  const untrusted: Untrusted[] = command === undefined ? [] : [{ file, excerpt: excerpt(command) }];
  return {
    found: [file],
    starts: command === undefined ? [] : [start],
    untrusted,
    notes: [
      ...(outside
        ? [`${file}: COPY reaches outside its folder, so the build context is a parent directory`]
        : []),
      ...(command === undefined
        ? [`${file}: no CMD or ENTRYPOINT, so it is a base or build stage`]
        : []),
    ],
    ...(/buildmode=plugin/.test(text)
      ? { hints: [{ kind: 'module' as const, evidence: `${file} builds a plugin` }] }
      : {}),
  };
}

/** Dockerfiles: that they start something, the ports they `EXPOSE` and a context outside the folder. */
export const docker: Detector = async (files) => {
  const found: Detection[] = [];
  for (const file of files.paths.filter(isDockerfile))
    found.push(parse(file, (await files.read(file)) ?? ''));
  return {
    found: found.flatMap((item) => item.found ?? []),
    starts: found.flatMap((item) => item.starts ?? []),
    untrusted: found.flatMap((item) => item.untrusted ?? []),
    notes: found.flatMap((item) => item.notes ?? []),
    hints: found.flatMap((item) => item.hints ?? []),
  };
};
