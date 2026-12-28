import { basename } from 'node:path';
import type { ReleaseHost } from '../../src/components';

interface Stored {
  draft: boolean;
  immutable: boolean;
  readonly assets: Map<string, Uint8Array>;
}

/** A release host in memory: `calls` records what changed it, `faults` breaks it. */
export function memoryHost() {
  const releases = new Map<string, Stored>();
  const tags = new Set<string>();
  const calls: string[] = [];
  const faults = { interrupt: false, corrupt: false, mutable: false };
  const get = (tag: string) => {
    const found = releases.get(tag);
    if (!found) throw new Error(`no release ${tag}`);
    return found;
  };
  const host: ReleaseHost = {
    async find(tag) {
      const found = releases.get(tag);
      return found && { ...found, assets: [...found.assets.keys()] };
    },
    async tagExists(tag) {
      return tags.has(tag);
    },
    async createDraft({ tag }) {
      if (releases.has(tag)) throw new Error(`${tag} already has a release`);
      calls.push('create');
      releases.set(tag, { draft: true, immutable: false, assets: new Map() });
    },
    async upload(tag, files) {
      calls.push('upload');
      for (const path of files) {
        const bytes = await Bun.file(path).bytes();
        get(tag).assets.set(basename(path), faults.corrupt ? bytes.slice(1) : bytes);
        if (faults.interrupt) throw new Error('connection lost');
      }
    },
    async download(tag, name) {
      const bytes = get(tag).assets.get(name);
      if (!bytes) throw new Error(`no asset ${name}`);
      return bytes;
    },
    async publish(tag) {
      calls.push('publish');
      Object.assign(get(tag), { draft: false, immutable: !faults.mutable });
      tags.add(tag);
    },
    async deleteDraft(tag) {
      if (!get(tag).draft) throw new Error(`${tag} is published`);
      calls.push('delete');
      releases.delete(tag);
    },
  };
  return { host, releases, tags, calls, faults };
}
