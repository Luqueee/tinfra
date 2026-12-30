/**
 * The phase 1 entries, built from the inventory over the installed declarations of today's
 * packages: the same names behind the same specifiers, with only the types asked for.
 */
import { join, relative } from 'node:path';
import { rm } from 'node:fs/promises';
import type { Inventory } from '../gates';
import type { Compiler } from './compile';
import { Declarations } from './declarations';
import type { Declaration } from './declarations';
import { rewriteImports } from './imports';
import type { Imported } from './imports';
import { readManifest } from './install';

/** Public type names per entry. */
export type ByEntry = ReadonlyMap<string, ReadonlySet<string>>;

const phase = 1;
/** Entries that need an optional peer, so no other entry may load them. */
const runners = new Set(['tinfra/vitest', 'tinfra/node-test', 'tinfra/bun-test']);
const packageOf = (entry: string): string =>
  entry
    .split('/')
    .slice(0, entry.startsWith('@') ? 2 : 1)
    .join('/');
const slug = (entry: string): string => entry.replace(/[@]/g, '').replace(/\//g, '-');

export class Prototype {
  /** Every specifier a consumer can import. */
  readonly specifiers: readonly string[];
  /** Listed names with no built declaration yet: new in this redesign. */
  readonly absent: string[] = [];
  /** What our own packages import from each other, so it cannot stop being public. */
  readonly imported: Imported = new Map();

  private constructor(
    private readonly directory: string,
    private readonly inventory: Inventory,
  ) {
    this.specifiers = Object.keys(inventory.entries).filter((entry) =>
      this.names(entry, new Map()).some(Boolean),
    );
  }

  static async create(
    directory: string,
    inventory: Inventory,
    compiler: Compiler,
  ): Promise<{ prototype: Prototype; declarations: Declarations }> {
    const prototype = new Prototype(directory, inventory);
    const packages = prototype.packageNames();
    const today = (await Promise.all(packages.map((name) => prototype.entryFiles(name)))).flat();
    const declarations = new Declarations(directory, compiler, packages, today);
    for (const [before, after] of Object.entries(inventory.renamed))
      declarations.rename(before, after);
    for (const name of packages.filter((item) => item !== 'tinfra'))
      await rewriteImports(
        prototype.packageDirectory(name),
        (item) => prototype.entryOf('tinfra', item) ?? 'tinfra',
        prototype.imported,
      );
    await Promise.all(packages.map((name) => prototype.rewriteExports(name)));
    await Promise.all(today.map((file) => rm(file)));
    return { prototype, declarations };
  }

  private due(entry: string, name: string): boolean {
    return (this.inventory.phases[`${entry}:${name}`] ?? phase) === phase;
  }

  private groups(entry: string): [string, Record<string, string>][] {
    return Object.entries(this.inventory.entries[entry]?.groups ?? {}).filter(([group]) =>
      this.due(entry, group),
    );
  }

  /** What the barrel of `entry` re-exports: values, pending names and the public types. */
  private names(entry: string, types: ByEntry): string[] {
    const groups = new Set(Object.keys(this.inventory.entries[entry]?.groups ?? {}));
    return [
      ...new Set([
        ...(this.inventory.entries[entry]?.values ?? []).filter((name) => this.due(entry, name)),
        ...Object.keys(this.inventory.pending[entry] ?? {}),
        ...(types.get(entry) ?? []),
        ...(this.imported.get(entry) ?? []),
      ]),
    ]
      .filter((name) => !groups.has(name))
      .toSorted();
  }

  private packageDirectory(name: string): string {
    return join(this.directory, 'node_modules', name);
  }

  packageNames(): string[] {
    return [...new Set(Object.keys(this.inventory.entries).map(packageOf))];
  }

  private async entryFiles(name: string): Promise<string[]> {
    const { exports = {} } = await readManifest(this.packageDirectory(name));
    return Object.values(exports).map((entry) => join(this.packageDirectory(name), entry.types));
  }

  private async rewriteExports(name: string): Promise<void> {
    const directory = this.packageDirectory(name);
    const exports = Object.fromEntries(
      this.specifiers
        .filter((entry) => packageOf(entry) === name)
        .map((entry) => {
          const types = `./dist/entries/${slug(entry)}.d.ts`;
          return [`.${entry.slice(name.length)}`, { types }];
        }),
    );
    const manifest = { ...(await readManifest(directory)), exports };
    await Bun.write(join(directory, 'package.json'), JSON.stringify(manifest, null, 2));
  }

  /** The entry a name is listed under, within one package. */
  private entryOf(packageName: string, name: string): string | undefined {
    const listed = (entry: string): boolean =>
      !!this.inventory.entries[entry]?.types?.includes(name) ||
      !!this.inventory.entries[entry]?.values?.includes(name) ||
      !!this.inventory.hidden[entry]?.includes(name) ||
      name in (this.inventory.pending[entry] ?? {});
    return this.specifiers.find((entry) => packageOf(entry) === packageName && listed(entry));
  }

  /** The entry the inventory lists a name under, or `otherwise` when it lists it nowhere. */
  ownerOf(name: string, otherwise = 'tinfra'): string {
    return (
      this.packageNames()
        .map((item) => this.entryOf(item, name))
        .find(Boolean) ?? otherwise
    );
  }

  /** The specifier `from` uses for a declaration: a relative path inside its package only. */
  private specifier(from: string, name: string, declaration: Declaration): string {
    const own = this.packageDirectory(packageOf(from));
    if (!declaration.file.startsWith(`${own}/`)) {
      const owner = this.packageNames().find((item) =>
        declaration.file.startsWith(`${this.packageDirectory(item)}/`),
      );
      const entry = owner && this.entryOf(owner, name);
      if (!entry) throw new Error(`No entry exports ${name}, which ${from} re-exports`);
      return entry;
    }
    const path = relative(join(own, 'dist/entries'), declaration.file).replace(/\.d\.ts$/, '.js');
    return path.startsWith('.') ? path : `./${path}`;
  }

  /** A group of another package that has all these members, like kit's `manifest`. */
  private sameGroup(entry: string, group: string): string | undefined {
    return this.specifiers.find(
      (owner) =>
        packageOf(owner) === 'tinfra' &&
        packageOf(entry) !== 'tinfra' &&
        this.groups(owner).some(([name]) => name === group),
    );
  }

  /**
   * A group is a module namespace, `export * as`: each member is then writable as
   * `typeof import(…).group.member`, which an object of `typeof` functions is not.
   */
  private groupModule(
    declarations: Declarations,
    entry: string,
    group: string,
    members: Record<string, string>,
  ): string {
    const lines: string[] = [];
    for (const [member, today] of Object.entries(members)) {
      const declaration = declarations.get(today);
      if (!declaration)
        throw new Error(`${entry} has a group member with no declaration: ${today}`);
      const from = this.specifier(entry, today, declaration);
      lines.push(`export { ${declaration.exported} as ${member} } from '${from}';`);
    }
    // A group that is already a value today keeps what it has and gains the members.
    const existing = declarations.get(group);
    if (existing) {
      const from = this.specifier(entry, group, existing);
      lines.push(`import type { ${existing.exported} as base } from '${from}';`);
      for (const member of existing.members)
        lines.push(`export declare const ${member}: typeof base.${member};`);
    }
    return `${lines.join('\n')}\n`;
  }

  /**
   * What the build adds to each entry of tinfra: a reference to every other one but the runners, so
   * TypeScript can write a type a consumer reaches through one entry and another one exports.
   */
  private siblings(entry: string): string[] {
    if (packageOf(entry) !== 'tinfra') return [];
    return this.specifiers
      .filter((other) => other !== entry && packageOf(other) === 'tinfra' && !runners.has(other))
      .map((other) => `/// <reference path="./${slug(other)}.d.ts" />`);
  }

  private barrel(declarations: Declarations, entry: string, types: ByEntry): string {
    const lines = this.siblings(entry);
    for (const name of this.names(entry, types)) {
      const declaration = declarations.get(name);
      if (!declaration) {
        this.absent.push(`${entry}:${name}`);
        continue;
      }
      const { exported } = declaration;
      const local = exported === name ? name : `${exported} as ${name}`;
      const from = this.specifier(entry, name, declaration);
      lines.push(`export { ${local} } from '${from}';`);
    }
    for (const [group] of this.groups(entry)) {
      const owner = this.sameGroup(entry, group);
      lines.push(
        owner
          ? `export { ${group} } from '${owner}';`
          : `export * as ${group} from './${slug(entry)}-${group}.js';`,
      );
    }
    return `${lines.join('\n')}\n`;
  }

  async write(declarations: Declarations, types: ByEntry): Promise<void> {
    this.absent.length = 0;
    for (const entry of this.specifiers) {
      const file = join(
        this.packageDirectory(packageOf(entry)),
        'dist/entries',
        `${slug(entry)}.d.ts`,
      );
      await Bun.write(file, this.barrel(declarations, entry, types), { createPath: true });
      for (const [group, members] of this.groups(entry))
        if (!this.sameGroup(entry, group))
          await Bun.write(
            file.replace(/\.d\.ts$/, `-${group}.d.ts`),
            this.groupModule(declarations, entry, group, members),
          );
    }
  }

  /** Every declaration public, listed or not. */
  async writeAll(declarations: Declarations): Promise<void> {
    const types = new Map<string, Set<string>>();
    for (const [name, { file }] of declarations.entries()) {
      const entry = this.ownerOf(name);
      // Only what the entry's own package declares.
      const own = file.startsWith(`${this.packageDirectory(packageOf(entry))}/dist/`);
      if (own && this.due(entry, name)) types.set(entry, (types.get(entry) ?? new Set()).add(name));
    }
    await this.write(declarations, types);
  }
}
