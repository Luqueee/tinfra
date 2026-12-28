export const projects = [
  {
    slug: 'nestlet',
    path: '/projects/nestlet',
    name: 'Nestlet',
    seoTitle: 'Nestlet — Disposable Linux VMs from TypeScript, Python and Go',
    kind: 'Rust · microVMs · Experimental',
    description:
      'Run OCI images in disposable Linux microVMs, from the terminal or from TypeScript, Python and Go.',
    articleDescription:
      'Why I built Nestlet, and how one protobuf contract serves both gRPC and an embedded Rust runtime that TypeScript, Python and Go reach through FFI.',
    website: '/docs/nestlet/',
    websiteLabel: 'Documentation',
    repository: 'https://github.com/Luqueee/nestlet',
  },
] as const;

export type Project = (typeof projects)[number];
export type ProjectSlug = Project['slug'];
