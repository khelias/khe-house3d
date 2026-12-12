// An open door's warning over everything (v1 layers/doorglow.js): a red outline of the opening and a soft halo round it, drawn with
// normal blending and the depth test off, so through the roof and the walls it reads as a door and not as a sticker. The panes in
// the walls are the compiler's (`glow` parts on the door's driver); this is the runtime's, since a part cannot ask for a draw style and
// a sprite faces the camera. Each door's pair is made when it first lights and then kept; its level is its driver's.
import { DoubleSide, Group, Mesh, PlaneGeometry, Sprite } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MeshBasicNodeMaterial, SpriteNodeMaterial } from 'three/webgpu';
import { color, uniform, uv, vec2 } from 'three/tsl';
import { DOOR_GLOW_AT, DOOR_INSET, DOOR_PANE_OUT, type DoorRef } from '../compiler/index.js';
import { DOOR_RED, sprite } from '../materials/index.js';

const OUTLINE = 0.7, HALO_OPACITY = 0.9, BAR = 0.09, HALO = 5.5;
// v1's pane on both faces of the wall, for a theme whose compiled scene has none (Simple drops the compiler's `glow` decor)
const PANE = 0.75;
// v1's halo sprite: 0.95 in the middle, 0.5 at 0.3 of its radius, 0 at the edge
const HALO_CORE = 0.3, HALO_CORE_LEVEL = 0.5, HALO_PEAK = 0.95;
const ORDER = 20;

interface Alert {
  root: Group;
  level: { value: number };
  dispose(): void;
}

function alertOf(d: DoorRef, withPane: boolean): Alert {
  const root = new Group(), level = uniform(0);
  root.position.set(d.x, d.y0, d.z);
  root.rotation.y = d.turn;
  const W = d.w * DOOR_INSET.w, H = d.h * DOOR_INSET.h;
  let pane: { geometry: PlaneGeometry; material: MeshBasicNodeMaterial } | null = null;
  if (withPane) {
    const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide });
    material.colorNode = color(DOOR_RED);
    material.opacityNode = level.mul(PANE);
    const geometry = new PlaneGeometry(W, H);
    for (const side of [-1, 1]) {
      const m = new Mesh(geometry, material);
      m.position.set(0, H / 2, side * (d.t / 2 + DOOR_PANE_OUT));
      root.add(m);
    }
    pane = { geometry, material };
  }
  const outline = new MeshBasicNodeMaterial({ transparent: true, depthTest: false, depthWrite: false, side: DoubleSide, fog: false });
  outline.colorNode = color(DOOR_RED);
  outline.opacityNode = level.mul(OUTLINE);
  const bars = mergeGeometries([[W, BAR, 0, H - BAR / 2], [W, BAR, 0, BAR / 2], [BAR, H, -W / 2 + BAR / 2, H / 2], [BAR, H, W / 2 - BAR / 2, H / 2]].map(([bw, bh, bx, by]) => new PlaneGeometry(bw, bh).translate(bx!, by!, 0)));
  const frame = new Mesh(bars, outline);
  frame.renderOrder = ORDER;
  root.add(frame);
  const halo = new SpriteNodeMaterial({ transparent: true, depthTest: false, depthWrite: false, fog: false });
  const r = uv().sub(vec2(0.5, 0.5)).length().mul(2);
  const shape = sprite(r, HALO_CORE, HALO_CORE_LEVEL, HALO_PEAK);
  halo.colorNode = color(DOOR_RED);
  halo.opacityNode = level.mul(HALO_OPACITY).mul(shape);
  const glow = new Sprite(halo);
  glow.position.set(0, d.h * DOOR_GLOW_AT, 0);
  glow.scale.set(HALO, HALO, 1);
  glow.renderOrder = ORDER + 1;
  root.add(glow);
  root.traverse((o) => { o.castShadow = o.receiveShadow = false; });
  return { root, level, dispose: () => { bars.dispose(); outline.dispose(); halo.dispose(); pane?.geometry.dispose(); pane?.material.dispose(); } };
}

export class DoorAlerts {
  readonly root = new Group();
  private readonly made = new Map<string, Alert>();

  /** `pane`: draw the red pane in the wall too, for a theme that does not (Simple). */
  constructor(private readonly doors: readonly DoorRef[], private readonly levelOf: (ref: string) => number, private readonly pane = false) {
    this.root.name = 'door alerts';
  }

  /** Sets each lit door's level (its driver's, 0 to 1); a door that never lit has nothing made. */
  update(): void {
    for (const d of this.doors) {
      const level = this.levelOf(d.ref), on = level > 0.001;
      let a = this.made.get(d.ref);
      if (!a && on) {
        a = alertOf(d, this.pane);
        this.made.set(d.ref, a);
        this.root.add(a.root);
      }
      if (!a) continue;
      a.level.value = level;
      a.root.visible = on;
    }
  }

  dispose(): void {
    this.made.forEach((a) => a.dispose());
    this.made.clear();
    this.root.clear();
  }
}
