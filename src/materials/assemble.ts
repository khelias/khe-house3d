// A compiled scene dressed by a theme: one Mesh per fill batch, one LineSegments per edge batch,
// in a Group per lift band. A band's fade is one uniform its materials read; it also rises the
// band by RISE metres as v1 does, and a theme that is opaque at rest is made `transparent` only
// while the fade is between 0 and 1. A theme that draws props gets the compiler's slots as one merged
// geometry per (group, band, kind, part, shadow flags), or per class for parts drawn in a role's class.
import { BufferAttribute, BufferGeometry, Color, Group, LineSegments, Matrix3, Matrix4, Mesh, Vector3, type Material, type Object3D } from 'three';
import { output, vec4 } from 'three/tsl';
import { NodeMaterial, type Node } from 'three/webgpu';
import { GROUND_BAND, ROLES, bandIds, inSeason, type CompiledScene, type GroupId, type MaterialRole, type Season, type Slot } from '../compiler/index.js';
import { PICK_LAYER, newFade, type Fade, type PropModel, type PropPart, type Theme } from './theme.js';

/**
 * How far the distant surfaces darken at night in the lit themes (v1 OUT_NIGHT, SUR_NIGHT). The snow beyond the lot is
 * v1's white at 0.22 by night, not 0.22 of its day colour: 0.22 over that colour's mean in linear light.
 */
export const NIGHT_FACTOR: Partial<Record<MaterialRole, number>> = { outside: 0.22, neighbour: 0.45, neighbourRoof: 0.45, road: 0.45, farSnow: 0.63 };
const ROLE_NIGHT = ROLES.map((r) => NIGHT_FACTOR[r] ?? 1);

/** How far a lift band rises as it fades out, metres (v1 house3d.js). */
export const RISE = 4.5;
/** Below this fade a band is not drawn at all (v1 house3d.js applyFade). */
const GONE = 0.01;
/** Above this fade a band is fully on and casts its shadows again. */
const FULL = 0.99;

export interface ThemeStats {
  /** Fill batches plus edge batches the theme draws. */
  drawCalls: number;
  fills: number;
  edges: number;
  /** Fill draws that cast a shadow. */
  shadowDraws: number;
  triangles: number;
  /** Distinct materials, fills and edges. */
  materials: number;
}

const trianglesOf = (g: BufferGeometry): number => (g.index ? g.index.count : g.attributes.position!.count) / 3;

/** One prop draw: the slots' parts that share a group, band, shadow flags and material. */
interface PropDraw {
  group: GroupId;
  band: number;
  cast: boolean;
  receive: boolean;
  /** The role's class for parts drawn in one, else null. */
  cls: string | null;
  kind: string;
  part: string;
  materialKey: string;
  items: { slot: Slot; model: PropModel; part: PropPart }[];
}

const WHITE = new Color(1, 1, 1);

function propDraws(compiled: CompiledScene, theme: Theme): PropDraw[] {
  if (!theme.prop) return [];
  const out = new Map<string, PropDraw>();
  for (const slot of compiled.slots) {
    const model = theme.prop(slot.kind);
    if (!model) continue;
    for (const part of model.parts) {
      const cls = part.role ? theme.compile.classOf(part.role, compiled.finish) : null;
      if (cls === null && !(theme.propMaterialKey && theme.propMaterial)) continue;
      const key = `${slot.group}|${slot.band}|${cls ?? `${slot.kind}/${part.name}`}|${slot.cast ? 1 : 0}${slot.receive ? 1 : 0}`;
      let d = out.get(key);
      if (!d) {
        const materialKey = cls !== null ? theme.materialKey(cls, slot.band, compiled.finish) : theme.propMaterialKey!(slot.kind, part.name, slot.band, compiled.finish);
        out.set(key, (d = { group: slot.group, band: slot.band, cast: slot.cast, receive: slot.receive, cls, kind: slot.kind, part: part.name, materialKey, items: [] }));
      }
      d.items.push({ slot, model, part });
    }
  }
  return [...out.values()];
}

/**
 * A prop draw's parts baked into one indexed geometry (position, normal, uv, and `color` when drawn in a
 * class): each slot's model scaled uniformly into its fit box (or kept at its size), its foot on the box's
 * floor, turned about y and stood at the slot (v1 photo.js placeModel).
 */
function bakeProps(d: PropDraw, colorOf: ((part: PropPart) => Color) | null): BufferGeometry {
  let vertices = 0, indices = 0;
  for (const { part } of d.items) {
    vertices += part.geometry.attributes.position!.count;
    indices += part.geometry.index ? part.geometry.index.count : part.geometry.attributes.position!.count;
  }
  const pos = new Float32Array(vertices * 3), nor = new Float32Array(vertices * 3), uvs = new Float32Array(vertices * 2);
  const col = colorOf ? new Float32Array(vertices * 3) : null, rol = colorOf ? new Float32Array(vertices) : null, index = new Uint32Array(indices);
  const m = new Matrix4(), n = new Matrix3(), v = new Vector3(), size = new Vector3();
  let at = 0, ix = 0;
  for (const { slot, model, part } of d.items) {
    model.box.getSize(size);
    const scale = slot.fit ? Math.min(slot.fit[0] / size.x, slot.fit[1] / size.y, slot.fit[2] / size.z) : 1;
    m.makeTranslation(0, -model.box.min.y, 0)
      .premultiply(new Matrix4().makeScale(scale, scale, scale))
      .premultiply(new Matrix4().makeRotationY(slot.turn))
      .premultiply(new Matrix4().makeTranslation(slot.at[0], slot.at[1], slot.at[2]));
    n.getNormalMatrix(m);
    const color = colorOf?.(part), g = part.geometry, p = g.attributes.position!, nr = g.attributes.normal, uv = g.attributes.uv, count = p.count;
    for (let i = 0; i < count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(m).toArray(pos, (at + i) * 3);
      if (nr) v.fromBufferAttribute(nr, i).applyMatrix3(n).normalize().toArray(nor, (at + i) * 3);
      if (uv) {
        uvs[(at + i) * 2] = uv.getX(i);
        uvs[(at + i) * 2 + 1] = uv.getY(i);
      }
      if (col) color!.toArray(col, (at + i) * 3);
    }
    // a class that tells its roles apart by this attribute (the cards' layers) reads the part's
    if (rol && part.role) rol.fill(ROLES.indexOf(part.role), at, at + count);
    if (g.index) for (let i = 0; i < g.index.count; i++) index[ix++] = at + g.index.getX(i);
    else for (let i = 0; i < count; i++) index[ix++] = at + i;
    at += count;
  }
  const out = new BufferGeometry();
  out.setAttribute('position', new BufferAttribute(pos, 3));
  out.setAttribute('normal', new BufferAttribute(nor, 3));
  out.setAttribute('uv', new BufferAttribute(uvs, 2));
  if (col) {
    out.setAttribute('color', new BufferAttribute(col, 3));
    out.setAttribute('night', new BufferAttribute(new Float32Array(vertices).fill(1), 1));
    out.setAttribute('role', new BufferAttribute(rol!, 1));
    out.setAttribute('room', new BufferAttribute(new Float32Array(vertices).fill(-1), 1));
  }
  out.setIndex(new BufferAttribute(index, 1));
  out.computeBoundingSphere();
  return out;
}

/** What a theme draws of a compiled scene (the compiler already left out what the theme's options do not draw), with every band and group on and one season's batches shown. */
export function themeStats(compiled: CompiledScene, theme: Theme, season: Season = 'summer'): ThemeStats {
  const fills = compiled.batches.filter((b) => inSeason(b, season)), edges = compiled.edges.filter((e) => inSeason(e, season)), props = propDraws(compiled, theme);
  const keys = new Set([
    ...fills.map((b) => theme.materialKey(b.class, b.band, compiled.finish)), ...edges.map((e) => theme.edgeKey(e.band)), ...props.map((d) => d.materialKey),
  ]);
  return {
    drawCalls: fills.length + props.length + edges.length,
    fills: fills.length + props.length,
    edges: edges.length,
    shadowDraws: fills.filter((b) => b.cast).length + props.filter((d) => d.cast).length,
    triangles: fills.reduce((n, b) => n + trianglesOf(b.geometry), 0) + props.reduce((n, d) => n + d.items.reduce((k, i) => k + trianglesOf(i.part.geometry), 0), 0),
    materials: keys.size,
  };
}

export interface AssembledScene {
  root: Group;
  /** Fades lift band `band` (0 gone, 1 shown) and rises it; it casts shadows only while fully on. A band the scene has not is ignored. */
  setBandFade(band: number, fade: number): void;
  setGroup(id: GroupId, on: boolean): void;
  /** Shows one season's batches (the other's are hidden, whatever a group switch says); summer when the scene is made. */
  setSeason(season: Season): void;
  /** The season shown. */
  readonly season: Season;
  /** Sets the matrix of a mover's batches (fills and edges): its geometry is in world space at rest, so the identity is where it stands; false when the scene has no such mover. */
  setMover(id: string, matrix: Matrix4): boolean;
  /** Shows or hides band `band`'s section caps of the walls cut at their storey's cut (the `cuts` group): shown while the band over the cut is lifted. */
  setCuts(band: number, on: boolean): void;
  /** The shared fade uniform of a band (the one its materials read). */
  fade(band: number): Fade;
  /**
   * Builds the fading twin of every opaque material ahead of time (the renderer compiles a material again when it turns
   * transparent): they are made transparent, compiled with `compile`, and set back, so a band's first fade costs no pipeline.
   */
  warmFades(compile: () => Promise<unknown>): Promise<void>;
  /** What is drawn now: hidden bands and groups do not count. */
  stats(): ThemeStats;
  /** Frees the scene's geometries and the materials it drew with; the theme stays usable for another scene. */
  dispose(): void;
}

/** The batch's geometry with its `color` attribute (grey shades, else 1) multiplied by each vertex's role colour and a per-vertex `night` factor; every other attribute shared. */
function tinted(src: BufferGeometry, colors: readonly Color[]): BufferGeometry {
  const g = new BufferGeometry(), count = src.attributes.position!.count;
  for (const [name, attr] of Object.entries(src.attributes)) if (name !== 'color' && name !== 'night') g.setAttribute(name, attr);
  const role = src.attributes.role!.array, shade = src.attributes.color?.array, out = new Float32Array(count * 3), night = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const r = role[i]!, c = colors[r]!;
    out[i * 3] = c.r * (shade ? shade[i * 3]! : 1);
    out[i * 3 + 1] = c.g * (shade ? shade[i * 3 + 1]! : 1);
    out[i * 3 + 2] = c.b * (shade ? shade[i * 3 + 2]! : 1);
    night[i] = ROLE_NIGHT[r]!;
  }
  g.setAttribute('color', new BufferAttribute(out, 3));
  g.setAttribute('night', new BufferAttribute(night, 1));
  return g;
}

const shown = (o: Object3D): boolean => {
  for (let p: Object3D | null = o; p; p = p.parent) if (!p.visible) return false;
  return true;
};

export function assembleScene(compiled: CompiledScene, theme: Theme): AssembledScene {
  if (theme.roomCap !== undefined && compiled.rooms > theme.roomCap) {
    throw new Error(`model has ${compiled.rooms} rooms, exceeding theme roomCap (${theme.roomCap})`);
  }
  if (theme.driverCap !== undefined && compiled.drivers.length > theme.driverCap) {
    throw new Error(`scene has ${compiled.drivers.length} glow drivers, exceeding theme driverCap (${theme.driverCap})`);
  }
  const root = new Group();
  const bandGroups = new Map<number, Group>();
  const fades = new Map<number, Fade>();
  const materials = new Map<number, Set<Material>>();
  const geometries = new Set<{ dispose(): void }>();
  const moving = new Map<string, Object3D[]>();
  const toMove = (id: string, o: Object3D): void => {
    o.matrixAutoUpdate = false;
    // the world-space geometry's bounds are where it rests, not where it is driven
    o.frustumCulled = false;
    moving.set(id, [...(moving.get(id) ?? []), o]);
  };
  const bandRoot = (band: number): Group => {
    let g = bandGroups.get(band);
    if (!g) {
      g = new Group();
      g.name = band === GROUND_BAND ? 'ground' : `band ${band}`;
      bandGroups.set(band, g);
      root.add(g);
    }
    return g;
  };
  // a season's batches hang under a wrapper of their band that setSeason switches; summer is shown at first
  let shownSeason: Season = 'summer';
  const seasonGroups = new Map<string, Group>();
  const seasonRoot = (band: number, season: Season): Group => {
    const key = `${band}|${season}`;
    let g = seasonGroups.get(key);
    if (!g) {
      g = new Group();
      g.name = season;
      g.userData = { season };
      g.visible = season === shownSeason;
      seasonGroups.set(key, g);
      bandRoot(band).add(g);
    }
    return g;
  };
  const fadeOf = (band: number): Fade => {
    let f = fades.get(band);
    if (!f) fades.set(band, (f = newFade()));
    return f;
  };
  const track = (band: number, m: Material): void => {
    if (!materials.has(band)) materials.set(band, new Set());
    materials.get(band)!.add(m);
    // three writes a material's shader once, and one that is opaque then gets an alpha of 1, which turning transparent
    // later does not undo: the fade goes on after it, so the lift needs no shader of its own
    if (theme.opaqueAtRest && band !== GROUND_BAND && m instanceof NodeMaterial && !m.userData.alwaysTransparent && !m.alphaToCoverage && m.opacityNode && !m.outputNode) m.outputNode = vec4(output.rgb, m.opacityNode as Node<'float'>);
  };
  for (const b of bandIds(compiled.bands)) bandRoot(b);
  const groupColors = new Map<GroupId, Color[]>();
  const colorsOf = (group: GroupId): Color[] => {
    let c = groupColors.get(group);
    if (!c) groupColors.set(group, (c = ROLES.map((r) => theme.roleColor!(r, compiled.finish, group))));
    return c;
  };
  for (const b of compiled.batches) {
    // a lit theme dresses a role by a vertex colour: the builders' grey shade times the role's colour
    const drawn = theme.drawn?.(b) ?? true;
    const geometry = theme.roleColor && drawn ? tinted(b.geometry, colorsOf(b.group)) : b.geometry;
    geometries.add(geometry);
    geometries.add(b.geometry);
    const m = theme.material(b.class, b.band, fadeOf(b.band), compiled.finish);
    track(b.band, m);
    const mesh = new Mesh(geometry, m);
    mesh.castShadow = b.cast;
    mesh.receiveShadow = b.receive;
    mesh.userData = { group: b.group, band: b.band, class: b.class, roles: b.roles, ranges: b.ranges, cast: b.cast, ...(b.season && { season: b.season }), ...(b.mover && { mover: b.mover }) };
    if (b.mover) toMove(b.mover, mesh);
    if (!drawn) mesh.layers.set(PICK_LAYER);
    mesh.renderOrder = theme.order?.(b) ?? 0;
    (b.season ? seasonRoot(b.band, b.season) : bandRoot(b.band)).add(mesh);
  }
  for (const d of propDraws(compiled, theme)) {
    const geometry = bakeProps(d, d.cls === null ? null : (p) => (p.role && theme.roleColor?.(p.role, compiled.finish, d.group)) || WHITE);
    geometries.add(geometry);
    const m = d.cls !== null ? theme.material(d.cls, d.band, fadeOf(d.band), compiled.finish) : theme.propMaterial!(d.kind, d.part, d.band, fadeOf(d.band), compiled.finish);
    track(d.band, m);
    const mesh = new Mesh(geometry, m);
    mesh.castShadow = d.cast;
    mesh.receiveShadow = d.receive;
    mesh.userData = { group: d.group, band: d.band, prop: d.cls ?? d.part, kinds: [...new Set(d.items.map((i) => i.slot.kind))], cast: d.cast };
    bandRoot(d.band).add(mesh);
  }
  const reordered: { mesh: Mesh; band: number; rest: number; fading: number }[] = [];
  for (const x of theme.extra?.(compiled, fadeOf) ?? []) {
    geometries.add(x.mesh.geometry);
    track(x.band, x.mesh.material as Material);
    // a tap is the compiled batches' to answer, which a `class` marks (picking.ts)
    x.mesh.userData = { group: x.group, band: x.band, ...(x.mover && { mover: x.mover }), ...(x.blocks && { class: 'extra' }) };
    if (x.mover) toMove(x.mover, x.mesh);
    if (x.fadingOrder !== undefined) reordered.push({ mesh: x.mesh, band: x.band, rest: x.mesh.renderOrder, fading: x.fadingOrder });
    bandRoot(x.band).add(x.mesh);
  }
  for (const e of compiled.edges) {
    geometries.add(e.geometry);
    const m = theme.edgeMaterial(e.band, fadeOf(e.band));
    track(e.band, m);
    const lines = new LineSegments(e.geometry, m);
    lines.userData = { group: e.group, band: e.band, ...(e.season && { season: e.season }), ...(e.mover && { mover: e.mover }) };
    if (e.mover) toMove(e.mover, lines);
    (e.season ? seasonRoot(e.band, e.season) : bandRoot(e.band)).add(lines);
  }
  return {
    root,
    setBandFade(band, fade) {
      const g = bandGroups.get(band);
      if (!g || band === GROUND_BAND) return;
      const f = Math.min(1, Math.max(0, fade));
      fadeOf(band).value = f;
      g.position.y = (1 - f) * RISE;
      g.visible = f > GONE;
      for (const r of reordered) if (r.band === band) r.mesh.renderOrder = f < 1 ? r.fading : r.rest;
      // the shadow pass ignores opacity: a band casts only while it is fully on (v1 house3d.js)
      const casts = f > FULL;
      g.traverse((o) => {
        if (o instanceof Mesh && o.userData.cast !== undefined) o.castShadow = casts && (o.userData.cast as boolean);
      });
      if (theme.opaqueAtRest) for (const m of materials.get(band) ?? []) if (!m.userData.alwaysTransparent) m.transparent = f > 0 && f < 1;
    },
    setMover(id, matrix) {
      const list = moving.get(id);
      if (!list) return false;
      for (const o of list) {
        o.matrix.copy(matrix);
        o.matrixWorldNeedsUpdate = true;
      }
      return true;
    },
    setCuts(band, on) {
      root.traverse((o) => {
        if (o.userData.group === 'cuts' && o.userData.band === band) o.visible = on;
      });
    },
    fade: fadeOf,
    setGroup(id, on) {
      root.traverse((o) => {
        if (o.userData.group === id) o.visible = on;
      });
    },
    setSeason(season) {
      shownSeason = season;
      seasonGroups.forEach((g) => { g.visible = g.userData.season === season; });
    },
    get season() {
      return shownSeason;
    },
    async warmFades(compile) {
      const flipping = [...materials].flatMap(([band, set]) => [...set].map((m) => [band, m] as const)).filter(([band, m]) => band !== GROUND_BAND && !m.userData.alwaysTransparent && !m.transparent);
      flipping.forEach(([, m]) => { m.transparent = true; });
      try {
        await compile();
      } finally {
        // back to what each band's fade says now, which a setBandFade during the compile may have changed
        flipping.forEach(([band, m]) => { const f = fades.get(band)?.value ?? 1; m.transparent = f > 0 && f < 1; });
      }
    },
    stats() {
      const drawn: (Mesh | LineSegments)[] = [];
      root.traverse((o) => {
        if ((o instanceof Mesh || o instanceof LineSegments) && o.layers.isEnabled(0) && shown(o)) drawn.push(o);
      });
      const fills = drawn.filter((o): o is Mesh => o instanceof Mesh);
      return {
        drawCalls: drawn.length,
        fills: fills.length,
        edges: drawn.length - fills.length,
        shadowDraws: fills.filter((o) => o.castShadow).length,
        triangles: fills.reduce((n, o) => n + trianglesOf(o.geometry), 0),
        materials: new Set(drawn.map((o) => o.material)).size,
      };
    },
    dispose() {
      geometries.forEach((g) => g.dispose());
      materials.forEach((set) => set.forEach((m) => m.dispose()));
      materials.clear();
      root.clear();
    },
  };
}
