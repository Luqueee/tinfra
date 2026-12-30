import { resolve } from 'node:path';
import { Schema } from 'effect';
import type { Surface } from './surface';

const names = Schema.Array(Schema.String);
const phase = Schema.Number;
const inventorySchema = Schema.Struct({
  finishedPhases: Schema.Array(phase),
  entries: Schema.Record(
    Schema.String,
    Schema.Struct({
      values: Schema.optionalKey(names),
      types: Schema.optionalKey(names),
      groups: Schema.optionalKey(
        Schema.Record(Schema.String, Schema.Record(Schema.String, Schema.String)),
      ),
    }),
  ),
  phases: Schema.Record(Schema.String, phase),
  pending: Schema.Record(Schema.String, Schema.Record(Schema.String, phase)),
  renamed: Schema.Record(Schema.String, Schema.String),
  hidden: Schema.Record(Schema.String, names),
  private: names,
  withdrawn: Schema.Record(Schema.String, Schema.String),
});

export type Inventory = typeof inventorySchema.Type;

export const inventoryFile = 'tooling/policies/public-inventory.json';

export function decodeInventory(value: unknown): Inventory {
  return Schema.decodeUnknownSync(inventorySchema, { onExcessProperty: 'error' })(value);
}

export async function readInventory(root: string): Promise<Inventory> {
  return decodeInventory(await Bun.file(resolve(root, inventoryFile)).json());
}

/** The phase that restructures the entries: until it finishes, names may still be where they were. */
const entryPhase = 1;
/** The entries that already exist under their final specifier, so their names do not move. */
const runners = ['tinfra/vitest', 'tinfra/node-test', 'tinfra/bun-test'];

const packageOf = (entry: string): string =>
  entry
    .split('/')
    .slice(0, entry.startsWith('@') ? 2 : 1)
    .join('/');
/** The entry that exports the names of a target entry before phase 1. */
const todayOf = (entry: string): string => (runners.includes(entry) ? entry : packageOf(entry));

class Gate {
  constructor(private readonly inventory: Inventory) {}

  private done(at: number): boolean {
    return this.inventory.finishedPhases.includes(at);
  }

  private due(entry: string, name: string): boolean {
    return this.done(this.inventory.phases[`${entry}:${name}`] ?? entryPhase);
  }

  private listed(entry: string, name: string): boolean {
    const target = this.inventory.entries[entry];
    return !!target && !!(target.values?.includes(name) || target.types?.includes(name));
  }

  /** `entry:group.member` for every member an entry must end with, new ones included. */
  private members(entry: string): [group: string, member: string, today: string | undefined][] {
    const groups = this.inventory.entries[entry]?.groups ?? {};
    const known = Object.entries(groups).flatMap(([group, members]) =>
      Object.entries(members).map(([member, today]): [string, string, string | undefined] => [
        group,
        member,
        today,
      ]),
    );
    const added = Object.keys(this.inventory.phases).flatMap(
      (key): [string, string, undefined][] => {
        const [owner, name = ''] = key.split(':');
        const [group = '', member] = name.split('.');
        return owner === entry && member && !groups[group]?.[member]
          ? [[group, member, undefined]]
          : [];
      },
    );
    return [...known, ...added];
  }

  private targetsOf(entry: string): string[] {
    return Object.keys(this.inventory.entries).filter(
      (target) => packageOf(target) === packageOf(entry),
    );
  }

  private removal(entry: string, name: string): string | undefined {
    const { inventory } = this;
    const replacement = inventory.withdrawn[`${entry}:${name}`] ?? inventory.withdrawn[name];
    if (inventory.renamed[name]) return `was renamed to \`${inventory.renamed[name]}\``;
    if (replacement) return `is withdrawn; use ${replacement}`;
    if (inventory.private.includes(name)) return 'is private';
    if (this.targetsOf(entry).some((target) => inventory.hidden[target]?.includes(name)))
      return 'only appears in signatures';
    return undefined;
  }

  /** Whether `entry` exported this name before phase 1 moved anything. */
  private exportedToday(entry: string, name: string): boolean {
    if (this.done(entryPhase)) return false;
    const inPackage = todayOf(entry) === entry;
    return (
      (inPackage && this.removal(entry, name) !== undefined) ||
      Object.keys(this.inventory.entries)
        .filter((target) => todayOf(target) === entry)
        .some(
          (target) =>
            this.listed(target, name) ||
            !!this.inventory.hidden[target]?.includes(name) ||
            this.members(target).some(([, , today]) => today === name),
        )
    );
  }

  /** Why `entry` must not export `name`, or nothing when it may. */
  private rejection(entry: string, name: string): string | undefined {
    const pending = this.inventory.pending[entry]?.[name];
    if (pending !== undefined && !this.done(pending)) return undefined;
    if (this.listed(entry, name) || this.exportedToday(entry, name)) return undefined;
    const targets = this.targetsOf(entry);
    const home = targets.find((target) => this.listed(target, name));
    if (home) return `belongs to ${home}: export it there and remove it from here`;
    for (const target of targets) {
      const member = this.members(target).find(([, , today]) => today === name);
      if (member)
        return `is \`${member[0]}.${member[1]}\` of ${target}: move it into the group and remove the export`;
    }
    const removal = this.removal(entry, name);
    return removal
      ? `${removal}: remove the export`
      : `is not in ${inventoryFile}: add it there and to public-inventory.md, or remove the export`;
  }

  private exportErrors(surface: Surface): string[] {
    const entry = surface.name;
    if (!this.inventory.entries[entry])
      return [`${entry}: not an entry of ${inventoryFile}: add it there or remove the export path`];
    const exported = new Set([...surface.esm.keys(), ...surface.values.keys(), ...surface.types]);
    const errors = [...exported].flatMap((name) => {
      const declaredAsValue = surface.values.has(name);
      const mismatch =
        surface.esm.has(name) === declaredAsValue
          ? []
          : [
              `${entry}: \`${name}\` is ${declaredAsValue ? 'declared as a value but missing from ESM' : 'in ESM without a value declaration'}: fix the export`,
            ];
      const why = this.rejection(entry, name);
      return why ? [...mismatch, `${entry}: \`${name}\` ${why}`] : mismatch;
    });
    for (const [name, at] of Object.entries(this.inventory.pending[entry] ?? {}))
      if (!this.done(at) && !exported.has(name))
        errors.push(
          `${entry}: \`${name}\` is pending until phase ${at} but is not exported: restore it, or remove it from \`pending\``,
        );
    return errors;
  }

  private valueError(surface: Surface, name: string): string | undefined {
    return surface.values.has(name) && surface.esm.has(name)
      ? undefined
      : `\`${name}\` must be a value, present in ESM and declarations: export it from here`;
  }

  private typeError(surface: Surface, name: string): string | undefined {
    if (surface.types.has(name)) return undefined;
    return surface.values.has(name)
      ? `\`${name}\` must be a type only, but it is exported as a value`
      : `\`${name}\` must be importable as a type: add \`export type\` here`;
  }

  private missingErrors(entry: string, surface: Surface | undefined): string[] {
    const target = this.inventory.entries[entry];
    const due = (items: readonly string[] | undefined): string[] =>
      (items ?? []).filter((name) => this.due(entry, name));
    const values = due(target?.values);
    const types = due(target?.types);
    const members = this.members(entry).filter(([group, member]) =>
      this.due(entry, `${group}.${member}`),
    );
    if (values.length + types.length + members.length === 0) return [];
    if (!surface)
      return [
        `${entry}: the package has no such entry: add it to \`exports\` with ${[...values, ...types].join(', ')}`,
      ];
    return [
      ...values.map((name) => this.valueError(surface, name)),
      ...types.map((name) => this.typeError(surface, name)),
      ...members.map(([group, member]) =>
        surface.esm.get(group)?.has(member) && surface.values.get(group)?.has(member)
          ? undefined
          : `\`${group}.${member}\` is missing: the group \`${group}\` must have this member in ESM and declarations`,
      ),
    ].flatMap((message) => (message ? [`${entry}: ${message}`] : []));
  }

  errors(surfaces: readonly Surface[]): string[] {
    return [
      ...surfaces.flatMap((surface) => this.exportErrors(surface)),
      ...Object.keys(this.inventory.entries).flatMap((entry) =>
        this.missingErrors(
          entry,
          surfaces.find((surface) => surface.name === entry),
        ),
      ),
    ];
  }
}

/** Compares what the built entries export with the approved inventory, for the finished phases. */
export function inventoryErrors(inventory: Inventory, surfaces: readonly Surface[]): string[] {
  return new Gate(inventory).errors(surfaces);
}
