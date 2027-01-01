import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import type { Readable } from 'node:stream';
import { create, fromBinary, toBinary } from '@bufbuild/protobuf';
import {
  CodeGeneratorRequestSchema,
  CodeGeneratorResponseSchema,
  FileDescriptorSetSchema,
} from '@bufbuild/protobuf/wkt';
import type { FileDescriptorProto, FileDescriptorSet } from '@bufbuild/protobuf/wkt';
import { Effect } from 'effect';

function pluginPath(): string {
  return join(
    dirname(createRequire(import.meta.url).resolve('@bufbuild/protoc-gen-es/package.json')),
    'bin/protoc-gen-es',
  );
}

function boundedErrors(stream: Readable): Buffer[] {
  const errors: Buffer[] = [];
  let remaining = 64 * 1024;
  stream.on('data', (chunk: Buffer) => {
    if (remaining > 0) {
      const part = chunk.subarray(0, remaining);
      errors.push(part);
      remaining -= part.length;
    }
  });
  return errors;
}

function pluginFiles(chunks: readonly Buffer[]): Readonly<Record<string, string>> {
  const response = fromBinary(CodeGeneratorResponseSchema, Buffer.concat(chunks));
  if (response.error) throw new Error(response.error);
  const files: Record<string, string> = {};
  for (const file of response.file) {
    if (!file.name || file.insertionPoint || Object.hasOwn(files, file.name))
      throw new Error('Unsupported Protobuf generator output');
    files[file.name] = file.content;
  }
  return files;
}

function dependencyOrder(files: readonly FileDescriptorProto[]): FileDescriptorProto[] {
  type Node = { file: FileDescriptorProto; remaining: number; dependents: Node[] };
  const nodes = new Map<string, Node>();
  for (const file of files) {
    if (nodes.has(file.name)) throw new Error('Duplicate descriptor file');
    nodes.set(file.name, { file, remaining: file.dependency.length, dependents: [] });
  }
  for (const dependent of nodes.values()) {
    for (const dependency of dependent.file.dependency) {
      const node = nodes.get(dependency);
      if (!node) throw new Error(`Missing descriptor dependency: ${dependency}`);
      node.dependents.push(dependent);
    }
  }
  const ordered = [...nodes.values()].filter((node) => node.remaining === 0);
  for (const node of ordered) {
    for (const dependent of node.dependents) {
      if (--dependent.remaining === 0) ordered.push(dependent);
    }
  }
  if (ordered.length !== files.length) throw new Error('Cyclic descriptor dependencies');
  return ordered.map((node) => node.file);
}

export function orderedDescriptorSet(bytes: Uint8Array): FileDescriptorSet {
  const set = fromBinary(FileDescriptorSetSchema, bytes);
  set.file = dependencyOrder(set.file);
  return set;
}

export function generateDescriptors(set: FileDescriptorSet) {
  const request = toBinary(
    CodeGeneratorRequestSchema,
    create(CodeGeneratorRequestSchema, {
      fileToGenerate: set.file.map((file) => file.name),
      protoFile: set.file,
      parameter: 'target=js+dts,import_extension=js',
    }),
  );
  return Effect.tryPromise({
    try: (signal) =>
      new Promise<Readonly<Record<string, string>>>((resolve, reject) => {
        const child = spawn(process.execPath, [pluginPath()], {
          signal,
          stdio: ['pipe', 'pipe', 'pipe'],
        });
        const chunks: Buffer[] = [];
        const errors = boundedErrors(child.stderr);
        let size = 0;
        child.stdout.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > 16 * 1024 * 1024) child.kill();
          else chunks.push(chunk);
        });
        child.on('error', reject);
        child.on('close', (code) => {
          if (code !== 0 || size > 16 * 1024 * 1024) {
            reject(
              new Error(`Protobuf generator failed: ${Buffer.concat(errors).toString('utf8')}`),
            );
            return;
          }
          try {
            resolve(pluginFiles(chunks));
          } catch (error) {
            reject(error);
          }
        });
        child.stdin.on('error', reject);
        child.stdin.end(request);
      }),
    catch: (cause) => new Error('Descriptor generation failed', { cause }),
  });
}
