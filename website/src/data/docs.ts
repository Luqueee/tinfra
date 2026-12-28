import nestlet from './nestlet-release.json';
import release from './tinfra-release.json';

/** The one identity every page uses for the Tinfra library in structured data. */
export const tinfraSoftware = {
  '@type': 'SoftwareSourceCode',
  '@id': 'https://tinfra.dev/#code',
  name: 'Tinfra',
  description:
    'Open-source TypeScript toolkit for integration tests against real services, isolated databases and containers.',
  url: 'https://tinfra.dev/',
  codeRepository: 'https://github.com/tinfra-dev/tinfra',
  subjectOf: { '@id': 'https://tinfra.dev/#article' },
  keywords: ['Integration testing', 'Database isolation', 'HTTP fault injection'],
  programmingLanguage: 'TypeScript',
  runtimePlatform: `Node.js ${release.node}`,
  version: release.version,
  license: `https://spdx.org/licenses/${release.license}.html`,
  sameAs: ['https://www.npmjs.com/package/tinfra', 'https://github.com/tinfra-dev/tinfra'],
};

/** The same for Nestlet. No license field: the repository has not published one. */
export const nestletSoftware = {
  '@type': 'SoftwareSourceCode',
  '@id': 'https://tinfra.dev/projects/nestlet/#code',
  name: 'Nestlet',
  description:
    'Experimental runtime for disposable Linux microVMs, written in Rust and used from TypeScript, Python, Go and a command-line tool.',
  url: 'https://tinfra.dev/projects/nestlet/',
  codeRepository: 'https://github.com/tinfra-dev/nestlet',
  subjectOf: { '@id': 'https://tinfra.dev/nestlet/#article' },
  keywords: ['Linux microVM', 'Disposable virtual machine', 'KVM', 'OCI images'],
  programmingLanguage: 'Rust',
  runtimePlatform:
    'Linux x86-64 with KVM; macOS on Apple silicon and Windows x86-64 through a separate host',
  version: nestlet.sdk,
  sameAs: [
    'https://www.npmjs.com/package/nestlet',
    'https://pypi.org/project/nestlet/',
    'https://github.com/tinfra-dev/nestlet',
  ],
};

export type DocsLibrary = 'tinfra' | 'nestlet';
export const libraryKeys: readonly DocsLibrary[] = ['tinfra', 'nestlet'];

/** Path of a library's introduction: Tinfra is the site root. */
export const docsRoot = (library: DocsLibrary) => (library === 'tinfra' ? '/' : '/nestlet');

export const docsLibraries: Record<
  DocsLibrary,
  {
    name: string;
    repository: string;
    software: typeof tinfraSoftware | typeof nestletSoftware;
    /** Languages with their own llms.txt and llms-full.txt, keyed as in `languages` frontmatter. */
    languages?: Record<string, string>;
  }
> = {
  tinfra: {
    name: 'Tinfra',
    repository: 'https://github.com/tinfra-dev/tinfra',
    software: tinfraSoftware,
  },
  nestlet: {
    name: 'Nestlet',
    repository: 'https://github.com/tinfra-dev/nestlet',
    software: nestletSoftware,
    languages: { typescript: 'TypeScript', python: 'Python', go: 'Go' },
  },
};
