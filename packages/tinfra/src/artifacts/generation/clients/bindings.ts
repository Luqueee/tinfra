import { createFileRegistry } from '@bufbuild/protobuf';
import type { FileDescriptorSet } from '@bufbuild/protobuf/wkt';
import type { DescService } from '@bufbuild/protobuf';
import type { PortableRpcContract, PortableRpcService } from '../../../protocols/contracts/rpc';

type Files = Readonly<Record<string, string>>;

/** The generated export of one service: the declarations of its file and its name in them. */
function generatedSymbol(
  set: FileDescriptorSet,
  files: Files,
  service: PortableRpcService,
  name: string,
): { readonly path: string; readonly symbol: string } {
  const file = set.file.find((item) => item.name === service.file);
  const generated = Object.entries(files).find(
    ([path, text]) =>
      path.endsWith('.d.ts') && text.includes(`// @generated from file ${service.file} (`),
  );
  if (!file || !generated) throw new Error(`Missing generated descriptor for ${service.name}`);
  const names = [
    ...generated[1].matchAll(/export declare const ([A-Za-z_$][\w$]*): GenService</g),
  ].map((match) => match[1]);
  const symbol = names[file.service.findIndex((item) => item.name === name)];
  if (!symbol) throw new Error(`Missing generated service for ${service.name}`);
  return { path: `./${generated[0].replace(/\.d\.ts$/, '.js')}`, symbol };
}

/** The value and the type of one service, cut down to the selected methods. */
function entry(service: PortableRpcService, descriptor: DescService, alias: string) {
  const names = service.methods.map((method) => {
    const found = descriptor.methods.find((item) => item.name === method.name);
    if (!found) throw new Error(`Missing descriptor ${method.fullName}`);
    return JSON.stringify(found.localName);
  });
  const key = JSON.stringify(service.name);
  if (names.length === descriptor.methods.length)
    return { value: `${key}: ${alias}`, type: `readonly ${key}: typeof ${alias};` };
  const picked = names.map((name) => `${name}: ${alias}.method[${name}]`).join(', ');
  const list = names.map((name) => `${alias}.method[${name}]`).join(', ');
  return {
    value: `${key}: { ...${alias}, method: { ${picked} }, methods: [${list}] }`,
    type: `readonly ${key}: Omit<typeof ${alias}, 'method'> & { readonly method: Pick<(typeof ${alias})['method'], ${names.join(' | ')}> };`,
  };
}

/**
 * The entry module of the generated descriptors and its declarations: `contract` is the selected
 * services by their full names.
 */
export function bindings(
  contract: PortableRpcContract,
  set: FileDescriptorSet,
  files: Files,
): Files {
  const registry = createFileRegistry(set);
  const imports: string[] = [];
  const types: string[] = [];
  const entries: ReturnType<typeof entry>[] = [];
  for (const service of contract.services) {
    if (!service.methods.length) continue;
    const descriptor = registry.getService(service.name);
    if (!descriptor) throw new Error(`Missing generated descriptor for ${service.name}`);
    const { path, symbol } = generatedSymbol(set, files, service, descriptor.name);
    const alias = `service${entries.length}`;
    const specifier = `{ ${symbol} as ${alias} } from ${JSON.stringify(path)};`;
    imports.push(`import ${specifier}`);
    types.push(`import type ${specifier}`);
    entries.push(entry(service, descriptor, alias));
  }
  if (!entries.length) throw new Error('No selected methods');
  const values = entries.map((item) => item.value).join(', ');
  const shapes = entries.map((item) => `  ${item.type}`).join('\n');
  return {
    'index.js': `${imports.join('\n')}\n\nexport const contract = { ${values} };\n`,
    'index.d.ts': `${types.join('\n')}\n\nexport declare const contract: {\n${shapes}\n};\n`,
  };
}
