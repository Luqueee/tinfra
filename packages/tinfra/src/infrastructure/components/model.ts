/** Exact content inside a source; for `localFiles` a relative file path. */
export interface ComponentArtifact {
  readonly name: string;
}

export interface ComponentSourceContext {
  readonly cwd: string;
  readonly signal: AbortSignal;
}

export interface ComponentSource {
  fetch(
    artifact: ComponentArtifact,
    context: ComponentSourceContext,
  ): Promise<ReadableStream<Uint8Array>>;
}

export type ComponentRuntime = 'node' | 'bun';

export interface ComponentFile {
  readonly path: string;
  /** Artifact name in the source; defaults to `path`. */
  readonly from?: string;
}

export interface ComponentPackage {
  readonly name: string;
  readonly version: string;
  readonly license: string;
  /** Logical paths of the bundled third-party notices. */
  readonly notices: readonly string[];
}

export interface ComponentDeclaration {
  readonly version: string;
  readonly license: string;
  readonly notices: readonly string[];
  readonly files: readonly (string | ComponentFile)[];
  /** Logical path of a self-contained ESM module. */
  readonly entry?: string;
  readonly runtimes?: readonly ComponentRuntime[];
  /** Set when the content depends on a platform, such as `linux-x64`. */
  readonly target?: string;
  readonly packages?: readonly ComponentPackage[];
}

export interface Component {
  readonly id: string;
  readonly source: ComponentSource;
  readonly manifest: ComponentDeclaration;
}

export interface ComponentEvent {
  readonly type: 'reading' | 'locked' | 'built' | 'verified' | 'packed';
  readonly id: string;
}

export interface ComponentOptions {
  readonly cwd?: string;
  readonly components: readonly Component[];
  readonly output?: string;
  readonly signal?: AbortSignal;
  readonly onEvent?: (event: ComponentEvent) => void;
}

export interface LockedComponent {
  readonly id: string;
  readonly version: string;
  readonly changed: boolean;
  readonly inputs: number;
  readonly bytes: number;
}

export interface BuiltComponent {
  readonly id: string;
  readonly version: string;
  readonly identity: string;
  readonly directory: string;
  readonly files: number;
  readonly bytes: number;
}

export interface PackedComponent extends BuiltComponent {
  readonly archive: string;
  readonly descriptor: string;
  /** Size of the archive. */
  readonly size: number;
  /** Digest of the archive. */
  readonly sha256: string;
}

export interface ComponentManifestFile {
  readonly path: string;
  readonly size: number;
  readonly sha256: string;
}

/** Generated manifest, version 1. */
export interface ComponentManifest {
  readonly version: 1;
  readonly id: string;
  readonly componentVersion: string;
  readonly identity: string;
  readonly entry?: string;
  readonly runtimes?: readonly ComponentRuntime[];
  readonly target?: string;
  readonly license: string;
  readonly notices: readonly string[];
  readonly packages: readonly ComponentPackage[];
  readonly files: readonly ComponentManifestFile[];
}
