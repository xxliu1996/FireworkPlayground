// 从 Poly Haven（CC0）下载素材并压成 webp。需要本机有 cwebp。用法：node tools/fetch-assets.mjs
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, writeFile, rm } from 'node:fs/promises';
import { promisify } from 'node:util';
import { tmpdir } from 'node:os';
import path from 'node:path';
const run = promisify(execFile), tmp = await mkdtemp(path.join(tmpdir(), 'ph-'));
const TEX = { snow: 'snow_02', brick: 'brick_wall_08', plaster: 'grey_plaster_02', wood: 'wood_planks_grey', bark: 'bark_willow' };
const MODELS = ['wooden_broom', 'wooden_bucket_01', 'wicker_basket_02', 'wooden_stool_01', 'painted_wooden_bench'];
const get = async (u) => { const r = await fetch(u, { headers: { 'User-Agent': 'asset-fetcher/1.0' } }); if (!r.ok) throw new Error(`${r.status} ${u}`); return Buffer.from(await r.arrayBuffer()); };
const files = async (n) => JSON.parse(await get(`https://api.polyhaven.com/files/${n}`));
let k = 0;
async function webp(url, out, size, q) {
  const f = path.join(tmp, `${k++}${path.extname(url)}`);
  await writeFile(f, await get(url));
  await run('cwebp', ['-quiet', '-q', String(q), '-resize', String(size), String(size), f, '-o', out]);
}
await Promise.all([
  ...Object.entries(TEX).map(async ([name, id]) => {
    const f = await files(id);
    await Promise.all([['Diffuse', 'col', 78], ['nor_gl', 'nor', 84], ['arm', 'arm', 76]].map(([key, s, q]) =>
      webp(f[key]['1k'].jpg.url, `public/assets/tex/${name}_${s}.webp`, 1024, q)));
  }),
  ...MODELS.map(async (id) => {
    const g = (await files(id)).gltf['1k'].gltf, dir = `public/assets/models/${id}`;
    await mkdir(dir, { recursive: true });
    const json = JSON.parse(await get(g.url));
    await Promise.all(Object.entries(g.include).map(async ([rel, v]) => {
      if (rel.endsWith('.bin')) return writeFile(`${dir}/${path.basename(rel)}`, await get(v.url));
      await webp(v.url, `${dir}/${path.basename(rel).replace(/\.\w+$/, '.webp')}`, 512, 80);
    }));
    for (const b of json.buffers) b.uri = path.basename(b.uri);
    for (const i of json.images ?? []) { i.uri = path.basename(i.uri).replace(/\.\w+$/, '.webp'); i.mimeType = 'image/webp'; }
    await writeFile(`${dir}/model.gltf`, JSON.stringify(json));
  }),
]);
await rm(tmp, { recursive: true });
