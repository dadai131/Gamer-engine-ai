# Sketchware Engine MCP

Servidor MCP local em Node.js, com o SDK oficial `@modelcontextprotocol/sdk`. Cria projetos Android Java com layout XML, permite editar telas, compila um APK unsigned e assina em uma operação separada. O projeto criado pode ser versionado no Git e aberto no Android Studio.

## Pacote portátil para Linux x86-64

Extraia o pacote de distribuição. Ele contém Node.js, módulos npm instalados, Java, AAPT2, android.jar, ECJ, D8 e apksigner. A compilação é local.

```sh
tar -xzf sketchware-engine-mcp-linux-x86_64.tar.gz
cd sketchware-engine-mcp
./sketchware-mcp --self-test
./sketchware-mcp --config --client claude --workspace "$HOME/android-projects"
```

O último comando imprime um JSON com caminhos absolutos para a instalação. O host precisa de Linux x86-64 com glibc e as bibliotecas de sistema usadas por Node.js e Java.

## Instalação a partir do código-fonte

### Linux com o APK analisado

Use Node.js 22+, npm, Java 17+ com `java` e `keytool` no PATH, e curl.

```sh
unzip sketchware-engine-mcp-source.zip
cd sketchware-engine-mcp
npm ci --ignore-scripts
npm run setup:toolchain -- /caminho/absoluto/app-release.apk
SW_REQUIRE_BUILD=1 npm test
```

A preparação verifica os hashes do AAPT2 e do android.jar extraídos do APK. Baixa ECJ, D8 e o pacote oficial de Build Tools, do qual extrai `apksigner.jar`. Para preparar a partir de arquivos locais, passe `--cache-dir /caminho/cache` com `ecj.jar`, `r8.jar` e `build-tools.zip` nos nomes e hashes registrados no script. A opção `--build-tools-zip` substitui apenas a origem do ZIP de Build Tools.

### Termux

Instale e execute na pasta privada do Termux. Deixe o APK original em Downloads e conceda acesso aos arquivos quando solicitado.

```sh
pkg update
pkg install nodejs-lts npm openjdk-21 curl unzip
termux-setup-storage
cd "$HOME"
unzip "$HOME/storage/downloads/sketchware-engine-mcp-source.zip"
cd sketchware-engine-mcp
npm ci --ignore-scripts
npm run setup:toolchain -- "$HOME/storage/downloads/app-release.apk"
./.toolchain/aapt2 version
SW_REQUIRE_BUILD=1 npm test
```

A preparação seleciona o AAPT2 embutido pela arquitetura do Node. ARM64/Termux ainda precisa de teste físico. Se o AAPT2 extraído falhar no aparelho, use `SW_AAPT2` com um binário AAPT2 compatível do ambiente. O pacote portátil x86-64 é para Linux de desktop ou VPS.

### Usar um Android SDK já instalado

Com Node, JDK e SDK no host, instale `platforms;android-34` e `build-tools;35.0.0` via SDK Manager. Em uma árvore limpa do código-fonte, configure o SDK e execute:

```sh
npm ci --ignore-scripts
export ANDROID_SDK_ROOT="$HOME/Android/Sdk"
export SW_PLATFORM=34
export SW_BUILD_TOOLS=35.0.0
SW_REQUIRE_BUILD=1 npm test
```

O SDK é uma rota alternativa. A engine chama as ferramentas diretamente, inclusive nesta rota. É possível configurar explicitamente `SW_ANDROID_JAR`, `SW_AAPT2`, `SW_JAVAC`, `SW_D8`, `SW_DX`, `SW_APKSIGNER` e `SW_ZIPALIGN`. A pasta `.toolchain` preparada tem precedência para as ferramentas fornecidas por ela. `doctor` mostra as escolhas.

## Conectar ao Claude Code, Gemini CLI ou Cursor

Com o código-fonte instalado, gere a configuração para o cliente:

```sh
node scripts/config.js --client claude --workspace "$HOME/android-projects"
node scripts/config.js --client gemini --workspace "$HOME/android-projects"
node scripts/config.js --client cursor --workspace "$HOME/android-projects"
```

No pacote portátil, pode usar `./sketchware-mcp --config` seguido dos mesmos argumentos. Exemplos prontos no diretório `config/`.

| Cliente | Onde colocar o JSON |
| --- | --- |
| [Claude Code](https://code.claude.com/docs/en/mcp) | `.mcp.json` no projeto do agente |
| [Gemini CLI](https://github.com/google-gemini/gemini-cli/blob/main/docs/tools/mcp-server.md) | `.gemini/settings.json` no projeto ou `~/.gemini/settings.json` |
| [Cursor](https://cursor.com/docs/context/mcp) | `.cursor/mcp.json` no projeto ou `~/.cursor/mcp.json` |

Se o arquivo já existir, adicione a entrada `sketchware` ao objeto `mcpServers` existente. Preserve as demais configurações do cliente.

## Ferramentas MCP

| Ferramenta | Resultado |
| --- | --- |
| `doctor` | Localização dos compiladores, assinador e workspace |
| `catalog` | Tipos de widgets, propriedades e blocos reconhecidos |
| `create_android_project` | Projeto Gradle, manifesto, recursos, Activity inicial funcional, README e .gitignore |
| `get_android_project` | Metadados e telas cadastradas |
| `add_screen_or_logic` | Cria ou substitui Java e XML de uma Activity e registra a tela no manifesto |
| `put_android_asset` | Grava PNG em drawable ou arquivo em assets a partir de Base64 |
| `build_apk` | APK unsigned, classes.dex, SHA-256 e buildId |
| `sign_apk` | APK assinado separado do unsigned, SHA-256 e impressão digital do certificado |

### Exemplo de fluxo pelo agente

Chame `create_android_project` com:

```json
{
  "project": "anotacoes",
  "packageName": "br.exemplo.anotacoes",
  "appName": "Anotações",
  "versionCode": 1,
  "versionName": "1.0",
  "minSdk": 23,
  "targetSdk": 34
}
```

Chame `add_screen_or_logic` com:

```json
{
  "project": "anotacoes",
  "screen": "MainActivity",
  "design": {
    "views": [
      {"id":"note","kind":"EditText","hint":"Digite uma nota","width":"match_parent"},
      {"id":"save","kind":"Button","text":"Salvar"}
    ],
    "onCreate": [{"op":"loadText","view":"note","key":"saved_note"}],
    "onClick": {
      "save": [
        {"op":"saveText","view":"note","key":"saved_note"},
        {"op":"toast","text":"Nota salva"}
      ]
    }
  }
}
```

A alternativa `source` aceita `java` e `layout` completos, com o package e a classe pública correspondentes. O layout de `DetailsActivity`, por exemplo, fica em `res/layout/details.xml`. Crie uma tela de destino antes de referenciá-la num bloco `openScreen`. O manifesto de Activities é gerado pela engine. Declare permissões em `permissions` no cadastro do projeto.

Chame `build_apk` com `{"project":"anotacoes"}`. Passe o `buildId` dessa resposta a `sign_apk` com o mesmo projeto. O resultado aponta para o APK assinado.

### Chaves

O modo padrão `debug` cria uma keystore separada por projeto com `keytool`, salva na pasta ignorada `.sketchware-build/`. Preserve essa chave para atualizar a mesma instalação no Android. No modo `release`, configure no ambiente do processo MCP:

- `SW_RELEASE_KEYSTORE` — caminho da sua keystore.
- `SW_RELEASE_ALIAS` — alias.
- `SW_RELEASE_STORE_PASSWORD` — senha da keystore.
- `SW_RELEASE_KEY_PASSWORD` — senha da chave, quando diferente.

Chame `sign_apk` com `mode: "release"`. Evite guardar os valores secretos no JSON do cliente ou no Git. A verificação executa `apksigner verify --verbose --print-certs`. A keystore original do Sketchware e suas chaves de teste ficam fora deste pacote.

## Cobertura

O pipeline portátil validado reaproveita AAPT2 e a plataforma Android do APK de entrada. O restante da engine é uma implementação independente. Java/XML completos ampliam a cobertura além do catálogo visual; o build lida com Java e recursos nativos da plataforma. Projetos SWB, AAB, Kotlin, AndroidX/Firebase e dependências Gradle externas ficam fora do pipeline direto. Veja [REVERSE_ENGINEERING.md](REVERSE_ENGINEERING.md).

## Studio 2.0 (experimental)

`studio_catalog` lists starter engines and asset sources. `apply_studio_template` replaces MainActivity explicitly: `modern_app`, `canvas2d` (touch collection demo), `gles3d` (rotating mesh demo). These are lightweight native starters, not complete general-purpose engines. Existing build and signing tools remain unchanged. The local studio-quality skill guides UI and game QA. Run `sh scripts/install-studio-skills.sh` to retrieve the upstream MIT game studio for review. No remote skills or assets are bundled. Asset links are discovery sources, not automatic download integrations.

## v3.0 experimental

- `build_apk` reuses a verified unsigned APK when source, metadata and toolchain fingerprints match. This is whole-build caching, not incremental compilation. Changing inputs triggers a full build.
- `generate_world`: deterministic tilemap data, with a clear path from spawn to exit. Integrate the JSON into your game renderer yourself.
- `search_assets`: live Poly Haven catalog search (requires network); no automatic downloads.
- `analyze_crash`: extracts relevant log lines, not automatic repair.
- Existing Java Android, Canvas and GLES2 starters remain available. No new external native dependencies.
- External skills installer remains opt-in and requires review before integration.

Validation: five isolated Node tests and syntax checks. Full MCP integration, Android APK build, network asset search and device FPS were not validated in the development environment.

## Sketchware-first / Auto Engine (experimental)

Default: use the existing lightweight Android build pipeline. To import AAPT2 and android.jar from your own compatible Sketchware Pro APK on Termux, run:

```sh
pkg install unzip coreutils
bash scripts/import-sketchware.sh /path/to/app-release.apk
```

The importer validates AAPT2 execution before installing it into the local toolchain. The APK is not redistributed. Use only components you have permission to use. Existing Java/D8/signing tools are still required. Set SW_ENGINE_MODE=auto to prefer the system SDK AAPT2 instead of the imported one; this does not install external engines. The AI should choose available templates based on project needs. Godot, LibGDX and native NDK integration are future work, not supported build backends yet. APK assets/libs/libs.zip and dexs.zip were observed but are not automatically linked because compatibility and licensing need verification.

## v4.0.0-beta.1
New MCP tools: `select_engine` and `apply_auto_engine`. Default Sketchware-compatible native Android pipeline; auto mode selects app, Canvas 2D or OpenGL ES starter. External engines are not integrated yet. Run `npm ci && npm test` and `doctor` before building. No device benchmark has been verified.
