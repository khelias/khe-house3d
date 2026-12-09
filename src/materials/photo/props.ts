// Foto's models in place of the yard things' and plants' shapes (v1 house3d/scene/photo.js MODELS,
// house3d/assets/*.glb from scripts/house3d-models.sh). Each part is a glTF material: in its own
// photographed colours, or tinted in a role's colour with its map's mean linear colour divided out, or
// plain in a role's colour (drawn then by that role's class material, so it adds no material); cut parts
// are leaves and needles cut out by alpha. A part's maps are <kind>-<part>.ktx2 and -normal.ktx2.
import { Box3, BufferAttribute, BufferGeometry, Color, DoubleSide, type Mesh, type Object3D, type Texture } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshStandardNodeMaterial } from 'three/webgpu';
import { normalMap, texture, vec3, vec4 } from 'three/tsl';
import type { Finish, MaterialRole } from '../../compiler/index.js';
import { litClassOf } from '../classes.js';
import { roleColor, sheenOf } from '../finishes.js';
import type { Fade, PropModel, PropPart } from '../theme.js';

export interface ModelPart {
  /** Plain in this role's colour, no map. */
  surface?: MaterialRole;
  map?: boolean;
  normal?: boolean;
  cut?: boolean;
  /** Drawn by the card class in this role's layer of the card array instead of by a material of its own (the part's map is one of the array's layers, it has no normal map). */
  card?: MaterialRole;
  /** The role whose colour the map is multiplied into, its mean divided out. */
  tint?: MaterialRole;
  mean?: readonly [number, number, number];
}

export const MODELS: Readonly<Record<string, Readonly<Record<string, ModelPart>>>> = {
  bin: { body: { surface: 'anthracite' }, trim: { surface: 'shell' } },
  mailbox: { box: { surface: 'anthracite' }, post: { surface: 'fence' } },
  'lamp-post': { metal: { surface: 'anthracite' } },
  thuja: { core: { surface: 'hedge' }, needles: { map: true, cut: true, card: 'needleCard', tint: 'hedge', mean: [0.0099, 0.0089, 0.0026] } },
  'garden-table': {
    table: { map: true, normal: true, tint: 'timber', mean: [0.2867, 0.1445, 0.0771] },
    chair: { map: true, normal: true, tint: 'timber', mean: [0.2881, 0.1319, 0.0609] },
  },
  pot: { pot: { map: true, normal: true }, leaves: { map: true, normal: true, cut: true } },
  plant: { pot: { map: true, normal: true }, leaves: { map: true, normal: true, cut: true } },
  'plant-bloom': { vase: { map: true, normal: true }, flowers: { map: true, normal: true, cut: true } },
  fern: { fronds: { map: true, cut: true, card: 'frondCard' } },
};
export const PROP_KINDS: readonly string[] = Object.keys(MODELS);

export const modelFile = (kind: string): string => `${kind}.glb`;
export const mapFile = (kind: string, part: string, suffix = ''): string => `${kind}-${part}${suffix}.ktx2`;

/** The maps of the kinds' parts: colour maps, normal maps on the high tier only. */
export function modelMapFiles(kinds: readonly string[], high: boolean): string[] {
  return kinds.flatMap((k) => Object.entries(MODELS[k] ?? {}).flatMap(([name, p]) => [p.map && mapFile(k, name), high && p.normal && mapFile(k, name, '-normal')]))
    .filter((f): f is string => typeof f === 'string');
}

/** The kinds drawn as models: the model in, and every part's colour map (v1 `whole`), a card part's being in the card array (`cards`). */
export function wholeKinds(models: Readonly<Record<string, PropModel>>, textures: Readonly<Record<string, Texture>>, cards = false): string[] {
  return Object.keys(models).filter((k) => MODELS[k] && Object.entries(MODELS[k]).every(([name, p]) => !p.map || (p.card ? cards : textures[mapFile(k, name)])));
}

/** A float copy of a (quantized) mesh's position, normal and uv, its world matrix baked in. */
function floatCopy(mesh: Mesh): BufferGeometry {
  const src = mesh.geometry, g = new BufferGeometry();
  for (const name of ['position', 'normal', 'uv']) {
    const a = src.getAttribute(name);
    if (!a) continue;
    const out = new Float32Array(a.count * a.itemSize);
    for (let i = 0; i < a.count; i++) for (let c = 0; c < a.itemSize; c++) out[i * a.itemSize + c] = a.getComponent(i, c);
    g.setAttribute(name, new BufferAttribute(out, a.itemSize));
  }
  if (src.index) g.setIndex(new BufferAttribute(Uint32Array.from(src.index.array), 1));
  return g.applyMatrix4(mesh.matrixWorld);
}

/** A loaded glTF scene as a prop model: one geometry per part (glTF material), the plain parts in their role. */
export function propModel(kind: string, scene: Object3D): PropModel {
  scene.updateMatrixWorld(true);
  const byPart = new Map<string, BufferGeometry[]>();
  scene.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    const name = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material)?.name ?? '';
    if (!byPart.has(name)) byPart.set(name, []);
    byPart.get(name)!.push(floatCopy(mesh));
  });
  const box = new Box3(), parts: PropPart[] = [];
  for (const [name, geos] of byPart) {
    const geometry = geos.length === 1 ? geos[0]! : mergeGeometries(geos);
    if (geos.length > 1) geos.forEach((g) => g.dispose());
    geometry.computeBoundingBox();
    box.union(geometry.boundingBox!);
    const role = MODELS[kind]?.[name]?.surface ?? MODELS[kind]?.[name]?.card;
    parts.push({ name, geometry, ...(role && { role }) });
  }
  return { parts, box };
}

/** The models from `.glb` bytes by kind (GLTFLoader.parse: no textures in them, only KHR_mesh_quantization); one that fails is left out. */
export async function parseModels(glb: Readonly<Record<string, ArrayBuffer>>): Promise<Record<string, PropModel>> {
  const loader = new GLTFLoader(), out: Record<string, PropModel> = {};
  await Promise.all(Object.entries(glb).map(async ([kind, data]) => {
    try {
      out[kind] = propModel(kind, (await loader.parseAsync(data, '')).scene);
    } catch {
      // a model that does not parse leaves its kind's shapes
    }
  }));
  return out;
}

const gainOf = (mean: readonly number[]): Color => new Color(1 / mean[0]!, 1 / mean[1]!, 1 / mean[2]!);

/**
 * A model part's material (v1 modelMaterial): the colour map times the tint's colour over its mean (or
 * the map's own colour), the normal map when given, cut parts by alpha on both sides; without its map,
 * plain in the tint's colour. It reads the band's fade, opaque at rest like the lit classes.
 */
export function modelMaterial(p: ModelPart, finish: Finish, fade: Fade, map?: Texture, normal?: Texture): MeshStandardNodeMaterial {
  const sheen = p.tint ? sheenOf(litClassOf(p.tint, finish), finish) : { roughness: 0.8, metalness: 0 };
  const m = new MeshStandardNodeMaterial(sheen), c = p.tint ? roleColor(p.tint, finish) : new Color(1, 1, 1);
  if (map) {
    if (p.tint && p.mean) c.multiply(gainOf(p.mean));
    const t = texture(map);
    m.colorNode = vec4(t.rgb.mul(vec3(c.r, c.g, c.b)), p.cut ? t.a : 1);
    if (normal) m.normalNode = normalMap(texture(normal));
    if (p.cut) {
      m.alphaTest = 0.5;
      m.alphaToCoverage = true;
      m.side = DoubleSide;
    }
  } else {
    m.color.copy(c);
  }
  m.opacityNode = fade;
  return m;
}
