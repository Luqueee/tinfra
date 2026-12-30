import { isFieldSet } from '@bufbuild/protobuf';
import {
  FieldDescriptorProtoSchema,
  FieldDescriptorProto_Label,
  FieldDescriptorProto_Type,
  FieldOptionsSchema,
} from '@bufbuild/protobuf/wkt';
import type { DescMessage, MessageShape } from '@bufbuild/protobuf';
import type { DescriptorProto, FieldDescriptorProto } from '@bufbuild/protobuf/wkt';
import type { PortableRpcField, RpcScalarType } from '../../../../protocols/contracts/rpc';

export function validateOptions<TSchema extends DescMessage>(
  options: MessageShape<TSchema> | undefined,
  schema: TSchema,
  allowed: readonly string[],
  where: string,
): void {
  if (!options) return;
  if (options.$unknown?.length) throw new Error(`${where}: unsupported custom options`);
  for (const field of schema.fields) {
    if (!allowed.includes(field.localName) && isFieldSet(options, field)) {
      throw new Error(`${where}: unsupported option ${field.name}`);
    }
  }
}

type Syntax = 'proto2' | 'proto3';
const scalarTypes: Readonly<Record<number, RpcScalarType>> = {
  1: 'double',
  2: 'float',
  3: 'int64',
  4: 'uint64',
  5: 'int32',
  6: 'fixed64',
  7: 'fixed32',
  8: 'bool',
  9: 'string',
  12: 'bytes',
  13: 'uint32',
  15: 'sfixed32',
  16: 'sfixed64',
  17: 'sint32',
  18: 'sint64',
};
export const reference = (name: string, where: string) => {
  if (!name.startsWith('.') || name.length < 2)
    throw new Error(`${where}: expected a fully qualified type reference, got ${name}`);
  return name.slice(1);
};
function validateFieldIdentity(field: FieldDescriptorProto, where: string): void {
  if (field.$unknown?.length || field.extendee)
    throw new Error(`${where}: unsupported field descriptor feature`);
  if (
    !field.name ||
    field.number < 1 ||
    field.number > 536870911 ||
    (field.number >= 19000 && field.number <= 19999)
  )
    throw new Error(`${where}: invalid field number or name`);
  if (
    ![
      FieldDescriptorProto_Label.OPTIONAL,
      FieldDescriptorProto_Label.REQUIRED,
      FieldDescriptorProto_Label.REPEATED,
    ].includes(field.label)
  )
    throw new Error(`${where}: invalid cardinality`);
}

function validateField(field: FieldDescriptorProto, syntax: Syntax, where: string): void {
  validateFieldIdentity(field, where);
  if (syntax === 'proto3' && field.label === FieldDescriptorProto_Label.REQUIRED)
    throw new Error(`${where}: required proto3 field is unsupported`);
  if (
    field.type !== FieldDescriptorProto_Type.MESSAGE &&
    field.type !== FieldDescriptorProto_Type.ENUM &&
    field.typeName
  )
    throw new Error(`${where}: scalar field has a type reference`);
  if (syntax === 'proto3' && isFieldSet(field, FieldDescriptorProtoSchema.field.defaultValue))
    throw new Error(`${where}: unsupported proto3 default`);
  validateOptions(field.options, FieldOptionsSchema, ['packed'], where);
}

function validateProto3Optional(
  field: FieldDescriptorProto,
  message: DescriptorProto,
  syntax: Syntax,
  where: string,
): void {
  const members = message.field.filter(
    (item) =>
      isFieldSet(item, FieldDescriptorProtoSchema.field.oneofIndex) &&
      item.oneofIndex === field.oneofIndex,
  );
  if (
    syntax !== 'proto3' ||
    !isFieldSet(field, FieldDescriptorProtoSchema.field.oneofIndex) ||
    members.length !== 1
  )
    throw new Error(`${where}: invalid proto3 optional oneof`);
}

function fieldOneof(
  field: FieldDescriptorProto,
  message: DescriptorProto,
  syntax: Syntax,
  where: string,
): string | undefined {
  const hasOneof = isFieldSet(field, FieldDescriptorProtoSchema.field.oneofIndex);
  const oneof = hasOneof ? message.oneofDecl[field.oneofIndex]?.name : undefined;
  if (hasOneof && !oneof) throw new Error(`${where}: invalid oneof index`);
  if (hasOneof && field.label !== FieldDescriptorProto_Label.OPTIONAL)
    throw new Error(`${where}: oneof field must be optional`);
  if (field.proto3Optional) validateProto3Optional(field, message, syntax, where);
  return oneof;
}

function fieldType(field: FieldDescriptorProto, where: string): PortableRpcField['type'] {
  if (
    field.type === FieldDescriptorProto_Type.MESSAGE ||
    field.type === FieldDescriptorProto_Type.ENUM
  )
    return {
      kind: field.type === FieldDescriptorProto_Type.MESSAGE ? 'message' : 'enum',
      name: reference(field.typeName, where),
    };
  const scalar = scalarTypes[field.type];
  if (!scalar) throw new Error(`${where}: unsupported field type ${field.type}`);
  return { kind: 'scalar', scalar };
}
function fieldMetadata(
  field: FieldDescriptorProto,
  oneof: string | undefined,
): Pick<PortableRpcField, 'oneof' | 'packed' | 'defaultValue'> {
  return {
    ...(oneof && !field.proto3Optional ? { oneof } : {}),
    ...(field.options && isFieldSet(field.options, FieldOptionsSchema.field.packed)
      ? { packed: field.options.packed }
      : {}),
    ...(isFieldSet(field, FieldDescriptorProtoSchema.field.defaultValue)
      ? { defaultValue: field.defaultValue }
      : {}),
  };
}

export function convertField(
  field: FieldDescriptorProto,
  message: DescriptorProto,
  syntax: Syntax,
  owner: string,
): PortableRpcField {
  const where = `${owner}.${field.name}`;
  validateField(field, syntax, where);
  const oneof = fieldOneof(field, message, syntax, where);
  const type = fieldType(field, where);
  const cardinality =
    field.label === FieldDescriptorProto_Label.REPEATED
      ? 'repeated'
      : field.label === FieldDescriptorProto_Label.REQUIRED
        ? 'required'
        : 'optional';
  return {
    name: field.name,
    jsonName: isFieldSet(field, FieldDescriptorProtoSchema.field.jsonName)
      ? field.jsonName
      : field.name.replace(/_([a-zA-Z0-9])/g, (_, c: string) => c.toUpperCase()),
    number: field.number,
    type,
    cardinality,
    proto3Optional: field.proto3Optional,
    presence:
      cardinality === 'repeated'
        ? 'implicit'
        : syntax === 'proto2' || oneof || type.kind === 'message'
          ? 'explicit'
          : 'implicit',
    ...fieldMetadata(field, oneof),
  };
}
