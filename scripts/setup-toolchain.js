import { createHash } from 'node:crypto';
import { chmod, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { unzipSync } from 'fflate';
import { executable, prepareDirectory, run, sha256 } from '../src/common.js';
import { serverRoot } from '../src/toolchain.js';

const { positionals, values } = parseArgs({ allowPositionals: true, options: {
  'build-tools-zip': { type: 'string' }, 'cache-dir': { type: 'string' },
  'destination': { type: 'string' }, 'skip-embedded-aapt2': { type: 'boolean' },
} });
if (positionals.length !== 1) {
  throw new Error('Uso: node scripts/setup-toolchain.js /caminho/app-release.apk [--build-tools-zip arquivo.zip] [--cache-dir pasta]');
}

const maven = 'https://repo.maven.apache.org/maven2';
const downloads = {
  'ecj.jar': [
    maven + '/org/eclipse/jdt/ecj/3.38.0/ecj-3.38.0.jar',
    '97c566b120009c203a2fc8b291f4a9adbc171cf1ccb70f06f6b4e1828c00ce8e',
  ],
  'r8.jar': [
    maven + '/net/mbonnin/r8/r8/8.3.8/r8-8.3.8.jar',
    'a8c90b67361489d16673501796834405c3a84f34f64754a69273695d629bc05b',
  ],
  'build-tools.zip': [
    'https://dl.google.com/android/repository/build-tools_r35_linux.zip',
    'bd3a4966912eb8b30ed0d00b0cda6b6543b949d5ffe00bea54c04c81e1561d88',
  ],
};
const abis = {
  x64: ['x86_64', '211c7070c994c79171ac5e2245321583dfdc084fa33d5d9faa7d2a9ac75d5b81'],
  arm64: ['arm64-v8a', 'a22768667763ae46f725f4bc6508a73df9d1739664a113a7b9ddb7fc11458003'],
  ia32: ['x86', '43ab61bad063fac2b04362b98b1046a6a93d57bad65361c8d21054f59de544d8'],
  arm: ['armeabi-v7a', '3ed66af5b49d2b25b32b29e29b4cf0cbe78809399f63c4141899ff2038c05833'],
};
const abi = abis[process.arch];
const selected = !values['skip-embedded-aapt2'] && ['android', 'linux'].includes(process.platform) && abi;
const embeddedAapt = selected ? 'assets/aapt/aapt2-' + abi[0] : null;
const androidAsset = 'assets/libs/android.jar.zip';
const toolchain = resolve(values.destination || process.env.SW_TOOLCHAIN || join(serverRoot, '.toolchain'));
await prepareDirectory(toolchain);
const stage = await mkdtemp(join(toolchain, '.prepare-'));

function extract(bytes, names) {
  return unzipSync(bytes, { filter: file => names.includes(file.name) });
}

function verified(bytes, expected, name) {
  if (!bytes || createHash('sha256').update(bytes).digest('hex') !== expected) {
    throw new Error(`Hash SHA-256 inesperado: ${name}`);
  }
  return bytes;
}

async function acquire(name, override) {
  const [url, hash] = downloads[name];
  let path = override || (values['cache-dir'] && join(values['cache-dir'], name));
  if (!path) {
    path = join(stage, name);
    const curl = await executable(['curl']);
    if (!curl) throw new Error('Instale curl ou forneça os três artefatos em --cache-dir');
    await run(curl, ['--fail', '--silent', '--show-error', '--location', '--retry', '2', '--max-time',
      '120', '--output', path, url]);
  }
  if (await sha256(path) !== hash) throw new Error(`Hash inesperado do artefato ${name}`);
  return readFile(path);
}

try {
  const original = extract(await readFile(positionals[0]), [androidAsset, embeddedAapt].filter(Boolean));
  if (!original[androidAsset]) throw new Error('O APK não contém a plataforma Android esperada');
  const android = extract(original[androidAsset], ['android.jar'])['android.jar'];
  const files = {
    'android.jar': verified(android,
      '6cea1df3efb77103ac3e2beb9bf4718964b0e0869ab16d39d29d5cbae1c147ad', 'android.jar'),
  };
  if (embeddedAapt) files.aapt2 = verified(original[embeddedAapt], abi[1], embeddedAapt);
  const signerPath = 'android-15/lib/apksigner.jar';
  const [ecj, r8, tools] = await Promise.all([
    acquire('ecj.jar'), acquire('r8.jar'), acquire('build-tools.zip', values['build-tools-zip']),
  ]);
  files['ecj.jar'] = ecj;
  files['r8.jar'] = r8;
  files['apksigner.jar'] = verified(extract(tools, [signerPath])[signerPath],
    '00ef9948f843fe395d2440ae3ef41405b8040a6d5d46493bd1902ac0ee6deae7', signerPath);
  for (const [name, bytes] of Object.entries(files)) {
    const pending = join(stage, 'install-' + name);
    await writeFile(pending, bytes);
    if (name === 'aapt2') await chmod(pending, 0o755);
    await rename(pending, join(toolchain, name));
  }
  console.log(`Toolchain validada em ${toolchain}. ${embeddedAapt ? 'AAPT2 extraído do APK.' : 'Configure o AAPT2 do host.'}`);
} finally {
  await rm(stage, { recursive: true, force: true });
}
