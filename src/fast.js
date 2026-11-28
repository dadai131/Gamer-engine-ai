import {createHash} from 'node:crypto';
import {readdir,lstat,readFile} from 'node:fs/promises';
import {join} from 'node:path';
export async function fingerprint(root, settings={}) {
 const h=createHash('sha256'); h.update(JSON.stringify(settings));
 async function visit(dir,prefix='') {for(const name of (await readdir(dir)).sort()) {const p=join(dir,name), key=prefix+name, s=await lstat(p); if(s.isSymbolicLink()) throw Error('Symlink: '+key); if(s.isDirectory()) await visit(p,key+'/'); else if(s.isFile()){h.update(JSON.stringify([key,s.size]));h.update(await readFile(p));}}}
 await visit(root);return h.digest('hex');
}
export function world(seed,width,height){let s=seed>>>0;const rnd=()=>{s=(Math.imul(s,1664525)+1013904223)>>>0;return s/4294967296};const tiles=[];for(let y=0;y<height;y++){const row=[];for(let x=0;x<width;x++)row.push(x===0||y===0||x===width-1||y===height-1?2:rnd()<.12?2:rnd()<.15?1:0);tiles.push(row);}for(let x=1;x<width-1;x++)tiles[1][x]=0;for(let y=1;y<height-1;y++)tiles[y][width-2]=0;return {seed,width,height,spawn:[1,1],exit:[width-2,height-2],legend:['grass','sand','wall'],tiles};}
export async function polyAssets(type,query,signal){const r=await fetch('https://api.polyhaven.com/assets?t='+encodeURIComponent(type),{signal:AbortSignal.any([AbortSignal.timeout(15000),...(signal?[signal]:[])])});if(!r.ok)throw Error('Poly Haven HTTP '+r.status);const data=await r.json();return Object.entries(data).filter(([id,v])=>JSON.stringify([id,v.name,v.tags,v.categories]).toLowerCase().includes(query.toLowerCase())).slice(0,30).map(([id,v])=>({id,name:v.name,license:'CC0',page:'https://polyhaven.com/a/'+encodeURIComponent(id)}));}
