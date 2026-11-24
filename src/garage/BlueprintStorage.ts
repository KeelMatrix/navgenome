import { validateBlueprint, type Blueprint } from './Blueprint';

export const BLUEPRINT_STORAGE_KEY = 'navgenome.garage.v1';
export const BLUEPRINT_LIMIT = 12;
export const COLLECTION_BYTES = 8192;
type StorageAccess = Pick<Storage, 'getItem' | 'setItem'>;
interface WriteLock { request<T>(name: string, callback: () => T): Promise<T> }

function decode(raw: string | null): Blueprint[] {
  if (raw === null) return [];
  try {
    if (raw.length > COLLECTION_BYTES || new TextEncoder().encode(raw).length > COLLECTION_BYTES) throw new Error();
    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data) || data.length > BLUEPRINT_LIMIT) throw new Error();
    const designs = data.map(validateBlueprint);
    if (new Set(designs.map(item => item.id)).size !== designs.length) throw new Error();
    return designs;
  } catch {
    throw new Error('The saved blueprint collection is unreadable. Its contents were preserved. Export your current design as JSON.');
  }
}

/** One editor retains the exact collection it opened. Every writer checks that
 * revision inside the same origin-wide exclusive lock before updating the key. */
export class BlueprintShelf {
  private previous: string | null | undefined;
  constructor(private storage?: StorageAccess, private locks?: WriteLock | null) {}

  private read() {
    try { return (this.storage ?? window.localStorage).getItem(BLUEPRINT_STORAGE_KEY); }
    catch { throw new Error('Browser storage is unavailable. Export your blueprint as JSON.'); }
  }

  reload(): Blueprint[] {
    const raw = this.read();
    const blueprints = decode(raw);
    this.previous = raw;
    return blueprints;
  }

  private async change(edit: (designs: Blueprint[]) => Blueprint[]): Promise<Blueprint[]> {
    const expected = this.previous;
    if (expected === undefined) throw new Error('Reload the saved blueprints before writing. Export your draft for a portable copy.');
    const locks = this.locks === undefined ? globalThis.navigator?.locks : this.locks;
    if (!locks) throw new Error('This browser cannot coordinate blueprint writes. Export your draft as JSON.');
    return locks.request(BLUEPRINT_STORAGE_KEY, () => {
      if (this.read() !== expected) throw new Error('Another tab changed the blueprint collection. Reload saved blueprints, review the saved version, then retry. Your draft stays open.');
      const designs = edit(decode(expected));
      const raw = JSON.stringify(designs);
      if (new TextEncoder().encode(raw).length > COLLECTION_BYTES) throw new Error('Saved blueprints exceed the 8 KiB collection limit. Export or remove a design.');
      try { (this.storage ?? window.localStorage).setItem(BLUEPRINT_STORAGE_KEY, raw); }
      catch { throw new Error('Could not save the blueprint. Export this draft or retry when storage is available.'); }
      this.previous = raw;
      return designs;
    });
  }

  save(value: Blueprint): Promise<Blueprint[]> {
    const bp = validateBlueprint(value);
    return this.change(designs => {
      const index = designs.findIndex(entry => entry.id === bp.id);
      if (index >= 0) designs[index] = bp;
      else {
        if (designs.length >= BLUEPRINT_LIMIT) throw new Error('The collection holds 12 blueprints. Export or remove a design before saving another.');
        designs.push(bp);
      }
      return designs;
    });
  }

  remove(id: string): Promise<Blueprint[]> {
    return this.change(designs => designs.filter(entry => entry.id !== id));
  }
}
