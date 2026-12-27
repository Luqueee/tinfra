export interface Embedded {
  file(id: string): EmbeddedFile;
  wasm(id: string): EmbeddedWasm;
}

export interface EmbeddedFile {
  bytes(options?: { signal?: AbortSignal }): Promise<Uint8Array>;
  text(options?: { signal?: AbortSignal }): Promise<string>;
  json(options?: { signal?: AbortSignal }): Promise<unknown>;
}

export interface EmbeddedWasm {
  compile(options?: { signal?: AbortSignal }): Promise<WebAssembly.Module>;
  instantiate(options?: {
    imports?: WebAssembly.Imports;
    signal?: AbortSignal;
  }): Promise<WebAssembly.Instance>;
}
