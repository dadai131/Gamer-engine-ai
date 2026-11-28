# Motor observado e implementação no terminal

APK analisado: Sketchware Pro v7.0.0, versionCode 150, pacote `pro.sketchware`.
SHA-256: `444c9e2383efb813e1a267a3908ab31d4a5da17f1e6e2fcd602480550ff01bd3`.

A inspeção usou JADX 1.5.3, Apktool 2.11.1, leitura de ZIP e strings DEX. O APK original é um app Android com uma estrutura interna de arquivos e um template de exportação separado. Em `assets/template.zip`, os caminhos `settings.gradle`, `build.gradle` e `app/build.gradle` representam o projeto exportado. O template contém configurações antigas, incluindo compileSdk 25 no módulo. O gerador usa a mesma topologia de projeto e atualiza a configuração Gradle para projetos atuais.

| Evidência no original | Implementação Node.js |
| --- | --- |
| `ProjectFileBean` liga arquivos de tela, nomes Java e XML | Activity e layout gerados por tela, registro no manifesto |
| `ViewBean` guarda ID, pai, ordem e layout | Árvore de widgets validada por ID e por tipo de pai |
| `BlockBean` guarda opcode, parâmetros, sucessor e subpilhas | Catálogo declarativo de ações e geração Java; Java completo como segunda entrada |
| `ComponentBean` inclui SharedPreferences e outros componentes Android | Blocos de persistência SharedPreferences, Intent, diálogos e uso de APIs nativas pelo código-fonte |
| `ProjectBuilder.compileResources` chama `ResourceCompiler` | AAPT2 compile e link com binário original por ABI |
| `ProjectBuilder.compileJavaCode` chama o Eclipse Compiler | ECJ 3.38.0 no modo standalone; javac como alternativa |
| `ProjectBuilder` seleciona D8 ou DX | D8 do R8 8.3.8, com detecção de D8/DX do SDK |
| Empacotamento de APK e `runZipalign` | APK de recursos unido ao DEX, alinhamento explícito antes da assinatura |
| `signDebugApk` usa `TestkeySignBridge` | apksigner 35.0.0 real, chave local automática ou keystore de produção, verificação v2 |

Os mesmos bytes de AAPT2 e android.jar podem ser extraídos do APK e validados pelo bootstrap. A implementação reaproveita o desenho do fluxo. O motor de edição e as ferramentas Java do host têm implementações ou distribuições próprias. Os projetos gerados seguem a estrutura de exportação Gradle. Não há equivalência com o formato interno SWB ou com o catálogo completo do aplicativo.

## Reproduzir

```sh
unzip -l app-release.apk
unzip -p app-release.apk assets/template.zip > template.zip
unzip -l template.zip
java -jar apktool_2.11.1.jar d -s app-release.apk -o decoded
jadx --single-class a.a.a.ProjectBuilder --single-class-output ProjectBuilder.java app-release.apk
jadx --single-class com.besome.sketch.beans.ProjectFileBean --single-class-output ProjectFileBean.java app-release.apk
jadx --single-class com.besome.sketch.beans.ViewBean --single-class-output ViewBean.java app-release.apk
jadx --single-class com.besome.sketch.beans.BlockBean --single-class-output BlockBean.java app-release.apk
jadx --single-class com.besome.sketch.beans.ComponentBean --single-class-output ComponentBean.java app-release.apk
```
