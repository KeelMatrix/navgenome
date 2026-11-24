import { mkdir, open, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

export async function readBounded(path: string, limit: number): Promise<string> {
  const handle = await open(path, 'r');
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > limit) throw new Error('Expected a regular file within ' + limit + ' bytes.');
    const buffer = Buffer.alloc(Math.min(limit, stat.size) + 1);
    let length = 0;
    while (length < buffer.length) {
      const { bytesRead } = await handle.read(buffer, length, buffer.length - length, null);
      if (!bytesRead) break;
      length += bytesRead;
    }
    if (length !== stat.size) throw new Error('Input changed while it was being read.');
    return buffer.toString('utf8', 0, length);
  } finally { await handle.close(); }
}

export async function writeNewJson(path: string, value: unknown): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, JSON.stringify(value) + '\n', { flag: 'wx', encoding: 'utf8' });
}
