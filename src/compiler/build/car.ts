// The car (v1 scene/layers/car.js): the body extruded from the profile's side outline with its greenhouse narrowed above the
// beltline, the glass panes, four tyres and the lamps, in the car's frame turned and set at the path's end, where it parks. Every
// part is the `car` mover's, so the runtime sets one matrix on the car's batches to drive it along the path; the wheels do not
// turn. The lit themes draw the body in matt (Foto's lacquer is not drawn: the 40-material budget), each lamp as v1 does: a lit bar
// along its segment and a soft halo round its middle.
import { CatmullRomCurve3, CylinderGeometry, ExtrudeGeometry, Matrix4, Shape, ShapeGeometry, Vector2, Vector3, type BufferGeometry } from 'three';
import type { Car, CarProfile, Vec2 } from '../../core/index.js';
import { shade } from '../shapes.js';
import { sink, type LayerBuilder } from './context.js';
import { quads, ribbon } from './winter-lights.js';

/** The car's greenhouse narrows by this above the beltline. */
const NARROW = 0.16;
const LAMP_BAR = 0.018;
/** The bar's near and far faces both add their light. */
const LAMP_BAR_STRENGTH = 0.6;
/** v1's lamp sprite is this wide, at 0.6 in sRGB, about 0.32 in linear colour; less here, since the halo's two quads add up. */
const LAMP_HALO = 0.75;
const LAMP_HALO_STRENGTH = 0.22;

/** The path's curve as v1 draws the car along it: centripetal Catmull-Rom through the waypoints. */
export const carCurve = (path: readonly Vec2[]): CatmullRomCurve3 => new CatmullRomCurve3(path.map(([x, z]) => new Vector3(x, 0, z)), false, 'centripetal');

/** The car's place `u` of the way along its path (0 start, 1 parked): foot (x, z) and the heading round y, as v1 sets `rotation.y`. */
export function carPose(curve: CatmullRomCurve3, u: number): { x: number; z: number; yaw: number } {
  const at = curve.getPointAt(u), tan = curve.getTangentAt(u);
  return { x: at.x, z: at.z, yaw: Math.atan2(-tan.z, tan.x) };
}

/** The car's parts in its own frame (x along its length, y up, z across), before it is set at the parked pose. */
export function carParts(p: CarProfile): { role: 'car' | 'glass' | 'tyre' | 'carLamp' | 'carLampRear'; geometry: BufferGeometry; cast: boolean; edges: 'solid' | 'none'; drive?: string; tag: string }[] {
  const out: ReturnType<typeof carParts> = [];
  const belt = Math.min(...p.glass.map((q) => q[1]));
  // the greenhouse narrows above the beltline, which reads as a car rather than a box
  const narrow = (y: number): number => 1 - NARROW * Math.min(1, Math.max(0, (y - belt) / Math.max(0.01, p.height - belt)));
  const body = new ExtrudeGeometry(new Shape(p.side.map(([x, y]) => new Vector2(x, y))), { depth: p.width, bevelEnabled: false }).translate(0, 0, -p.width / 2);
  const pa = body.attributes.position!;
  for (let i = 0; i < pa.count; i++) pa.setZ(i, pa.getZ(i) * narrow(pa.getY(i)));
  body.computeVertexNormals();
  out.push({ role: 'car', geometry: body, cast: true, edges: 'solid', tag: 'body' });

  const glassShape = new Shape(p.glass.map(([x, y]) => new Vector2(x, y)));
  ([-1, 1] as const).forEach((s) => {
    const fill = new ShapeGeometry(glassShape), fa = fill.attributes.position!;
    for (let i = 0; i < fa.count; i++) fa.setZ(i, s * ((p.width / 2) * narrow(fa.getY(i)) + 0.004));
    out.push({ role: 'glass', geometry: fill, cast: false, edges: 'solid', tag: 'glass' });
  });

  // tyres: a cylinder across the car at each wheel
  const { r, track } = p.wheels, tw = Math.min(0.25, track / 6);
  p.wheels.x.forEach((x) => ([-1, 1] as const).forEach((s) => {
    out.push({ role: 'tyre', geometry: new CylinderGeometry(r, r, tw, 20).rotateX(Math.PI / 2).translate(x, r, (s * track) / 2), cast: true, edges: 'solid', tag: 'tyre' });
  }));

  // lamps, white in front and red behind; the bar's uv sits at a glow's middle, so it is full light all over
  ([['front', 'carLamp'], ['rear', 'carLampRear']] as const).forEach(([k, role]) => {
    const segs = p.lights?.[k] ?? [];
    if (!segs.length) return;
    const lamp = { role, cast: false, edges: 'none', drive: 'car:lamp' } as const;
    out.push({ ...lamp, geometry: shade(ribbon(segs.flat(), LAMP_BAR), () => LAMP_BAR_STRENGTH), tag: `lamp-${k}` });
    // two crossed quads, so the halo shows from the side too, as v1's sprite did
    const middles = segs.map(([a, b]) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2] as [number, number, number]);
    out.push({ ...lamp, drive: 'car:halo', geometry: shade(quads(middles, LAMP_HALO), () => LAMP_HALO_STRENGTH), tag: `lamp-halo-${k}` });
  });
  return out;
}

export const buildCar: LayerBuilder = (ctx) => {
  const car: Car | undefined = ctx.model.car;
  const { parts, add } = sink('car');
  if (!(car?.profile && Array.isArray(car.path) && car.path.length >= 2)) return parts;
  const { x, z, yaw } = carPose(carCurve(car.path), 1);
  const parked = new Matrix4().makeRotationY(yaw).premultiply(new Matrix4().makeTranslation(x, 0, z));
  ctx.movers.push({ id: 'car', kind: 'car', pivot: [x, 0, z], yaw });
  for (const p of carParts(car.profile)) add({ role: p.role, geometry: p.geometry.applyMatrix4(parked), group: 'car', mover: 'car', cast: p.cast, receive: false, edges: p.edges, decor: p.role.startsWith('carLamp'), ...(p.drive && { drive: p.drive }), tag: p.tag });
  return parts;
};
