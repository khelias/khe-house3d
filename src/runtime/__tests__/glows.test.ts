import { describe, expect, test } from 'vitest';
import { compileScene } from '../../compiler/index.js';
import { storeysOf } from '../../core/index.js';
import { BY_ROLE } from '../../compiler/__tests__/options.js';
import { modelOf } from '../../compiler/__tests__/parity-helpers.js';
import { GlowDrivers, nightGoal } from '../glows.js';

describe('GlowDrivers', () => {
  const model = modelOf('fixture-demo.md');
  const compiled = compileScene(model, BY_ROLE);
  const storeys = storeysOf(model);

  test('a door alert lifts only that door slot and sets its marker ghost point', () => {
    const values = new Array<number>(compiled.drivers.length).fill(0);
    let bandFade = 1;
    const ctrl = new GlowDrivers(compiled.drivers, compiled.doors, model, storeys, {
      setDriver(i, v) { values[i] = v; },
    }, () => bandFade);

    expect(compiled.doors.length).toBeGreaterThanOrEqual(2);
    const target = compiled.doors[0]!;
    const other = compiled.doors[1]!;
    const targetSlot = compiled.drivers.indexOf(target.ref);
    const otherSlot = compiled.drivers.indexOf(other.ref);

    ctrl.setMarkers([
      { id: 'front-door', icon: 'door', state: 'alert', pos: [target.x + 0.3, target.at[1], target.z - 0.2] },
      { id: 'far-door', icon: 'door', state: 'alert', pos: [target.x + 50, 1, target.z + 50] },
      { id: 'closed-door', icon: 'door', state: 'idle', pos: [other.x, other.at[1], other.z] },
    ]);

    expect(ctrl.ghost('front-door')).toEqual(target.at);
    expect(ctrl.ghost('far-door')).toBeNull();
    expect(ctrl.ghost('closed-door')).toBeNull();

    ctrl.update(0.5, 1, 0);
    expect(values[targetSlot]).toBe(1);
    expect(values[otherSlot]).toBe(0);

    // Clearing the alert drops the slot back to 0 and clears ghost
    ctrl.setMarkers([]);
    expect(ctrl.ghost('front-door')).toBeNull();
    ctrl.update(0.5, 1, 0);
    expect(values[targetSlot]).toBe(0);

    // Upper-storey door hides when its band is faded
    bandFade = 0.5;
    const upperDoor = { ...target, ref: 'door:99.0', storey: 1, band: 0 };
    const upperCtrl = new GlowDrivers(['night', 'door:99.0'], [upperDoor], model, storeys, {
      setDriver(i, v) { values[i] = v; },
    }, () => bandFade);
    upperCtrl.setMarkers([{ id: 'up', icon: 'door', state: 'alert', pos: [upperDoor.x, 3.5, upperDoor.z] }]);
    expect(upperCtrl.ghost('up')).toBeNull();
  });

  test('the festive lights and the car\'s lamps follow the night: the LEDs 0.35 by day to 1, the halos 0 to 1, the lamps 0.2 to 1 and their halos a trace by day', () => {
    expect(['festive:led', 'festive:halo', 'car:lamp', 'car:halo'].map((r) => nightGoal(r, 0))).toEqual([0.35, 0, 0.2, 0.1]);
    expect(['festive:led', 'festive:halo', 'car:lamp', 'car:halo'].map((r) => nightGoal(r, 1))).toEqual([1, 1, 1, 1]);
    expect(nightGoal('car:lamp', 0.5)).toBeCloseTo(0.2 + 0.8 * 0.5, 9);
    // and a controller sets those slots from the night alone
    const refs = ['night', 'festive:led', 'festive:halo', 'car:lamp'], values = new Array<number>(refs.length).fill(0);
    const ctrl = new GlowDrivers(refs, [], model, storeys, { setDriver(i, v) { values[i] = v; } }, () => 1);
    ctrl.update(0.1, 1, 0);
    expect(values.slice(1)).toEqual([0.35, 0, 0.2]);
    ctrl.update(0.1, 1, 1);
    expect(values.slice(1)).toEqual([1, 1, 1]);
  });

  test('a light on what a band lifts away goes with the band, by the night', () => {
    const values = [0, 0];
    let fade = 1;
    const ctrl = new GlowDrivers(['night', 'band:0'], [], model, storeys, { setDriver(i, v) { values[i] = v; } }, () => fade);
    ctrl.update(0.016, 0.1, 0.8);
    expect(values).toEqual([0.8, 0.8]);
    // at once, with no time passed, as a snapshot between two frames asks
    fade = 0.5;
    ctrl.update(0, 0, 0.8);
    expect(values).toEqual([0.8, 0.4]);
    fade = 0;
    expect(ctrl.update(0.016, 0.1, 0.8)).toBe(false);
    expect(values).toEqual([0.8, 0]);
  });

  test('the pergola light follows its marker, else the night', () => {
    const slot = compiled.drivers.indexOf('pergola');
    const values = new Array<number>(compiled.drivers.length).fill(0);
    const ctrl = new GlowDrivers(compiled.drivers, compiled.doors, model, storeys, { setDriver(i, v) { values[i] = v; } }, () => 1);

    ctrl.update(0.1, 1, 1);
    expect(values[slot]).toBe(1);
    expect(ctrl.pergolaLight()).toBeNull();

    ctrl.setMarkers([{ id: 'p', role: 'pergola-light', state: 'idle' }]);
    ctrl.update(0.1, 1, 1);
    expect(values[slot]).toBe(0);
    expect(ctrl.pergolaLight()).toBe(0);

    ctrl.setMarkers([{ id: 'p', role: 'pergola-light', state: 'on', level: 0.5 }]);
    ctrl.update(0.1, 1, 0);
    expect(values[slot]).toBeCloseTo(0.675, 5);

    ctrl.setMarkers([{ id: 'p', role: 'pergola-light', state: 'on', level: 0 }]);
    ctrl.update(0.1, 1, 1);
    expect(values[slot]).toBe(0);

    // with two lights the one that is on counts, whatever the order
    ctrl.setMarkers([{ id: 'p', role: 'pergola-light', state: 'on' }, { id: 'q', role: 'pergola-light', state: 'idle' }]);
    ctrl.update(0.1, 1, 0);
    expect(values[slot]).toBe(1);
  });

  test('only an open door and the pergola light count as lit: not the night, the car\'s lamps, the fans or the festive lights', () => {
    const ctrl = new GlowDrivers(compiled.drivers, compiled.doors, model, storeys, {}, () => 1);
    ctrl.update(0.5, 1, 0);
    ctrl.update(0.5, 1, 1);
    expect(ctrl.lit()).toBe(false);

    const door = compiled.doors[0]!;
    ctrl.setMarkers([{ id: 'd', icon: 'door', state: 'alert', pos: [door.x, door.at[1], door.z] }]);
    ctrl.update(0.5, 1, 0);
    expect(ctrl.lit()).toBe(true);
    ctrl.setMarkers([]);
    ctrl.update(0.5, 1, 0);
    expect(ctrl.lit()).toBe(false);

    ctrl.setMarkers([{ id: 'p', role: 'pergola-light', state: 'on' }]);
    ctrl.update(0.5, 1, 0);
    expect(ctrl.lit()).toBe(true);
    ctrl.setMarkers([{ id: 'p', role: 'pergola-light', state: 'idle' }]);
    ctrl.update(0.5, 1, 0);
    expect(ctrl.lit()).toBe(false);
  });

  test('fixtures follow bound markers, else night, and stay 0 when night is false', () => {
    const values = new Array<number>(compiled.drivers.length).fill(0);
    const ctrl = new GlowDrivers(compiled.drivers, compiled.doors, model, storeys, {
      setDriver(i, v) { values[i] = v; },
    }, () => 1);

    const tvSlot = compiled.drivers.indexOf('fixture:tv-wash');
    const spotSlot = compiled.drivers.indexOf('fixture:reading-spot'); // night: false in fixture-demo
    const pendSlot = compiled.drivers.indexOf('fixture:bed-pendant'); // night: default true

    // No bound markers at night: tv-wash and bed-pendant follow night, reading-spot stays 0
    ctrl.update(0.1, 1, 0.9);
    expect(values[tvSlot]).toBeCloseTo(0.9, 5);
    expect(values[spotSlot]).toBe(0);
    expect(values[pendSlot]).toBeCloseTo(0.9, 5);

    // Bind markers: reading-spot turns on at 0.6, tv-wash turns off despite night
    ctrl.setMarkers([
      { id: 'm1', fixture: 'reading-spot', state: 'on', level: 0.6 },
      { id: 'm2', fixture: 'tv-wash', state: 'idle' },
    ]);
    ctrl.update(0.1, 1, 0.9);
    expect(values[tvSlot]).toBe(0);
    expect(values[spotSlot]).toBeCloseTo(0.6, 5);
    expect(values[pendSlot]).toBeCloseTo(0.9, 5);
  });
});
