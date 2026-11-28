# Componentes de terceiros

- O servidor usa [MCP TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk), Zod, fflate e proper-lockfile. Versões e hashes npm estão em package-lock.json.
- AAPT2 e android.jar são extraídos do APK fornecido. Os hashes das quatro arquiteturas e da plataforma aparecem no script de preparação.
- Os compiladores [ECJ](https://www.eclipse.org/jdt/) e [R8/D8](https://r8.googlesource.com/r8/) e o [Android SDK Build Tools](https://developer.android.com/tools/releases/build-tools) fornecem as ferramentas de compilação e assinatura. Os respectivos artefatos são identificados por hash.
- A distribuição inclui [Node.js](https://nodejs.org/) e [Eclipse Temurin](https://adoptium.net/). Avisos acompanham os runtimes.
- Para publicar apenas o projeto no GitHub, use o pacote de fontes. Consulte os termos aplicáveis aos componentes de terceiros antes de redistribuir binários.
