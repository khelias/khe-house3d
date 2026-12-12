import { describe, expect, test } from 'vitest';
import { Mesh, Sprite, type Material } from 'three';
import { compileScene } from '../../compiler/index.js';
import { modelOf } from '../../compiler/__tests__/parity-helpers.js';
import { RealTheme } from '../../materials/index.js';
import { DoorAlerts } from '../doors.js';

describe('the open door warning over everything (v1 doorglow: outline and halo, depth test off)', () => {
  const compiled = compileScene(modelOf('fixture-demo.md'), new RealTheme().compile), door = compiled.doors[0]!;

  test('a door knows its size, wall and turn, and nothing is made until one lights', () => {
    expect(door.w).toBeGreaterThan(0);
    expect(door.h).toBeGreaterThan(0);
    expect(door.y0).toBeGreaterThanOrEqual(0);
    const level = 0;
    const alerts = new DoorAlerts(compiled.doors, () => level);
    alerts.update();
    expect(alerts.root.children).toHaveLength(0);
  });

  test('a lit door gets its outline as one mesh of four bars and one halo sprite, none depth-tested, standing on the door', () => {
    let lit = 1;
    const alerts = new DoorAlerts(compiled.doors, (ref) => (ref === door.ref ? lit : 0));
    alerts.update();
    expect(alerts.root.children).toHaveLength(1);
    const g = alerts.root.children[0]!;
    expect(g.position.toArray()).toEqual([door.x, door.y0, door.z]);
    const bars = g.children.filter((o): o is Mesh => o instanceof Mesh), sprites = g.children.filter((o) => o instanceof Sprite);
    expect(bars).toHaveLength(1);
    expect(bars[0]!.geometry.attributes.position!.count).toBe(16);
    expect(sprites).toHaveLength(1);
    expect([...bars, ...sprites].every((o) => { const m = (o as Mesh).material as Material; return m.depthTest === false && m.transparent; })).toBe(true);
    expect(g.visible).toBe(true);
    // it goes dark with its driver
    lit = 0;
    alerts.update();
    expect(g.visible).toBe(false);
    alerts.dispose();
  });
});
