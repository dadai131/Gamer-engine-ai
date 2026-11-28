import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { unzipSync } from 'fflate';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { assertAlignment } from '../src/apk.js';
import { run } from '../src/common.js';
import { discover } from '../src/toolchain.js';

const source = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'server.js');

test('official MCP client creates, edits, builds and signs a project', { timeout: 180_000 }, async t => {
  const workspace = await mkdtemp(join(tmpdir(), 'Sketchware check '));
  const parentTools = await discover();
  const env = Object.fromEntries(Object.entries(process.env).filter(([, value]) => typeof value === 'string'));
  delete env.SW_RELEASE_KEYSTORE;
  delete env.SW_RELEASE_ALIAS;
  delete env.SW_RELEASE_STORE_PASSWORD;
  delete env.SW_RELEASE_KEY_PASSWORD;
  if (parentTools.keytool && parentTools.signer && !parentTools.buildMissing.length) {
    env.SW_RELEASE_KEYSTORE = join(workspace, 'fixturesigning.p12');
    env.SW_RELEASE_ALIAS = 'integrationrelease';
    env.SW_RELEASE_STORE_PASSWORD = 'fixture-key-password';
    await run(parentTools.keytool, ['-genkeypair', '-storetype', 'PKCS12', '-keystore',
      env.SW_RELEASE_KEYSTORE, '-storepass:env', 'SW_RELEASE_STORE_PASSWORD', '-alias', env.SW_RELEASE_ALIAS,
      '-keyalg', 'RSA', '-keysize', '2048', '-validity', '30', '-dname', 'CN=MCP Integration'],
    { env });
  }
  const client = new Client({ name: 'integration-test', version: '1.0.0' });
  const transport = new StdioClientTransport({
    command: process.execPath, args: [source, '--workspace', workspace],
    env,
    stderr: 'inherit',
  });
  try {
    await client.connect(transport);
    const { tools } = await client.listTools();
    for (const name of ['create_android_project', 'add_screen_or_logic', 'build_apk', 'sign_apk']) {
      assert.ok(tools.some(tool => tool.name === name), name);
    }
    assert.ok(tools.find(tool => tool.name === 'add_screen_or_logic').inputSchema.properties.source);

    async function call(name, args = {}, expectedError = false) {
      const reply = await client.callTool({ name, arguments: args }, undefined, { timeout: 150_000 });
      assert.equal(Boolean(reply.isError), expectedError, JSON.stringify(reply));
      return expectedError ? reply.content[0].text : JSON.parse(reply.content[0].text);
    }
    const doctor = await call('doctor');
    const catalog = await call('catalog');
    assert.ok(Object.hasOwn(catalog.viewPropertiesByType, 'ImageView'));
    const project = 'fixture';
    const created = await call('create_android_project', {
      project, packageName: 'br.example.fixture', appName: 'Tarefas & "Anotações"',
      versionCode: 7, versionName: '2.1', minSdk: 23, targetSdk: 34,
    });
    for (const file of ['app/build.gradle', 'build.gradle', 'settings.gradle', '.gitignore',
      'app/src/main/java/br/example/fixture/MainActivity.java', 'app/src/main/AndroidManifest.xml']) {
      assert.ok(created.files.includes(file));
      assert.ok((await readFile(join(created.directory, file))).length > 0);
    }
    await call('create_android_project', { project, packageName: 'br.example.fixture', appName: 'Duplicate' }, true);
    await call('add_screen_or_logic', {
      project, screen: 'DetailsActivity', source: {
        java: `package br.example.fixture;
import android.app.Activity;
import android.os.Bundle;
public class DetailsActivity extends Activity {
    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        setContentView(R.layout.details);
    }
}
`,
        layout: `<?xml version="1.0" encoding="utf-8"?>
<TextView xmlns:android="http://schemas.android.com/apk/res/android"
    android:layout_width="match_parent" android:layout_height="match_parent"
    android:text="Detalhes" />
`,
      },
    });
    await call('add_screen_or_logic', {
      project, screen: 'MainActivity', design: {
        views: [
          { id: 'entry', kind: 'EditText', hint: '@digite "aqui"' },
          { id: 'submit', kind: 'Button', text: 'Salvar e abrir' },
        ],
        onCreate: [{ op: 'loadText', view: 'entry', key: 'saved_note' }],
        onClick: { submit: [
          { op: 'saveText', view: 'entry', key: 'saved_note' },
          { op: 'openScreen', screen: 'DetailsActivity' },
        ] },
      },
    });
    await call('add_screen_or_logic', { project, screen: 'MainActivity', design: {
      views: [{ id: 'a', parent: 'a', kind: 'LinearLayout' }],
    } }, true);
    await call('put_android_asset', { project, name: 'example_data', kind: 'asset',
      base64: Buffer.from('offline MCP').toString('base64') });
    assert.deepEqual((await call('get_android_project', { project })).screens,
      ['MainActivity', 'DetailsActivity']);

    if (!doctor.buildReady || !doctor.signingReady || !doctor.automaticDebugKey) {
      if (process.env.SW_REQUIRE_BUILD === '1') {
        assert.fail('Toolchain obrigatória no teste: ' + JSON.stringify(doctor));
      }
      t.diagnostic('MCP e edição testados. Build indisponível sem toolchain.');
      return;
    }

    const built = await call('build_apk', { project });
    assert.equal(built.signed, false);
    const unsignedBytes = await readFile(built.apk);
    assertAlignment(unsignedBytes);
    const entries = unzipSync(unsignedBytes);
    assert.equal(Buffer.from(entries['classes.dex'].subarray(0, 4)).toString(), 'dex\n');
    assert.equal(Buffer.from(entries['assets/example_data']).toString(), 'offline MCP');
    const [signer, ...prefix] = doctor.signer;
    await assert.rejects(run(signer, [...prefix, 'verify', built.apk]));
    const signed = await call('sign_apk', { project, buildId: built.buildId });
    const again = await call('sign_apk', { project, buildId: built.buildId });
    assert.equal(signed.signed, true);
    assert.match(signed.certificateSha256, /^[\da-f]{64}$/i);
    assert.equal(signed.certificateSha256, again.certificateSha256);
    const release = await call('sign_apk', { project, buildId: built.buildId, mode: 'release' });
    assert.equal(release.mode, 'release');
    assert.notEqual(release.certificateSha256, signed.certificateSha256);
    assert.notEqual(signed.sha256, built.sha256);
    assert.deepEqual(await readFile(built.apk), unsignedBytes);
    const { stdout } = await run(doctor.aapt2, ['dump', 'badging', signed.apk]);
    assert.match(stdout, /name='br\.example\.fixture' versionCode='7' versionName='2\.1'/);
    t.diagnostic(`APK alinhado e assinatura v2 verificada com certificado ${signed.certificateSha256}`);
  } finally {
    await client.close();
    await rm(workspace, { recursive: true, force: true });
  }
});
