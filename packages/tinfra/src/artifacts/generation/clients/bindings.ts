import { createFileRegistry } from '@bufbuild/protobuf';
import type { FileDescriptorSet } from '@bufbuild/protobuf/wkt';
import type { DescService } from '@bufbuild/protobuf';
import type { PortableRpcContract, PortableRpcService } from '../../../protocols/contracts/rpc';

function methodBindings(
  service: PortableRpcService,
  descriptor: DescService,
  alias: string,
): string {
  const methods: string[] = [];
  for (const method of service.methods) {
    const found = descriptor.methods.find((item) => item.name === method.name);
    if (!found) throw new Error(`Missing descriptor ${method.fullName}`);
    methods.push(
      `${JSON.stringify(found.localName)}: transport.bind(${alias}.method[${JSON.stringify(found.localName)}])`,
    );
  }
  return methods.join(', ');
}

export function bindings(
  contract: PortableRpcContract,
  set: FileDescriptorSet,
  files: Readonly<Record<string, string>>,
): string {
  const registry = createFileRegistry(set);
  const imports: string[] = [];
  const services: string[] = [];
  let index = 0;
  for (const service of contract.services) {
    if (!service.methods.length) continue;
    const descriptor = registry.getService(service.name);
    const file = set.file.find((item) => item.name === service.file);
    const generated = Object.entries(files).find(([, text]) =>
      text.includes(`// @generated from file ${service.file} (`),
    );
    if (!descriptor || !file || !generated)
      throw new Error(`Missing generated descriptor for ${service.name}`);
    const names = [...generated[1].matchAll(/export const ([A-Za-z_$][\w$]*): GenService</g)].map(
      (match) => match[1],
    );
    const position = file.service.findIndex((item) => item.name === descriptor.name);
    const symbol = names[position];
    if (!symbol) throw new Error(`Missing generated service for ${service.name}`);
    const alias = `service${index++}`;
    const path = `./${generated[0].replace(/\.ts$/, '.js')}`;
    imports.push(`import { ${symbol} as ${alias} } from ${JSON.stringify(path)};`);
    services.push(
      `${JSON.stringify(service.name)}: { ${methodBindings(service, descriptor, alias)} }`,
    );
  }
  if (!services.length) throw new Error('No selected methods');
  return [
    "import { grpc, type GrpcClientOptions } from 'tinfra/protocols';",
    ...imports,
    '',
    "export function createClient(options: Pick<GrpcClientOptions, 'security'>) {",
    '  return async (outputs: Readonly<Record<string, string>>) => {',
    "    if (outputs['url'] === undefined) throw new TypeError('Client resource needs a url');",
    "    const transport = grpc.client({ baseUrl: outputs['url'], security: options.security });",
    `    return { ${services.join(', ')}, [Symbol.asyncDispose]: () => transport[Symbol.asyncDispose]() };`,
    '  };',
    '}',
    '',
  ].join('\n');
}
