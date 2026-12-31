import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const SETS = ['snow', 'brick', 'plaster', 'wood', 'bark'] as const;
export type SetName = (typeof SETS)[number];
export interface Assets {
  sets: Record<SetName, { map: THREE.Texture; normalMap: THREE.Texture; arm: THREE.Texture }>;
  models: Record<string, THREE.Object3D>;
}
const MODELS = ['wooden_broom', 'wooden_bucket_01', 'wicker_basket_02', 'wooden_stool_01', 'painted_wooden_bench'];

export async function loadAssets(progress: (f: number) => void): Promise<Assets> {
  const total = SETS.length * 3 + MODELS.length;
  let done = 0;
  const tick = <T>(p: Promise<T>) => p.then((v) => { progress(++done / total); return v; });
  const tl = new THREE.TextureLoader(), gl = new GLTFLoader(), sets = {} as Assets['sets'], models: Assets['models'] = {};
  const tex = async (n: string, srgb = false) => {
    const t = await tick(tl.loadAsync(`./assets/tex/${n}.webp`));
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  await Promise.all([
    ...SETS.map(async (n) => {
      const [map, normalMap, arm] = await Promise.all([tex(`${n}_col`, true), tex(`${n}_nor`), tex(`${n}_arm`)]);
      sets[n] = { map, normalMap, arm };
    }),
    // 道具只是点缀，加载失败也能玩
    ...MODELS.map(async (n) => {
      try { models[n] = (await tick(gl.loadAsync(`./assets/models/${n}/model.gltf`))).scene; } catch { progress(++done / total); }
    }),
  ]);
  return { sets, models };
}
