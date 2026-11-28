import { join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { parseArgs } from 'node:util';
import { serverRoot } from '../src/toolchain.js';

const { values } = parseArgs({ options: {
  workspace: { type: 'string' },
  client: { type: 'string', default: 'claude' },
} });
const common = {
  command: process.execPath,
  args: [join(serverRoot, 'src', 'server.js'), '--workspace',
    resolve(values.workspace || join(homedir(), 'sketchware-projects'))],
};
let server;
switch (values.client) {
  case 'claude': server = { type: 'stdio', ...common }; break;
  case 'gemini': server = { ...common, timeout: 600_000 }; break;
  case 'cursor': server = common; break;
  default: throw new Error('Cliente suportado: claude, gemini ou cursor');
}
console.log(JSON.stringify({ mcpServers: { sketchware: server } }, null, 2));
