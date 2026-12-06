// A compiled scene dressed by a theme: one Mesh per fill batch, one LineSegments per edge batch,
// in a Group per lift band. A band's fade is one uniform its materials read; it also rises the
// band by RISE metres as v1 does, and a theme that is opaque at rest is made `transparent` only
// while the fade is between 0 and 1.
import { Group, LineSegments, Mesh, type Material, type Object3D } from 'three';
import type { CompiledScene, GroupId } from '../compiler/types.js';
import { newFade, type Fade, type Theme } from './theme.js';

/** How far a lift band rises as it fades out, metres (house3d.js). */
export const RISE = 4.5;
/** Below this fade a band is not drawn at all (house3d.js applyFade). */
const GONE = 0.01;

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

/** What a theme draws of a compiled scene, with every band and group on. */
export function themeStats(compiled: CompiledScene, theme: Theme): ThemeStats {
  const fills = compiled.batches.filter((b) => theme.draws(b)), edges = compiled.edges.filter((e) => theme.draws(e));
  const keys = new Set([...fills.map((b) => theme.materialKey(b.role, b.band)), ...edges.map((e) => theme.edgeKey(e.band))]);
  return {
    drawCalls: fills.length + edges.length,
    fills: fills.length,
    edges: edges.length,
    shadowDraws: fills.filter((b) => b.cast).length,
    triangles: fills.reduce((n, b) => n + b.geometry.attributes.position!.count / 3, 0),
    materials: keys.size,
  };
}

export interface AssembledScene {
  root: Group;
  /** Fades lift band `band` (0 gone, 1 shown) and rises it; a band the scene has not is ignored. */
  setBandFade(band: number, fade: number): void;
  setGroup(id: GroupId, on: boolean): void;
  /** The shared fade uniform of a band (the one its materials read). */
  fade(band: number): Fade;
  /** What is drawn now: hidden bands and groups do not count. */
  stats(): ThemeStats;
  /** Frees the scene's geometries and the materials it drew with; the theme stays usable for another scene. */
  dispose(): void;
}

const shown = (o: Object3D): boolean => {
  for (let p: Object3D | null = o; p; p = p.parent) if (!p.visible) return false;
  return true;
};

export function assembleScene(compiled: CompiledScene, theme: Theme): AssembledScene {
  const root = new Group();
  const bandGroups = new Map<number, Group>();
  const fades = new Map<number, Fade>();
  const materials = new Map<number, Set<Material>>();
  const geometries = new Set<{ dispose(): void }>();
  const bandRoot = (band: number): Group => {
    let g = bandGroups.get(band);
    if (!g) {
      g = new Group();
      g.name = band < 0 ? 'ground' : `band ${band}`;
      bandGroups.set(band, g);
      root.add(g);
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
  };
  for (let b = -1; b < compiled.bands; b++) bandRoot(b);
  for (const b of compiled.batches) {
    geometries.add(b.geometry);
    if (!theme.draws(b)) continue;
    const m = theme.material(b.role, b.band, fadeOf(b.band));
    track(b.band, m);
    const mesh = new Mesh(b.geometry, m);
    mesh.castShadow = b.cast;
    mesh.receiveShadow = b.receive;
    mesh.userData = { group: b.group, band: b.band, role: b.role, ranges: b.ranges };
    bandRoot(b.band).add(mesh);
  }
  for (const e of compiled.edges) {
    geometries.add(e.geometry);
    if (!theme.draws(e)) continue;
    const m = theme.edgeMaterial(e.band, fadeOf(e.band));
    track(e.band, m);
    const lines = new LineSegments(e.geometry, m);
    lines.userData = { group: e.group, band: e.band };
    bandRoot(e.band).add(lines);
  }
  return {
    root,
    setBandFade(band, fade) {
      const g = bandGroups.get(band);
      if (!g || band < 0) return;
      const f = Math.min(1, Math.max(0, fade));
      fadeOf(band).value = f;
      g.position.y = (1 - f) * RISE;
      g.visible = f > GONE;
      if (theme.opaqueAtRest) for (const m of materials.get(band) ?? []) m.transparent = f > 0 && f < 1;
    },
    fade: fadeOf,
    setGroup(id, on) {
      root.traverse((o) => {
        if (o.userData.group === id) o.visible = on;
      });
    },
    stats() {
      const drawn: (Mesh | LineSegments)[] = [];
      root.traverse((o) => {
        if ((o instanceof Mesh || o instanceof LineSegments) && shown(o)) drawn.push(o);
      });
      const fills = drawn.filter((o): o is Mesh => o instanceof Mesh);
      return {
        drawCalls: drawn.length,
        fills: fills.length,
        edges: drawn.length - fills.length,
        shadowDraws: fills.filter((o) => o.castShadow).length,
        triangles: fills.reduce((n, o) => n + o.geometry.attributes.position!.count / 3, 0),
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
