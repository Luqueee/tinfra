/** Exact content inside a source; for `localFiles` a relative file path. */
export interface ComponentArtifact {
  readonly name: string;
}

export interface ComponentSourceContext {
  readonly cwd: string;
  readonly signal: AbortSignal;
}

export interface ComponentSource {
  /** Set when the source never uses the network, so it also works offline. */
  readonly local?: boolean;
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
  /** A declaration to lock and build, or the descriptor `components.pack` wrote. */
  readonly manifest: ComponentDeclaration | ComponentDescriptor;
}

export interface ComponentEvent {
  readonly type:
    | 'reading'
    | 'locked'
    | 'built'
    | 'verified'
    | 'packed'
    | 'fetching'
    | 'waiting'
    | 'installed'
    | 'cached';
  readonly id: string;
  /** With `fetching`: the artifact and its expected size. */
  readonly file?: string;
  readonly bytes?: number;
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

/**
 * The `<id>-<version>.json` that `components.pack` writes, trusted and self-contained; validated
 * when used. Typed loosely so that a JSON import of it fits.
 */
export interface ComponentDescriptor {
  readonly version: number;
  readonly manifest: object;
  readonly archive: { readonly file: string; readonly size: number; readonly sha256: string };
}

export interface CachePullOptions {
  readonly cwd?: string;
  readonly components: readonly Component[];
  readonly offline?: boolean;
  readonly signal?: AbortSignal;
  readonly onEvent?: (event: ComponentEvent) => void;
}

export interface CachedComponent {
  readonly id: string;
  readonly version: string;
  readonly identity: string;
  /** Holds the component's files. Read-only for callers. */
  readonly directory: string;
  readonly files: number;
  readonly bytes: number;
  /** False when this call installed it. */
  readonly cached: boolean;
}

export interface CacheOptions {
  readonly signal?: AbortSignal;
}

export interface CacheEntry {
  readonly identity: string;
  readonly id?: string;
  readonly version?: string;
  readonly directory: string;
  readonly files: number;
  readonly bytes: number;
  readonly lastUsed?: Date;
}

export interface CacheCheck extends CacheEntry {
  readonly valid: boolean;
  readonly reason?: string;
}

export interface CacheRemoveOptions extends CacheOptions {
  /** Digest, unique digest prefix of 8+ characters, or `id@version`. */
  readonly component: string;
}

export interface CachePruneOptions extends CacheOptions {
  readonly olderThanDays: number;
}

export interface CacheSkipped {
  readonly identity: string;
  readonly reason: 'in-use' | 'unknown-use';
}

export interface CacheCleanup {
  readonly removed: readonly string[];
  readonly skipped: readonly CacheSkipped[];
}
