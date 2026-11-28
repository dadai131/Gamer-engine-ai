import { fingerprint } from './fast.js';
import { randomUUID } from 'node:crypto';
import { chmod, lstat, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { basename, join, relative, resolve, sep } from 'node:path';
import { zipSync } from 'fflate';
import { addDex, alignApk, assertAlignment } from './apk.js';
import { exists, prepareDirectory, rejectSymlinks, run, sha256 } from './common.js';
import { discover } from './toolchain.js';
import { sourceTree } from './projects.js';

export const buildIdPattern = /^[a-f0-9]{32}$/;
const id = () => randomUUID().replaceAll('-', '');

async function walk(root, suffix) {
  const entries = await readdir(root, { withFileTypes: true });
  const files = await Promise.all(entries.map(entry => {
    const path = join(root, entry.name);
    if (entry.isDirectory()) return walk(path, suffix);
    return entry.isFile() && entry.name.endsWith(suffix) ? [path] : [];
  }));
  return files.flat().sort();
}

async function buildFolder(root) {
  const output = join(root, '.sketchware-build');
  await prepareDirectory(output);
  return output;
}

async function manifestForBuild(source, metadata, target) {
  const input = await readFile(source, 'utf8');
  const root = /<manifest(?=\s|>)[^>]*>/.exec(input)?.[0];
  if (!root) throw new Error('AndroidManifest.xml sem elemento manifest');
  const pkg = /\spackage\s*=\s*(['"])(.*?)\1/.exec(root);
  if (pkg && pkg[2] !== metadata.packageName) throw new Error('Pacote do manifesto diverge do projeto');
  await writeFile(target, pkg ? input : input.replace(root, root.replace('<manifest',
    `<manifest package="${metadata.packageName}"`)));
}

export async function build(projects, project, signal) {
  const tools = await discover();
  if (tools.buildMissing.length) throw new Error(`Toolchain incompleta: ${tools.buildMissing.join(', ')}`);
  return projects.use(project, async (root, meta) => {
    const source = await sourceTree(root);
    const output = await buildFolder(root);
    const toolFiles = [tools.platform, tools.aapt2, ...tools.javaCompiler, ...tools.dexCompiler.command, tools.zipalign].filter(x=>typeof x==='string' && x.startsWith('/'));
    const toolHashes = await Promise.all(toolFiles.map(async p=>[p,await sha256(p)]));
    const key = await fingerprint(source,{meta,tools,toolHashes,revision:3});
    for (const entry of (await readdir(output)).filter(x=>buildIdPattern.test(x)).reverse()) {
      try {const folder=join(output,entry); if (!(await lstat(folder)).isDirectory() || (await lstat(folder)).isSymbolicLink()) continue; const receipt=join(folder,'build.json'); await rejectSymlinks(receipt); const old=JSON.parse(await readFile(receipt,'utf8')); const apk=join(folder,'unsigned.apk'); await rejectSymlinks(apk); if(old.cacheKey===key && old.project===project && old.buildId===entry && old.sha256===await sha256(apk)) return {...old,apk,cacheHit:true};} catch {}
    }
    const buildId = id();
    const directory = join(output, buildId);
    const stage = await mkdtemp(join(output, '.build-'));
    const generated = join(stage, 'generated');
    const classes = join(stage, 'classes');
    const dex = join(stage, 'dex');
    const compiledResource = join(stage, 'resources.zip');
    const resourceApk = join(stage, 'resources.apk');
    const manifest = join(stage, 'AndroidManifest.xml');
    const packageJar = join(stage, 'classes.jar');
    const apk = join(stage, 'unsigned.apk');
    const opts = { signal };
    try {
      await Promise.all([generated, classes, dex].map(prepareDirectory));
      await manifestForBuild(join(source, 'AndroidManifest.xml'), meta, manifest);
      await run(tools.aapt2, ['compile', '--dir', join(source, 'res'), '-o', compiledResource], opts);
      const assets = join(source, 'assets');
      const assetsArgs = await exists(assets) ? ['-A', assets] : [];
      await run(tools.aapt2, ['link', '-o', resourceApk, '-I', tools.platform, '--manifest', manifest,
        '--java', generated, '--min-sdk-version', String(meta.minSdk), '--target-sdk-version',
        String(meta.targetSdk), '--version-code', String(meta.versionCode), '--version-name',
        meta.versionName, ...assetsArgs, compiledResource], opts);
      const javaFiles = [...await walk(join(source, 'java'), '.java'), ...await walk(generated, '.java')];
      const [compiler, ...compileArgs] = tools.javaCompiler;
      await run(compiler, [...compileArgs, '-proc:none', '-encoding', 'UTF-8',
        '-bootclasspath', tools.platform, '-d', classes, ...javaFiles], opts);
      const bytecode = Object.fromEntries(await Promise.all((await walk(classes, '.class')).map(async path =>
        [relative(classes, path).split(sep).join('/'), await readFile(path)])));
      if (!Object.keys(bytecode).length) throw new Error('Compilador Java não produziu classes');
      await writeFile(packageJar, zipSync(bytecode));

      const [dexer, ...dexArgs] = tools.dexCompiler.command;
      if (tools.dexCompiler.type === 'd8') {
        await run(dexer, [...dexArgs, '--min-api', String(meta.minSdk), '--lib', tools.platform,
          '--output', dex, packageJar], opts);
      } else {
        await run(dexer, [...dexArgs, '--dex', `--output=${join(dex, 'classes.dex')}`, packageJar], opts);
      }
      const dexFiles = Object.fromEntries(await Promise.all((await walk(dex, '.dex')).map(async path =>
        [basename(path), await readFile(path)])));
      const assembled = addDex(await readFile(resourceApk), dexFiles);
      if (tools.zipalign) {
        const beforeAlign = join(stage, 'unaligned.apk');
        await writeFile(beforeAlign, assembled);
        await run(tools.zipalign, ['-f', '4', beforeAlign, apk], opts);
      } else {
        await writeFile(apk, alignApk(assembled));
      }
      assertAlignment(await readFile(apk));
      const { stdout: badging } = await run(tools.aapt2, ['dump', 'badging', apk], opts);
      if (!badging.includes("package: name='" + meta.packageName + "'")
        || !badging.includes("launchable-activity: name='" + meta.packageName + '.' + meta.launcher + "'")) {
        throw new Error('Pacote ou Activity inicial inesperados no APK gerado');
      }
      const result = {
        project, buildId, cacheKey:key, cacheHit:false, apk: join(directory, 'unsigned.apk'),
        dex: join(directory, 'dex', 'classes.dex'), dexFiles: Object.keys(dexFiles),
        sha256: await sha256(apk), signed: false, aligned: true, dexer: tools.dexCompiler.type,
      };
      await Promise.all([generated, classes, compiledResource, resourceApk, manifest, packageJar,
        join(stage, 'unaligned.apk')].map(path => rm(path, { recursive: true, force: true })));
      await writeFile(join(stage, 'build.json'), JSON.stringify(result, null, 2) + '\n');
      await rename(stage, directory);
      return result;
    } finally {
      await rm(stage, { recursive: true, force: true });
    }
  });
}

async function debugKey(tools, output, env, signal) {
  const path = join(output, 'debug.p12');
  env.SW_INTERNAL_STORE_PASSWORD = 'android';
  env.SW_INTERNAL_KEY_PASSWORD = 'android';
  if (await exists(path)) {
    await rejectSymlinks(path);
  } else {
    if (!tools.keytool) throw new Error('keytool ausente para gerar chave de depuração');
    const folder = await mkdtemp(join(output, '.keystore-'));
    try {
      const pending = join(folder, 'debug.p12');
      await run(tools.keytool, ['-genkeypair', '-storetype', 'PKCS12', '-keystore', pending,
        '-storepass:env', 'SW_INTERNAL_STORE_PASSWORD', '-keypass:env', 'SW_INTERNAL_KEY_PASSWORD',
        '-alias', 'androiddebugkey', '-keyalg', 'RSA', '-keysize', '2048', '-validity', '10000',
        '-dname', 'CN=Android Debug,O=Android,C=US'], { signal, env });
      await chmod(pending, 0o600);
      await rename(pending, path);
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  }
  return { path, alias: 'androiddebugkey' };
}

export async function sign(projects, { project, buildId, mode = 'debug' }, signal) {
  if (!buildIdPattern.test(buildId)) throw new Error('buildId inválido');
  const tools = await discover();
  if (!tools.signer) throw new Error('apksigner ausente. Execute doctor.');
  const [signer, ...prefix] = tools.signer;
  return projects.use(project, async root => {
    const output = await buildFolder(root);
    const directory = join(output, buildId);
    const stat = await lstat(directory);
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('Pasta de build inválida');
    const receipt = join(directory, 'build.json');
    const unsigned = join(directory, 'unsigned.apk');
    await Promise.all([receipt, unsigned].map(rejectSymlinks));
    const buildInfo = JSON.parse(await readFile(receipt, 'utf8'));
    if (buildInfo.project !== project || buildInfo.buildId !== buildId
      || buildInfo.sha256 !== await sha256(unsigned)) {
      throw new Error('APK unsigned diverge do build registrado');
    }
    const env = { ...process.env };
    delete env.SW_INTERNAL_STORE_PASSWORD;
    delete env.SW_INTERNAL_KEY_PASSWORD;
    let key;
    if (mode === 'release') {
      const { SW_RELEASE_KEYSTORE, SW_RELEASE_ALIAS, SW_RELEASE_STORE_PASSWORD, SW_RELEASE_KEY_PASSWORD } = env;
      if (!SW_RELEASE_KEYSTORE || !SW_RELEASE_ALIAS || !SW_RELEASE_STORE_PASSWORD) {
        throw new Error('Configure SW_RELEASE_KEYSTORE, SW_RELEASE_ALIAS e SW_RELEASE_STORE_PASSWORD');
      }
      key = { path: resolve(SW_RELEASE_KEYSTORE), alias: SW_RELEASE_ALIAS };
      env.SW_INTERNAL_STORE_PASSWORD = SW_RELEASE_STORE_PASSWORD;
      env.SW_INTERNAL_KEY_PASSWORD = SW_RELEASE_KEY_PASSWORD || SW_RELEASE_STORE_PASSWORD;
    } else {
      key = await debugKey(tools, output, env, signal);
    }
    const stage = await mkdtemp(join(directory, '.sign-'));
    try {
      const signed = join(stage, 'signed.apk');
      const final = join(directory, `${mode}-${id()}.apk`);
      await run(signer, [...prefix, 'sign', '--ks', key.path, '--ks-key-alias', key.alias,
        '--ks-pass', 'env:SW_INTERNAL_STORE_PASSWORD', '--key-pass', 'env:SW_INTERNAL_KEY_PASSWORD',
        '--v1-signing-enabled', 'true', '--v2-signing-enabled', 'true', '--v3-signing-enabled', 'true',
        '--v4-signing-enabled', 'false', '--out', signed, unsigned], { env, signal });
      const { stdout, stderr } = await run(signer, [...prefix, 'verify', '--verbose', '--print-certs', signed], { signal });
      if (!/^Verified using v2 scheme.*:\s*true\s*$/m.test(stdout)) {
        throw new Error('apksigner não confirmou assinatura v2');
      }
      assertAlignment(await readFile(signed));
      const result = { project, buildId, apk: final, sha256: await sha256(signed), signed: true,
        mode, aligned: true,
        certificateSha256: /^Signer #1 certificate SHA-256 digest:\s*(\w+)/m.exec(stdout)?.[1] || null,
        verification: stdout.trim(), warnings: stderr.trim() };
      await rename(signed, final);
      return result;
    } finally {
      await rm(stage, { recursive: true, force: true });
    }
  });
}
