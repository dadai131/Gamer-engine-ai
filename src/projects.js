import { lstat, mkdtemp, readFile, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import lockfile from 'proper-lockfile';
import { z } from 'zod';
import { androidString, atomicWrite, exists, prepareDirectory, rejectSymlinks } from './common.js';
import { generateScreen, layoutName, projectId, screenId } from './screens.js';

const packageName = z.string().max(150).regex(/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/)
  .refine(name => !name.split('.').some(part => /^(abstract|assert|boolean|break|byte|case|catch|char|class|const|continue|default|do|double|else|enum|extends|false|final|finally|float|for|goto|if|implements|import|instanceof|int|interface|long|native|new|null|package|private|protected|public|return|short|static|strictfp|super|switch|synchronized|this|throw|throws|transient|true|try|void|volatile|while)$/.test(part)),
    'Pacote contém palavra reservada de Java');
const label = z.string().min(1).max(100).regex(/^[^\u0000-\u001f\uD800-\uDFFF]+$/u);
const permission = z.string().regex(/^android\.permission\.[A-Z][A-Z0-9_]+$/);
const sdk = z.number().int().min(23).max(36);
export async function sourceTree(root) {
  const app = join(root, 'app');
  const src = join(app, 'src');
  const main = join(src, 'main');
  for (const folder of [app, src, main]) {
    const info = await lstat(folder);
    if (!info.isDirectory() || info.isSymbolicLink()) throw new Error(`Diretório de fontes inválido: ${folder}`);
  }
  await rejectSymlinks(main);
  return main;
}
export const projectOptions = {
  project: projectId, packageName, appName: label, minSdk: sdk.optional(), targetSdk: sdk.optional(),
  versionCode: z.number().int().min(1).max(2_100_000_000).optional(),
  versionName: label.optional(), permissions: z.array(permission).max(50).optional(),
};

const state = z.strictObject({
  format: z.literal(1), project: projectId, packageName, appName: label, minSdk: sdk, targetSdk: sdk,
  versionCode: z.number().int().min(1).max(2_100_000_000), versionName: label,
  permissions: z.array(permission).max(50), launcher: screenId, screens: z.array(screenId).max(250),
}).refine(value => value.minSdk <= value.targetSdk && value.screens.includes(value.launcher)
  && new Set(value.screens.map(layoutName)).size === value.screens.length, 'Metadados inconsistentes');

function manifest(meta) {
  const lines = ['<?xml version="1.0" encoding="utf-8"?>',
    '<manifest xmlns:android="http://schemas.android.com/apk/res/android">',
    ...meta.permissions.map(name => `    <uses-permission android:name="${name}" />`),
    '    <application android:label="@string/app_name" android:allowBackup="false"',
    '        android:theme="@style/AppTheme">'];
  for (const screen of meta.screens) {
    if (screen !== meta.launcher) {
      lines.push(`        <activity android:name=".${screen}" android:exported="false" />`);
      continue;
    }
    lines.push(`        <activity android:name=".${screen}" android:exported="true">`,
      '            <intent-filter>', '                <action android:name="android.intent.action.MAIN" />',
      '                <category android:name="android.intent.category.LAUNCHER" />', '            </intent-filter>',
      '        </activity>');
  }
  return lines.concat('    </application>', '</manifest>', '').join('\n');
}

function projectFiles(meta) {
  const main = 'app/src/main';
  const screens = screenFiles(meta, 'MainActivity', generateScreen(meta, 'MainActivity', {
    views: [{ kind: 'TextView', id: 'welcome', text: meta.appName }],
  }));
  return {
    'sketchware.project.json': JSON.stringify(meta, null, 2) + '\n',
    'settings.gradle': `pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}
rootProject.name = '${meta.project}'
include ':app'
`,
    'build.gradle': `plugins {
    id 'com.android.application' version '8.10.1' apply false
}
`,
    'app/build.gradle': `plugins {
    id 'com.android.application'
}

android {
    namespace '${meta.packageName}'
    compileSdk ${Math.max(34, meta.targetSdk)}

    defaultConfig {
        applicationId '${meta.packageName}'
        minSdk ${meta.minSdk}
        targetSdk ${meta.targetSdk}
        versionCode ${meta.versionCode}
        versionName '${meta.versionName.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'
    }

    compileOptions {
        sourceCompatibility JavaVersion.VERSION_1_8
        targetCompatibility JavaVersion.VERSION_1_8
    }
}
`,
    '.gitignore': `/.gradle/
/.idea/
/local.properties
/.sketchware-build/
/*.lock
/build/
/app/build/
*.iml
*.apk
*.aab
*.jks
*.keystore
*.p12
`,
    'README.md': `# ${meta.project}

Aplicativo Android nativo com código Java e layouts XML.

A tela inicial é \`MainActivity\`. A estrutura de fontes usa \`app/src/main\`.
O MCP compila os arquivos desta pasta diretamente e separa a assinatura em outra operação.
Para abrir no Android Studio, importe a raiz do projeto com JDK 17 e plataforma Android ${Math.max(34, meta.targetSdk)}.
Artefatos de build e chaves de assinatura são locais.
`,
    [`${main}/res/values/strings.xml`]:
      `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <string name="app_name">${androidString(meta.appName)}</string>\n</resources>\n`,
    [`${main}/res/values/styles.xml`]:
      '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <style name="AppTheme" parent="@android:style/Theme.Material.Light.NoActionBar" />\n</resources>\n',
    ...screens,
  };
}

function screenFiles(meta, screen, content) {
  const main = 'app/src/main';
  return {
    [`${main}/java/${meta.packageName.replaceAll('.', '/')}/${screen}.java`]: content.java,
    [`${main}/res/layout/${layoutName(screen)}.xml`]: content.layout,
    [`${main}/AndroidManifest.xml`]: manifest(meta),
  };
}

async function writeFiles(root, files) {
  for (const [relative, contents] of Object.entries(files)) {
    const parts = relative.split('/');
    const folder = join(root, ...parts.slice(0, -1));
    await prepareDirectory(folder);
    await atomicWrite(join(folder, parts.at(-1)), contents);
  }
}

export class Projects {
  constructor(root) {
    this.root = root;
  }

  async create(options) {
    const metadata = state.parse({
      format: 1, minSdk: 23, targetSdk: 34, versionCode: 1, versionName: '1.0',
      permissions: [], launcher: 'MainActivity', screens: ['MainActivity'],
      ...Object.fromEntries(Object.entries(options).filter(([, value]) => value !== undefined)),
    });
    const root = join(this.root, metadata.project);
    const files = projectFiles(metadata);
    return this.lock(this.root, async () => {
      if (await exists(root)) throw new Error('Já existe um projeto com esse ID');
      const staged = await mkdtemp(join(this.root, '.create-'));
      try {
        await writeFiles(staged, files);
        await rename(staged, root);
      } finally {
        await rm(staged, { recursive: true, force: true });
      }
      return { project: metadata.project, directory: root, launcher: metadata.launcher,
        packageName: metadata.packageName, files: Object.keys(files) };
    }, '.workspace-lock');
  }

  async lock(path, work, suffix) {
    const options = {
      retries: { retries: 150, factor: 1, minTimeout: 2_000, maxTimeout: 2_000 },
      stale: 60_000, update: 10_000,
    };
    if (suffix) options.lockfilePath = join(path, suffix);
    const unlock = await lockfile.lock(path, options);
    try {
      return await work();
    } finally {
      await unlock();
    }
  }

  async use(project, work) {
    const root = join(this.root, projectId.parse(project));
    const stat = await lstat(root);
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('Diretório do projeto inválido');
    return this.lock(root, async () => {
      await rejectSymlinks(join(root, 'sketchware.project.json'));
      const meta = state.parse(JSON.parse(await readFile(join(root, 'sketchware.project.json'), 'utf8')));
      if (meta.project !== project) throw new Error('Projeto e pasta divergem');
      return work(root, meta);
    }, '.project-lock');
  }

  async edit({ project, screen, design, source }) {
    return this.use(project, async (root, meta) => {
      await sourceTree(root);
      if (meta.screens.some(existing => existing !== screen && layoutName(existing) === layoutName(screen))) {
        throw new Error('O nome do layout colide com outra tela');
      }
      const updated = state.parse({
        ...meta, screens: meta.screens.includes(screen) ? meta.screens : [...meta.screens, screen],
      });
      let content;
      if (design) {
        for (const block of [...(design.onCreate || []), ...Object.values(design.onClick || {}).flat()]) {
          if (block.op === 'openScreen' && !updated.screens.includes(block.screen)) {
            throw new Error(`Crie primeiro a tela de destino: ${block.screen}`);
          }
        }
        content = generateScreen(updated, screen, design);
      } else {
        const declaredPackage = /^\s*package\s+([\w.]+)\s*;/m.exec(source.java)?.[1];
        const declaredClass = /\bpublic\s+(?:final\s+)?class\s+(\w+)/.exec(source.java)?.[1];
        if (declaredPackage !== meta.packageName || declaredClass !== screen) {
          throw new Error('O package e a classe pública precisam corresponder ao projeto e à tela');
        }
        content = source;
      }
      const files = {
        ...screenFiles(updated, screen, content),
        'sketchware.project.json': JSON.stringify(updated, null, 2) + '\n',
      };
      const previous = new Map();
      for (const file of Object.keys(files)) {
        const dest = join(root, file);
        previous.set(dest, await exists(dest) ? await readFile(dest) : null);
      }
      try {
        await writeFiles(root, files);
      } catch (error) {
        for (const [dest, bytes] of previous) {
          if (bytes === null) await rm(dest, { force: true });
          else await atomicWrite(dest, bytes);
        }
        throw error;
      }
      return { project, screen, layout: layoutName(screen), files: Object.keys(files) };
    });
  }

  async putAsset({ project, name, kind, base64 }) {
    const bytes = Buffer.from(base64, 'base64');
    if (bytes.toString('base64') !== base64) throw new Error('Use Base64 padrão e canônico');
    if (kind === 'png' && !bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) {
      throw new Error('Cabeçalho PNG inválido');
    }
    return this.use(project, async root => {
      await sourceTree(root);
      const relative = kind === 'png' ? `app/src/main/res/drawable/${name}.png` : `app/src/main/assets/${name}`;
      await writeFiles(root, { [relative]: bytes });
      return { project, file: relative, bytes: bytes.length };
    });
  }
}
