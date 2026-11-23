import { validateBlueprint, type Blueprint } from './Blueprint';

export const BLUEPRINT_STORAGE_KEY = 'navgenome.garage.v1';
export const BLUEPRINT_LIMIT = 12;
export const COLLECTION_BYTES = 8192;
type StorageAccess = Pick<Storage, 'getItem' | 'setItem'>;

export function listBlueprints(storage?: StorageAccess): Blueprint[] {
  let raw: string | null;
  try { raw = (storage ?? window.localStorage).getItem(BLUEPRINT_STORAGE_KEY); }
  catch { throw new Error('Browser storage is unavailable. Export your blueprint as JSON.'); }
  if (raw === null) return [];
  try {
    if (raw.length > COLLECTION_BYTES || new TextEncoder().encode(raw).length > COLLECTION_BYTES) throw new Error();
    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data) || data.length > BLUEPRINT_LIMIT) throw new Error();
    const designs = data.map(validateBlueprint);
    if (new Set(designs.map(item => item.id)).size !== designs.length) throw new Error();
    return designs;
  } catch {
    throw new Error('The saved blueprint collection is unreadable. Its contents were preserved. Export the current design as JSON.');
  }
}

function write(designs: Blueprint[], storage?: StorageAccess): void {
  const raw = JSON.stringify(designs);
  if (new TextEncoder().encode(raw).length > COLLECTION_BYTES) throw new Error('Saved blueprints exceed the 8 KiB collection limit. Export or remove a design.');
  try { (storage ?? window.localStorage).setItem(BLUEPRINT_STORAGE_KEY, raw); }
  catch { throw new Error('Could not write to browser storage. Export this design as JSON.'); }
}

export function saveBlueprint(value: Blueprint, storage?: StorageAccess): void {
  const bp = validateBlueprint(value);
  const designs = listBlueprints(storage);
  const index = designs.findIndex(entry => entry.id === bp.id);
  if (index >= 0) designs[index] = bp;
  else {
    if (designs.length >= BLUEPRINT_LIMIT) throw new Error('The collection holds 12 blueprints. Export or remove a design before saving another.');
    designs.push(bp);
  }
  write(designs, storage);
}

export function removeBlueprint(id: string, storage?: StorageAccess): void {
  const designs = listBlueprints(storage);
  write(designs.filter(entry => entry.id !== id), storage);
}
