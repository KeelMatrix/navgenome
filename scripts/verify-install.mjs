import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const lockHash = () => createHash('sha256').update(readFileSync('package-lock.json')).digest('hex');
const npm = process.env.npm_execpath;
if (!npm) throw new Error('Run through npm run verify:install.');
const expected = lockHash();
execFileSync(process.execPath, [npm, 'ci', '--no-audit', '--no-fund', '--maxsockets=4'], { stdio: 'inherit' });
if (lockHash() !== expected) throw new Error('npm ci modified package-lock.json.');
console.log('Frozen lockfile SHA-256 ' + expected);
