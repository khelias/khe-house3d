import { Mesh } from 'three';
import { describe, expect, test } from 'vitest';
import { compileScene } from '../../compiler/index.js';
import { modelOf } from '../../compiler/__tests__/parity-helpers.js';
import { assembleScene } from '../assemble.js';
import { RealTheme } from '../real.js';

// the roof's festive lights hang with the icicles group, which the runtime hides while the roof is lifted (viewer.ts bandStates)
describe('the roof runs\' lights, cable and wash', () => {
  const theme = new RealTheme(), scene = assembleScene(compileScene(modelOf('fixture-demo.md'), theme.compile), theme);
  scene.setSeason('winter');
  const meshes = (): Mesh[] => {
    const out: Mesh[] = [];
    scene.root.traverse((o) => { if (o instanceof Mesh && o.userData.group === 'icicles') out.push(o as Mesh); });
    return out;
  };
  test('are in the icicles group, and it hides them all', () => {
    const roles = meshes().flatMap((m) => m.userData.roles as string[]);
    expect(roles).toEqual(expect.arrayContaining(['led', 'wash', 'cable']));
    scene.setGroup('icicles', false);
    expect(meshes().every((m) => !m.visible)).toBe(true);
    scene.setGroup('icicles', true);
    expect(meshes().every((m) => m.visible)).toBe(true);
  });
  test('the cable adds no material: it rides the matt class', () => {
    const cable = meshes().find((m) => (m.userData.roles as string[]).includes('cable'))!;
    expect(cable.userData.class).toBe('matt');
  });
});
