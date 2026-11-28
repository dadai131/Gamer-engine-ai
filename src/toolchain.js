import { readdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { executable, exists } from './common.js';

export const serverRoot = dirname(dirname(fileURLToPath(import.meta.url)));

export async function discover() {
  const vendor = resolve(process.env.SW_TOOLCHAIN || join(serverRoot, '.toolchain'));
  const sdk = process.env.ANDROID_SDK_ROOT || process.env.ANDROID_HOME;
  const sdkTools = sdk ? join(sdk, 'build-tools') : null;
  let installed = [];
  if (sdkTools && await exists(sdkTools)) {
    installed = (await readdir(sdkTools)).filter(name => /^\d+\.\d+\.\d+$/.test(name))
      .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }));
  }
  const buildTools = sdkTools ? join(sdkTools, process.env.SW_BUILD_TOOLS || installed[0] || '35.0.0') : null;
  const jdk = process.env.JAVA_HOME ? join(process.env.JAVA_HOME, 'bin') : null;
  async function findBinary(name, override, preferVendor = false) {
    return executable([override, preferVendor && join(vendor, name), buildTools && join(buildTools, name), name]);
  }
  async function findFile(paths) {
    for (const path of paths.filter(Boolean)) if (await exists(path)) return resolve(path);
    return null;
  }
  const java = await executable([process.env.SW_JAVA, join(vendor, 'jre', 'bin', 'java'), jdk && join(jdk, 'java'), 'java']);
  const keytool = await executable([process.env.SW_KEYTOOL, join(vendor, 'jre', 'bin', 'keytool'), jdk && join(jdk, 'keytool'), 'keytool']);
  const javac = await executable([process.env.SW_JAVAC, jdk && join(jdk, 'javac'), 'javac']);
  const platform = await findFile([
    process.env.SW_ANDROID_JAR, join(vendor, 'android.jar'),
    sdk && join(sdk, 'platforms', `android-${process.env.SW_PLATFORM || '34'}`, 'android.jar'),
  ]);
  const mode = process.env.SW_ENGINE_MODE || 'sketchware';
  if (!['sketchware', 'auto'].includes(mode)) throw new Error('SW_ENGINE_MODE must be sketchware or auto');
  const aapt2 = mode === 'auto' ? await findBinary('aapt2', process.env.SW_AAPT2) || await findBinary('aapt2', null, true) : await findBinary('aapt2', process.env.SW_AAPT2, true);
  const zipalign = await findBinary('zipalign', process.env.SW_ZIPALIGN, true);
  const ecj = await findFile([process.env.SW_ECJ_JAR, join(vendor, 'ecj.jar')]);
  const r8 = await findFile([process.env.SW_R8_JAR, join(vendor, 'r8.jar')]);
  const signerJar = await findFile([process.env.SW_APKSIGNER_JAR, join(vendor, 'apksigner.jar')]);
  const d8 = await findBinary('d8', process.env.SW_D8);
  const dx = await findBinary('dx', process.env.SW_DX);
  const apksigner = await findBinary('apksigner', process.env.SW_APKSIGNER);
  const adb = await executable([sdk && join(sdk, 'platform-tools', 'adb'), 'adb']);
  const javaCompiler = java && ecj ? [java, '-jar', ecj, '-8'] :
    javac ? [javac, '-source', '8', '-target', '8'] : null;
  const dexCompiler = java && r8 ? { type: 'd8', command: [java, '-cp', r8, 'com.android.tools.r8.D8'] }
    : d8 ? { type: 'd8', command: [d8] } : dx ? { type: 'dx', command: [dx] } : null;
  const signer = java && signerJar ? [java, '-jar', signerJar]
    : apksigner ? [apksigner] : null;
  const buildMissing = Object.entries({ aapt2, androidJar: platform, javaCompiler, dexCompiler })
    .filter(([, value]) => !value).map(([name]) => name);
  return { aapt2, platform, javaCompiler, dexCompiler, zipalign, signer, keytool, adb,
    buildMissing, mode, source: vendor };
}
