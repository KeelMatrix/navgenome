import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, resolve, sep } from 'node:path';
import { parseArgs } from 'node:util';

const { values } = parseArgs({ options: {
  host: { type: 'string', default: '127.0.0.1' },
  port: { type: 'string', default: '4173' },
  base: { type: 'string', default: '/' },
  directory: { type: 'string', default: 'dist' },
} });
const { host, base, directory } = values;
const port = Number(values.port);
if (!/^\/(?:[a-zA-Z0-9_-]+\/)*$/.test(base) || !Number.isInteger(port) || port < 0 || port > 65535) {
  throw new Error('Use a slash-delimited URL base and a valid port.');
}
const root = resolve(directory);
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
};

const server = createServer(async (request, response) => {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }
  try {
    const path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    if (!path.startsWith(base)) throw new Error('Outside base');
    const file = resolve(root, path.slice(base.length) || 'index.html');
    if (!file.startsWith(root + sep)) throw new Error('Outside static directory');
    const info = await stat(file);
    if (!info.isFile()) throw new Error('Not a file');
    response.writeHead(200, {
      'Content-Type': types[extname(file)] ?? 'application/octet-stream',
      'Content-Length': info.size,
      'X-Content-Type-Options': 'nosniff',
    });
    if (request.method === 'HEAD') response.end();
    else createReadStream(file).on('error', error => response.destroy(error)).pipe(response);
  } catch {
    response.writeHead(404).end('Not found');
  }
});
server.listen(port, host, () => {
  const url = 'http://' + host + ':' + server.address().port + base;
  console.log('NavGenome listening on ' + url);
  process.send?.(url);
});
