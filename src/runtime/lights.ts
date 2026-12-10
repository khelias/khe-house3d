// The night's real lights, built once from the compiler's anchors (house3d lights, ADR-002 point 4):
// at most 8, Point and Spot, never shadow-casting, all created at intensity 0 so toggling the future
// group or the night adds no light and recompiles nothing; only the intensity moves. A WebGL2
// backend gets none: its night look is the glow geometry alone.
import { Color, Group, PointLight, SpotLight, type Light } from 'three';
import type { GroupId, LightAnchor } from '../compiler/index.js';

/** Most real lights in a scene (v1's budget). */
export const MAX_LIGHTS = 8;

export interface LightRigOptions {
  /** False on the WebGL2 backend, and where the quality is low: no real lights. */
  real: boolean;
  max?: number;
}

export interface LightRig {
  /** Holds the lights (and the spots' targets); add it to the scene once. */
  root: Group;
  lights: readonly Light[];
  /** 0 by day to 1 at night. */
  setNight(night: number): void;
  /** The pergola spots' strength, 0 to 1, in place of the night's; null gives them back to the night. */
  setPergola(level: number | null): void;
  /** The group a light belongs to is shown or not (the future group's switch). */
  setGroup(id: GroupId, on: boolean): void;
  /** The governor's last step: lights off, glow only; the lights stay in the scene. */
  setEnabled(on: boolean): void;
  dispose(): void;
}

/** The anchors that become lights: the first `max`, tubs before festoons before pergola spots (the order the compiler gives). */
export const pickAnchors = (anchors: readonly LightAnchor[], real: boolean, max = MAX_LIGHTS): LightAnchor[] => (real ? anchors.slice(0, max) : []);

export function createLightRig(anchors: readonly LightAnchor[], { real, max = MAX_LIGHTS }: LightRigOptions): LightRig {
  const root = new Group(), chosen = pickAnchors(anchors, real, max);
  const entries = chosen.map((a) => {
    const light = a.light === 'spot'
      ? new SpotLight(new Color(a.color), 0, a.distance, a.angle ?? Math.PI / 4, a.penumbra ?? 0, 2)
      : new PointLight(new Color(a.color), 0, a.distance, 2);
    light.castShadow = false;
    light.position.set(...a.position);
    root.add(light);
    if (light instanceof SpotLight) {
      light.target.position.set(...(a.target ?? [a.position[0], 0, a.position[2]]));
      root.add(light.target);
    }
    return { light, power: a.intensity, group: a.group, kind: a.kind };
  });
  let night = 0, enabled = true, pergola: number | null = null;
  const shown = new Map<GroupId, boolean>();
  const apply = (): void => {
    for (const { light, power, group, kind } of entries) {
      const level = kind === 'pergola' ? (pergola ?? night) : night;
      light.intensity = enabled && shown.get(group) !== false ? power * level : 0;
    }
  };
  return {
    root,
    lights: entries.map((e) => e.light),
    setNight(n) {
      night = Math.min(1, Math.max(0, n));
      apply();
    },
    setPergola(level) {
      if (level === pergola) return;
      pergola = level;
      apply();
    },
    setGroup(id, on) {
      shown.set(id, on);
      apply();
    },
    setEnabled(on) {
      enabled = on;
      apply();
    },
    dispose() {
      root.clear();
    },
  };
}
