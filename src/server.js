import { selectEngine } from './engine.js';
import { world, polyAssets } from './fast.js';
import { engines, sources, starter } from './studio.js';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { realpath } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { build, buildIdPattern, sign } from './build.js';
import { Projects, projectOptions } from './projects.js';
import { actions, designSchema, projectId, resourceId, screenId, styles, viewSchema } from './screens.js';
import { prepareDirectory } from './common.js';
import { discover } from './toolchain.js';

const { values } = parseArgs({ options: { workspace: { type: 'string' } } });
const requested = resolve(values.workspace || process.env.SW_WORKSPACE || join(homedir(), 'sketchware-projects'));
await prepareDirectory(requested);
const workspace = await realpath(requested);
const projects = new Projects(workspace);
const server = new McpServer({ name: 'sketchware-engine-mcp', version: '4.0.0-beta.1' });

function define(name, description, schema, handler, readOnlyHint = false) {
  server.registerTool(name, { description, inputSchema: schema, annotations: { readOnlyHint } },
    async (args, extra) => {
      try {
        const result = await handler(args, extra.signal);
        return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
      } catch (error) {
        return { isError: true, content: [{ type: 'text', text: error.message }] };
      }
    });
}

define('doctor', 'Check locally available Android compiler, dexer, signer and workspace.',
  z.strictObject({}), async () => {
    const tools = await discover();
    return {
      workspace, buildReady: !tools.buildMissing.length, missing: tools.buildMissing,
      aapt2: tools.aapt2, androidJar: tools.platform, javaCompiler: tools.javaCompiler,
      dexer: tools.dexCompiler, signingReady: Boolean(tools.signer), automaticDebugKey: Boolean(tools.keytool),
      signer: tools.signer, zipalign: tools.zipalign || 'built-in', adb: tools.adb,
    };
  }, true);
define('catalog', 'Return schemas for visual widgets and native logic blocks.',
  z.strictObject({}), async () => ({
    widgets: z.toJSONSchema(viewSchema),
    viewPropertiesByType: Object.fromEntries(Object.entries(styles).map(([kind, fields]) => [kind, Object.keys(fields)])),
    blocks: z.toJSONSchema(actions),
    commonViewProperties: ['id', 'parent', 'kind', 'width', 'height', 'background'],
  }), true);
define('create_android_project', 'Create a Git-ready Java Android project with a functional MainActivity.',
  z.strictObject(projectOptions), args => projects.create(args));
define('get_android_project', 'Read project metadata and paths of registered screens.',
  z.strictObject({ project: projectId }), ({ project }) =>
    projects.use(project, async (directory, meta) => ({ directory, ...meta })), true);
define('add_screen_or_logic', 'Create or replace one Activity and its layout. Supply either a visual design or complete Java and XML.',
  z.strictObject({ project: projectId, screen: screenId, design: designSchema.optional(),
    source: z.strictObject({ java: z.string().min(1).max(500_000),
      layout: z.string().min(1).max(500_000) }).optional(),
  }).refine(args => Boolean(args.design) !== Boolean(args.source), 'Informe design ou source'), args => projects.edit(args));
define('put_android_asset', 'Write a PNG drawable or general APK asset using standard Base64.',
  z.strictObject({ project: projectId, name: resourceId, kind: z.enum(['png', 'asset']),
    base64: z.string().max(8 * 1024 * 1024) }), args => projects.putAsset(args));
define('build_apk', 'Compile resources with AAPT2, Java with ECJ/javac, and DEX with D8/DX. Return an unsigned APK and buildId.',
  z.strictObject({ project: projectId }), ({ project }, signal) => build(projects, project, signal));
define('sign_apk', 'Sign a recorded build with apksigner, verify it, and return a separate signed APK.',
  z.strictObject({ project: projectId, buildId: z.string().regex(buildIdPattern),
    mode: z.enum(['debug', 'release']).optional() }), (args, signal) => sign(projects, args, signal));

define('studio_catalog', 'List native starter engines and free asset discovery sources.', z.strictObject({}), async()=>({engines,sources}), true);
define('apply_studio_template', 'Replace MainActivity with a native app, 2D or 3D starter. Existing MainActivity is overwritten.', z.strictObject({project:projectId, engine:z.enum(['canvas2d','gles3d','modern_app']), title:z.string().min(1).max(100)}), async ({project,engine,title})=>{const pkg=await projects.use(project,async (_,meta)=>meta.packageName);return projects.edit({project,screen:'MainActivity',source:starter(pkg,engine,title)});});
define('generate_world','Generate deterministic tilemap JSON with a guaranteed path from spawn to exit.',z.strictObject({seed:z.number().int(),width:z.number().int().min(5).max(128),height:z.number().int().min(5).max(128)}),async ({seed,width,height})=>world(seed,width,height),true);
define('search_assets','Search free CC0 Poly Haven assets by type and keyword.',z.strictObject({type:z.enum(['models','textures','hdris']),query:z.string().max(100)}),(args,signal)=>polyAssets(args.type,args.query,signal),true);
define('analyze_crash','Extract likely Android crash evidence from supplied logcat text.',z.strictObject({log:z.string().max(500000)}),async ({log})=>({evidence:log.split(/\r?\n/).filter(x=>/FATAL EXCEPTION|Caused by:|AndroidRuntime|ANR in|OutOfMemoryError/.test(x)).slice(0,80)}),true);
define('select_engine','Select an available engine; defaults to Sketchware-compatible Android builds.',z.strictObject({mode:z.enum(['sketchware','auto']).optional(),kind:z.enum(['app','2d','3d']),preferred:z.enum(['modern_app','canvas2d','gles3d']).optional(),complexity:z.enum(['simple','advanced']).optional()}),async args=>selectEngine(args),true);
define('apply_auto_engine','Choose and apply a native starter to MainActivity (overwrites existing screen).',z.strictObject({project:projectId,kind:z.enum(['app','2d','3d']),mode:z.enum(['sketchware','auto']).optional(),preferred:z.enum(['modern_app','canvas2d','gles3d']).optional(),title:z.string().min(1).max(100)}),async ({project,title,...options})=>{const plan=selectEngine(options);const pkg=await projects.use(project,async (_,meta)=>meta.packageName);const result=await projects.edit({project,screen:'MainActivity',source:starter(pkg,plan.engine,title)});return {plan,result};});
await server.connect(new StdioServerTransport());
