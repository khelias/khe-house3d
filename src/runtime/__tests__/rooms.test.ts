import { describe, expect, test } from 'vitest';
import { RoomTints, WARM_GOAL } from '../rooms.js';

describe('RoomTints', () => {
  const rooms = [{ id: 'r1' }, { id: 'r2' }, { id: 'r3' }];
  const stub = () => {
    const slots = rooms.map(() => [0, 0, 0, 0]);
    return {
      slots,
      sink: {
        setRoomState(i: number, w: number, h: number, s: number, g: number) {
          slots[i] = [w, h, s, g];
        },
      },
    };
  };

  test('eases warm, hover, selection and glow to v1 goals and leaves other rooms at zero', () => {
    const { slots, sink } = stub();
    const tints = new RoomTints(rooms, sink);
    tints.setMarkers([
      { id: 'l1', room: 'r1', icon: 'light', state: 'on', level: 0.8 },
      { id: 's1', room: 'r2', icon: 'sensor', state: 'on', warm: false },
      { id: 'm1', room: 'r3', icon: 'motion', state: 'idle', glow: 0.6 },
    ]);
    tints.setSelection('r2');
    tints.setHover(2);

    // One partial step moves toward goals and reports still moving
    expect(tints.update(0.5, 1)).toBe(true);
    expect(slots[0]![0]).toBeCloseTo(WARM_GOAL * 0.5, 5);
    expect(slots[0]![3]).toBeCloseTo(0.8 * 0.5, 5);
    expect(slots[1]![0]).toBe(0); // warm: false excluded
    expect(slots[1]![2]).toBeCloseTo(0.5, 5);
    expect(slots[2]![1]).toBeCloseTo(0.5, 5);
    expect(slots[2]![3]).toBeCloseTo(0.6 * 0.5, 5); // idle marker with glow > 0 counts

    // Run until settled
    let moving = true;
    for (let step = 0; step < 30 && moving; step++) moving = tints.update(0.5, 1);
    expect(moving).toBe(false);
    expect(slots[0]).toEqual([WARM_GOAL, 0, 0, 0.8]);
    expect(slots[1]).toEqual([0, 0, 1, 0]);
    expect(slots[2]).toEqual([0, 1, 0, 0.6]);

    // By day (night = 0), glow eases back to zero while warm/hover/selection stay
    moving = true;
    for (let step = 0; step < 30 && moving; step++) moving = tints.update(0.5, 0);
    expect(moving).toBe(false);
    expect(slots[0]).toEqual([WARM_GOAL, 0, 0, 0]);
    expect(slots[1]).toEqual([0, 0, 1, 0]);
    expect(slots[2]).toEqual([0, 1, 0, 0]);
  });

  test('picks the brightest light or marker glow in a room and clears cleanly', () => {
    const { slots, sink } = stub();
    const tints = new RoomTints(rooms, sink);
    tints.setMarkers([
      { id: 'l1', room: 'r1', icon: 'light', state: 'on', level: 0.4 },
      { id: 'l2', room: 'r1', icon: 'light', state: 'on', level: 0.9 },
      { id: 'm1', room: 'r1', icon: 'motion', state: 'idle', glow: 0.5 },
    ]);
    expect(tints.update(1, 1)).toBe(false);
    expect(slots[0]).toEqual([WARM_GOAL, 0, 0, 0.9]);

    tints.setMarkers([]);
    tints.setHover(null);
    tints.setSelection(null);
    expect(tints.update(1, 1)).toBe(false);
    expect(slots).toEqual([[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]]);
  });
});
