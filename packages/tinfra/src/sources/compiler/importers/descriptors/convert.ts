import { isFieldSet } from '@bufbuild/protobuf';
import {
  DescriptorProtoSchema,
  EnumDescriptorProtoSchema,
  EnumOptionsSchema,
  EnumValueOptionsSchema,
  FileDescriptorProtoSchema,
  FileOptionsSchema,
  MessageOptionsSchema,
  MethodOptionsSchema,
  OneofOptionsSchema,
  ServiceOptionsSchema,
} from '@bufbuild/protobuf/wkt';
import type {
  DescriptorProto,
  EnumDescriptorProto,
  FileDescriptorProto,
  FileDescriptorSet,
  ServiceDescriptorProto,
} from '@bufbuild/protobuf/wkt';
import type {
  PortableRpcContract,
  PortableRpcEnum,
  PortableRpcMessage,
  PortableRpcMethod,
  PortableRpcService,
} from '../../../../protocols/contracts/rpc';
import type { PortableSource } from '../../../../protocols/contracts/portable';
import { validateMethods } from './validate';
import { convertField, reference, validateOptions } from './field';
import { enumReservations, messageReservations } from './reservations';

const qualified = (prefix: string, name: string) => (prefix ? `${prefix}.${name}` : name);

type Syntax = 'proto2' | 'proto3';
interface State {
  messages: PortableRpcMessage[];
  enums: PortableRpcEnum[];
  services: PortableRpcService[];
}
const compareNames = (a: { readonly name: string }, b: { readonly name: string }): number =>
  a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
const fileSyntax = (file: FileDescriptorProto): Syntax =>
  file.syntax === 'proto3' ? 'proto3' : 'proto2';
function validateEnumOptions(item: EnumDescriptorProto, name: string): void {
  validateOptions(item.options, EnumOptionsSchema, ['allowAlias'], name);
  for (const value of item.value) {
    if (value.$unknown?.length)
      throw new Error(`${name}.${value.name}: unsupported enum value feature`);
    validateOptions(value.options, EnumValueOptionsSchema, [], `${name}.${value.name}`);
  }
}
function validFileName(name: string): boolean {
  return (
    Boolean(name) &&
    !name.includes('\\') &&
    !name.includes(':') &&
    !name.includes('\0') &&
    name.split('/').every((part) => part !== '' && part !== '.' && part !== '..')
  );
}

function addEnum(
  state: State,
  item: EnumDescriptorProto,
  prefix: string,
  file: FileDescriptorProto,
): void {
  const name = qualified(prefix, item.name);
  if (!item.name || !item.value.length || item.$unknown?.length)
    throw new Error(`${name}: unsupported or invalid enum`);
  if (isFieldSet(item, EnumDescriptorProtoSchema.field.visibility))
    throw new Error(`${name}: unsupported enum visibility`);
  validateEnumOptions(item, name);
  state.enums.push({
    name,
    file: file.name,
    syntax: fileSyntax(file),
    ...enumReservations(item, name),
    values: item.value.map((value) => ({ name: value.name, number: value.number })),
    ...(item.options && isFieldSet(item.options, EnumOptionsSchema.field.allowAlias)
      ? { allowAlias: item.options.allowAlias }
      : {}),
  });
}
function validateMessage(item: DescriptorProto, name: string): void {
  if (!item.name || item.$unknown?.length || item.extension.length || item.extensionRange.length)
    throw new Error(`${name}: unsupported message feature (extensions or options)`);
  if (isFieldSet(item, DescriptorProtoSchema.field.visibility))
    throw new Error(`${name}: unsupported message visibility`);
  validateOptions(item.options, MessageOptionsSchema, ['mapEntry'], name);
}

function validateOneofs(item: DescriptorProto, name: string): void {
  for (const oneof of item.oneofDecl) {
    if (!oneof.name || oneof.$unknown?.length)
      throw new Error(`${name}: unsupported oneof feature`);
    validateOptions(oneof.options, OneofOptionsSchema, [], `${name}.${oneof.name}`);
  }
}

function addMessage(
  state: State,
  item: DescriptorProto,
  prefix: string,
  file: FileDescriptorProto,
): void {
  const name = qualified(prefix, item.name);
  validateMessage(item, name);
  validateOneofs(item, name);
  const fields = item.field.map((field) => convertField(field, item, fileSyntax(file), name));
  if (
    new Set(fields.map((f) => f.number)).size !== fields.length ||
    new Set(fields.map((f) => f.name)).size !== fields.length
  )
    throw new Error(`${name}: duplicate field name or number`);
  const synthetic = new Set(item.field.filter((f) => f.proto3Optional).map((f) => f.oneofIndex));
  state.messages.push({
    name,
    file: file.name,
    syntax: fileSyntax(file),
    fields: fields.toSorted((a, b) => a.number - b.number),
    ...messageReservations(item, name),
    oneofs: item.oneofDecl.filter((_, i) => !synthetic.has(i)).map((oneof) => oneof.name),
    mapEntry: item.options?.mapEntry ?? false,
  });
  for (const nested of item.nestedType) addMessage(state, nested, name, file);
  for (const nested of item.enumType) addEnum(state, nested, name, file);
}
function addService(
  state: State,
  service: ServiceDescriptorProto,
  file: FileDescriptorProto,
): void {
  const name = qualified(file.package, service.name);
  if (!service.name || service.$unknown?.length)
    throw new Error(`${name}: unsupported service feature`);
  validateOptions(service.options, ServiceOptionsSchema, [], name);
  for (const method of service.method) {
    if (!method.name || method.$unknown?.length)
      throw new Error(`${name}.${method.name}: unsupported method feature`);
    validateOptions(method.options, MethodOptionsSchema, [], `${name}.${method.name}`);
  }
  state.services.push({
    name,
    file: file.name,
    methods: service.method
      .map((method): PortableRpcMethod => ({
        name: method.name,
        fullName: qualified(name, method.name),
        file: file.name,
        input: reference(method.inputType, name),
        output: reference(method.outputType, name),
        kind: method.clientStreaming
          ? method.serverStreaming
            ? 'bidirectional-streaming'
            : 'client-streaming'
          : method.serverStreaming
            ? 'server-streaming'
            : 'unary',
      }))
      .toSorted(compareNames),
  });
}

function validateFile(file: FileDescriptorProto): void {
  if (file.syntax !== '' && file.syntax !== 'proto2' && file.syntax !== 'proto3')
    throw new Error(`${file.name}: unsupported syntax ${file.syntax}`);
  if (
    file.$unknown?.length ||
    file.extension.length ||
    isFieldSet(file, FileDescriptorProtoSchema.field.edition)
  )
    throw new Error(`${file.name}: unsupported file feature`);
  validateOptions(file.options, FileOptionsSchema, ['goPackage'], file.name);
  if (
    [...file.publicDependency, ...file.weakDependency].some(
      (index) => index < 0 || index >= file.dependency.length,
    )
  )
    throw new Error(`${file.name}: invalid dependency index`);
}

function addFile(state: State, file: FileDescriptorProto): void {
  validateFile(file);
  for (const message of file.messageType) addMessage(state, message, file.package, file);
  for (const item of file.enumType) addEnum(state, item, file.package, file);
  for (const service of file.service) addService(state, service, file);
}
function descriptorFiles(set: FileDescriptorSet): Map<string, FileDescriptorProto> {
  if (set.$unknown?.length) throw new Error('Unsupported descriptor set feature');
  const files = new Map<string, FileDescriptorProto>();
  for (const file of set.file) {
    if (!validFileName(file.name) || files.has(file.name))
      throw new Error(`Invalid or duplicate descriptor file name: ${file.name}`);
    files.set(file.name, file);
  }
  if (!files.size) throw new Error('Descriptor set contains no files');
  return files;
}

export function convertDescriptors(
  set: FileDescriptorSet,
  source: PortableSource,
  selected?: readonly string[],
): PortableRpcContract {
  const files = descriptorFiles(set);
  for (const file of files.values())
    for (const dependency of [...file.dependency, ...file.optionDependency])
      if (!files.has(dependency))
        throw new Error(
          `${file.name}: missing dependency ${dependency}; include transitive imports in the descriptor set`,
        );
  const state: State = { messages: [], enums: [], services: [] };
  for (const file of [...files.values()].toSorted(compareNames)) addFile(state, file);
  state.messages.sort(compareNames);
  state.enums.sort(compareNames);
  state.services.sort(compareNames);
  validateMethods(state, selected);
  return {
    version: 1,
    protocol: 'grpc',
    sources: [source],
    files: [...files.values()].toSorted(compareNames).map((file) => ({
      name: file.name,
      package: file.package,
      ...(file.options && isFieldSet(file.options, FileOptionsSchema.field.goPackage)
        ? { goPackage: file.options.goPackage }
        : {}),
      syntax: fileSyntax(file),
      dependencies: [...file.dependency],
      publicDependencies: [...file.publicDependency],
      weakDependencies: [...file.weakDependency],
      optionDependencies: [...file.optionDependency],
    })),
    ...state,
  };
}
