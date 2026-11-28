import { zipSync } from 'fflate';

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;

function readDirectory(buffer) {
  const end = buffer.length - 22;
  if (end < 0 || buffer.readUInt32LE(end) !== EOCD || buffer.readUInt16LE(end + 20) !== 0) {
    throw new Error('ZIP inválido ou com comentário externo');
  }
  const count = buffer.readUInt16LE(end + 10);
  const start = buffer.readUInt32LE(end + 16);
  const bytes = buffer.readUInt32LE(end + 12);
  if (buffer.readUInt32LE(end + 4) !== 0 || count !== buffer.readUInt16LE(end + 8)
    || count === 0xffff || start + bytes !== end) {
    throw new Error('ZIP dividido, ZIP64 ou diretório central inválido');
  }
  const entries = [];
  let offset = start;
  for (let i = 0; i < count; i++) {
    if (offset + 46 > end || buffer.readUInt32LE(offset) !== CENTRAL) {
      throw new Error('Entrada inválida no diretório central');
    }
    const nameLength = buffer.readUInt16LE(offset + 28);
    const next = offset + 46 + nameLength + buffer.readUInt16LE(offset + 30) + buffer.readUInt16LE(offset + 32);
    const local = buffer.readUInt32LE(offset + 42);
    if (next > end || local + 30 > start || buffer.readUInt32LE(local) !== LOCAL) {
      throw new Error('Cabeçalho ZIP inválido');
    }
    const payload = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
    if (payload + buffer.readUInt32LE(offset + 20) > start) throw new Error('Entrada ZIP truncada');
    entries.push({
      name: buffer.toString('utf8', offset + 46, offset + 46 + nameLength),
      local, payload, central: offset, method: buffer.readUInt16LE(offset + 10),
    });
    offset = next;
  }
  if (offset !== end || new Set(entries.map(item => item.name)).size !== entries.length) {
    throw new Error('Diretório ZIP duplicado ou inconsistente');
  }
  return { start, end, entries };
}

export function assertAlignment(buffer) {
  const { entries } = readDirectory(buffer);
  for (const entry of entries) {
    if (entry.method === 0 && !entry.name.endsWith('/') && entry.payload % 4 !== 0) {
      throw new Error(`Entrada armazenada desalinhada: ${entry.name}`);
    }
  }
  const table = entries.find(entry => entry.name === 'resources.arsc');
  if (!table || table.method !== 0) throw new Error('Tabela resources.arsc ausente ou comprimida');
  for (const required of ['AndroidManifest.xml', 'classes.dex']) {
    if (!entries.some(entry => entry.name === required)) throw new Error(`APK sem ${required}`);
  }
}

export function addDex(resourceApk, dexFiles) {
  const names = Object.keys(dexFiles);
  if (!names.includes('classes.dex') || names.some(name => !/^classes(?:[2-9]|[1-9][0-9]+)?\.dex$/.test(name))) {
    throw new Error('D8 não produziu uma coleção DEX válida');
  }
  for (const [name, bytes] of Object.entries(dexFiles)) {
    if (bytes.subarray(0, 4).toString() !== 'dex\n') throw new Error(`Cabeçalho DEX inválido: ${name}`);
  }
  const dexZip = Buffer.from(zipSync(dexFiles, { level: 6 }));
  const original = readDirectory(resourceApk);
  const dex = readDirectory(dexZip);
  if (original.entries.some(entry => names.includes(entry.name))) throw new Error('APK de recursos já contém DEX');
  const count = original.entries.length + dex.entries.length;
  const newStart = original.start + dex.start;
  if (count >= 0xffff || newStart >= 0xffffffff) throw new Error('APK excede o limite ZIP32');
  const dexDirectory = Buffer.from(dexZip.subarray(dex.start, dex.end));
  for (const entry of dex.entries) {
    dexDirectory.writeUInt32LE(entry.local + original.start, entry.central - dex.start + 42);
  }
  const originalDirectory = resourceApk.subarray(original.start, original.end);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(EOCD, 0);
  end.writeUInt16LE(count, 8);
  end.writeUInt16LE(count, 10);
  end.writeUInt32LE(originalDirectory.length + dexDirectory.length, 12);
  end.writeUInt32LE(newStart, 16);
  return Buffer.concat([
    resourceApk.subarray(0, original.start), dexZip.subarray(0, dex.start),
    originalDirectory, dexDirectory, end,
  ]);
}

export function alignApk(buffer) {
  const { start, end, entries } = readDirectory(buffer);
  const directory = Buffer.from(buffer.subarray(start, end));
  const chunks = [];
  let added = 0;
  let cursor = 0;
  for (const entry of entries.toSorted((a, b) => a.local - b.local)) {
    if (entry.local < cursor) throw new Error('Entradas locais sobrepostas no APK');
    directory.writeUInt32LE(entry.local + added, entry.central - start + 42);
    if (entry.method !== 0 || entry.name.endsWith('/') || (entry.payload + added) % 4 === 0) continue;
    const fixed = Buffer.from(buffer.subarray(entry.local, entry.local + 30));
    const extra = Buffer.alloc(6 + ((4 - (entry.payload + added + 6) % 4) % 4));
    const extraSize = fixed.readUInt16LE(28) + extra.length;
    if (extraSize > 0xffff) throw new Error('Entrada ZIP excedeu o limite de alinhamento');
    fixed.writeUInt16LE(extraSize, 28);
    extra.writeUInt16LE(0xd935, 0);
    extra.writeUInt16LE(extra.length - 4, 2);
    extra.writeUInt16LE(4, 4);
    chunks.push(buffer.subarray(cursor, entry.local), fixed,
      buffer.subarray(entry.local + 30, entry.payload), extra);
    cursor = entry.payload;
    added += extra.length;
  }
  if (start + added >= 0xffffffff) throw new Error('APK alinhado excede ZIP32');
  const trail = Buffer.from(buffer.subarray(end));
  trail.writeUInt32LE(start + added, 16);
  return Buffer.concat([...chunks, buffer.subarray(cursor, start), directory, trail]);
}
