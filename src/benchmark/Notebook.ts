import { parseBenchmarkReport, type BenchmarkReport } from './Benchmark';
import type { EvidenceOrigin } from './useBenchmark';

export const NOTEBOOK_KEY = 'navgenome.benchmark-notebook.v1';
export const NOTEBOOK_LIMIT = 6;
export const NOTEBOOK_BYTES = 512 * 1024;
export const NOTEBOOK_NAME_LIMIT = 64;

export type NotebookStorage = Pick<Storage, 'getItem' | 'setItem'>;
interface Entry {
  id: string;
  name: string;
  origin: EvidenceOrigin;
  report: string;
}
export interface NotebookItem {
  index: number;
  key: string;
  entry: Entry | null;
}

function bytes(value: string) {
  return new TextEncoder().encode(value).byteLength;
}

function read(storage: NotebookStorage): unknown[] {
  const raw = storage.getItem(NOTEBOOK_KEY);
  if (raw === null) return [];
  if (raw.length > NOTEBOOK_BYTES || bytes(raw) > NOTEBOOK_BYTES) throw new Error('The notebook exceeds its storage limit.');
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error('The notebook index is corrupt. Current evidence can still be exported.');
  }
  if (!Array.isArray(data) || data.length > NOTEBOOK_LIMIT) throw new Error('The notebook index is invalid.');
  return data;
}

function parseEntry(value: unknown): Entry | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const { id, name, origin, report } = value as Partial<Entry>;
  if (typeof id !== 'string' || !/^[\da-f-]{36}$/.test(id) || typeof name !== 'string' || !name.trim()
    || name.length > NOTEBOOK_NAME_LIMIT || (origin !== 'local' && origin !== 'imported') || typeof report !== 'string') return null;
  return { id, name, origin, report };
}

export function listNotebook(storage: NotebookStorage): NotebookItem[] {
  return read(storage).map((value, index) => ({ index, key: JSON.stringify(value), entry: parseEntry(value) }));
}

export async function saveNotebook(storage: NotebookStorage, name: string, report: BenchmarkReport, origin: EvidenceOrigin): Promise<void> {
  const label = name.trim();
  if (!label || label.length > NOTEBOOK_NAME_LIMIT) throw new Error('Enter a report name of 1 to 64 characters.');
  const serialized = JSON.stringify(report);
  await parseBenchmarkReport(serialized);
  const entries = read(storage);
  if (entries.length >= NOTEBOOK_LIMIT) throw new Error('Notebook is full. Export or remove an entry before saving another.');
  const entry: Entry = { id: crypto.randomUUID(), name: label, origin, report: serialized };
  const next = JSON.stringify([...entries, entry]);
  if (bytes(next) > NOTEBOOK_BYTES) throw new Error('Notebook storage limit reached. Export or remove an entry before saving.');
  storage.setItem(NOTEBOOK_KEY, next);
}

export async function openNotebook(item: NotebookItem): Promise<BenchmarkReport> {
  if (!item.entry) throw new Error('This notebook entry is corrupt.');
  return parseBenchmarkReport(item.entry.report);
}

export function removeNotebook(storage: NotebookStorage, item: NotebookItem): void {
  const entries = read(storage);
  if (JSON.stringify(entries[item.index]) !== item.key) throw new Error('The notebook changed. Refresh and retry.');
  entries.splice(item.index, 1);
  storage.setItem(NOTEBOOK_KEY, JSON.stringify(entries));
}
