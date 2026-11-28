import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, constants } from 'node:fs';
import { access, lstat, mkdir, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { basename, delimiter, join, resolve } from 'node:path';
import { promisify } from 'node:util';

const execute = promisify(execFile);

export async function exists(path) {
  try {
    await access(path);
    return true;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

export async function executable(names) {
  for (const name of names.filter(Boolean)) {
    const options = name.includes('/') ? [resolve(name)]
      : (process.env.PATH || '').split(delimiter).filter(Boolean).map(directory => join(directory, name));
    for (const option of options) {
      try {
        await access(option, constants.X_OK);
        if ((await lstat(option)).isDirectory()) continue;
        return option;
      } catch (error) {
        if (!['ENOENT', 'ENOTDIR', 'EACCES'].includes(error.code)) throw error;
      }
    }
  }
  return null;
}

export async function run(command, args, { env = process.env, signal } = {}) {
  if (!command) throw new Error('Ferramenta indisponível. Execute doctor.');
  try {
    const { stdout, stderr } = await execute(command, args, {
      env, signal, timeout: 180_000, maxBuffer: 8 * 1024 * 1024, encoding: 'utf8',
    });
    return { stdout, stderr };
  } catch (error) {
    // execFile's message can contain every argument. Use process output instead.
    const output = [error.stdout, error.stderr].filter(Boolean).join('\n').trim();
    const status = error.killed ? 'tempo limite ou cancelamento' : (error.code ?? error.name);
    throw new Error(`${basename(command)} falhou (${status})${output ? ':\n' + output.slice(-12_000) : ''}`);
  }
}

export async function prepareDirectory(path) {
  await mkdir(path, { recursive: true });
  const stat = await lstat(path);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error(`Diretório inválido: ${path}`);
}

export async function rejectSymlinks(path) {
  const stat = await lstat(path);
  if (stat.isSymbolicLink()) throw new Error(`Link simbólico no projeto: ${path}`);
  if (stat.isDirectory()) {
    for (const name of await readdir(path)) await rejectSymlinks(join(path, name));
  } else if (!stat.isFile()) {
    throw new Error(`Tipo de arquivo inválido: ${path}`);
  }
}

export async function atomicWrite(path, content) {
  const temp = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(temp, content, { flag: 'wx' });
    await rename(temp, path);
  } finally {
    await rm(temp, { force: true });
  }
}

export async function sha256(path) {
  const hash = createHash('sha256');
  for await (const bytes of createReadStream(path)) hash.update(bytes);
  return hash.digest('hex');
}

export function xml(value) {
  return String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&apos;');
}

export function androidString(value) {
  return xml('"' + value.replaceAll('\\', '\\\\').replaceAll('"', '\\"')
    .replaceAll('\n', '\\n').replaceAll('\r', '\\r').replaceAll('\t', '\\t') + '"');
}

export function javaString(value) {
  return JSON.stringify(value).replace(/[\u0000-\u001f]/g,
    c => '\\' + c.charCodeAt(0).toString(8).padStart(3, '0'));
}
