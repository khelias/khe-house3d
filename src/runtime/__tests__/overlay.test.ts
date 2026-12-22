import { describe, expect, test, vi } from 'vitest';
import { PerspectiveCamera } from 'three';
import type { Room } from '../../core/index.js';
import {
  collide,
  createOverlay,
  drawnAt,
  hitRect,
  inChip,
  markerClass,
  toScreen,
  type CollideItem,
  type OverlayElement,
  type Size,
} from '../overlay.js';

const item = (id: string, kind: CollideItem['kind'], x: number, y: number, dist: number, sizes: Size[], extra: Partial<CollideItem> = {}): CollideItem => ({
  id,
  kind,
  x,
  y,
  dist,
  was: false,
  sizes,
  ...extra,
});

describe('hitRect', () => {
  test('the rectangle under the point, the nearest centre of several, pad for touch', () => {
    const rects = [
      { id: 'a', x: 100, y: 100, w: 32, h: 32 },
      { id: 'b', x: 120, y: 100, w: 32, h: 32 },
      { id: 'c', x: 300, y: 300, w: 60, h: 32 },
    ];
    expect(hitRect(rects, 105, 100)).toBe('a');
    expect(hitRect(rects, 115, 100)).toBe('b');
    expect(hitRect(rects, 329, 315)).toBe('c');
    expect(hitRect(rects, 332, 300)).toBeNull();
    expect(hitRect(rects, 332, 300, 6)).toBe('c');
    expect(hitRect([], 0, 0)).toBeNull();
  });
});

describe('collide', () => {
  test('accepted rectangles never overlap, a crowded marker becomes a dot, then hides', () => {
    // a 6 x 6 grid of 32 px markers 30 px apart: too close at full size, room for a dot
    const items: CollideItem[] = [];
    for (let i = 0; i < 36; i++) {
      const sizes: Size[] = i % 5 ? [[32, 32], [10, 10]] : [[80, 28], [30, 28]];
      items.push(item(`m${i}`, i % 5 ? 'marker' : 'chip', 100 + (i % 6) * 30, 100 + Math.floor(i / 6) * 30, 10 + i, sizes));
    }
    const levels = collide(items);
    const placed = items
      .filter((it) => (levels.get(it.id) ?? -1) >= 0)
      .map((it) => {
        const [w, h] = it.sizes[levels.get(it.id) ?? 0] ?? [0, 0];
        return { x: it.x, y: it.y, w, h };
      });
    for (let a = 0; a < placed.length; a++) {
      for (let b = a + 1; b < placed.length; b++) {
        const p = placed[a],
          q = placed[b];
        if (!p || !q) throw new Error('missing rect');
        expect(Math.abs(p.x - q.x) * 2 >= p.w + q.w + 8 || Math.abs(p.y - q.y) * 2 >= p.h + q.h + 8, `${a} and ${b} overlap`).toBe(true);
      }
    }
    expect([...levels.values()]).toContain(1);
    expect([...levels.values()]).toContain(-1);
    expect(levels.get('m0')).toBeGreaterThanOrEqual(0);
  });

  test('an alert never hides, a chip keeps at least its compact form', () => {
    const at = (id: string, kind: CollideItem['kind'], dist: number) => item(id, kind, 50, 50, dist, [[32, 32], [10, 10]]);
    const levels = collide([at('chip', 'chip', 1), at('m', 'marker', 5), at('a1', 'alert', 9), at('a2', 'alert', 8)]);
    expect(levels.get('a1')).toBe(0);
    expect(levels.get('a2')).toBe(0);
    expect(levels.get('m')).toBe(-1);
    expect(levels.get('chip')).toBe(-1);
    // without the alerts the chip shows, though farther, and the marker on its spot hides
    const two = collide([at('chip', 'chip', 9), at('m', 'marker', 1)]);
    expect(two.get('chip')).toBeGreaterThanOrEqual(0);
    expect(two.get('m')).toBe(-1);
    // with room, a chip grows back to its full form after the markers are placed
    const room = collide([item('c', 'chip', 50, 50, 9, [[80, 28], [30, 28]]), item('m', 'marker', 200, 50, 1, [[32, 32], [10, 10]])]);
    expect([room.get('c'), room.get('m')]).toEqual([0, 0]);
  });

  test('a keep marker crowded out of its dot still shows its dot', () => {
    const m = (id: string, x: number, keep: boolean) => item(id, 'marker', x, 50, x, [[40, 40], [12, 12]], { keep });
    expect([...collide([m('a', 50, false), m('b', 70, false)]).values()]).toEqual([0, -1]);
    expect([...collide([m('a', 50, false), m('b', 70, true)]).values()]).toEqual([0, 1]);
    // a farther marker's dot gets its try before a forced camera dot takes the place
    const three = collide([m('a', 50, false), m('cam', 70, true), m('c', 85, false)]);
    expect(three.get('cam')).toBe(1);
    expect(three.get('c')).toBe(1);
  });

  test("a chip beats a crowded marker's dot", () => {
    // b does not fit at full size under a; its dot and the chip want the same spot
    const levels = collide([
      { ...item('a', 'marker', 50, 20, 5, [[32, 32], [10, 10]]) },
      { ...item('b', 'marker', 50, 50, 6, [[32, 32], [10, 10]]), was: true },
      item('c', 'chip', 50, 55, 9, [[60, 20], [24, 20]]),
    ]);
    expect(levels.get('a')).toBe(0);
    expect(levels.get('c')).toBe(0);
    expect(levels.get('b')).toBe(-1);
    // with no chip in the way the crowded marker still drops to a dot
    const alone = collide([item('a', 'marker', 50, 20, 5, [[32, 32], [10, 10]]), item('b', 'marker', 50, 50, 6, [[32, 32], [10, 10]])]);
    expect(alone.get('b')).toBe(1);
  });

  test('a size can sit off the centre, and is tested where it sits', () => {
    const block = item('m', 'alert', 50, 50, 1, [[40, 32]]);
    const chip = item('c', 'chip', 50, 50, 2, [[80, 28], [30, 28], [30, 28, 0, -34], [30, 28, 0, 34]]);
    expect(collide([block, chip]).get('c')).toBe(2);
    const above = item('a', 'alert', 50, 10, 1, [[40, 32]]);
    expect(collide([block, above, chip]).get('c')).toBe(3);
  });

  test('on a tie the one shown last frame keeps its place', () => {
    const pair = (wasA: boolean, wasB: boolean) =>
      collide([
        { ...item('a', 'marker', 50, 50, 10, [[32, 32]]), was: wasA },
        { ...item('b', 'marker', 60, 50, 10, [[32, 32]]), was: wasB },
      ]);
    expect([pair(false, true).get('a'), pair(false, true).get('b')]).toEqual([-1, 0]);
    expect([pair(true, false).get('a'), pair(true, false).get('b')]).toEqual([0, -1]);
    // a clearly nearer newcomer still wins
    const near = collide([item('a', 'marker', 50, 50, 5, [[32, 32]]), { ...item('b', 'marker', 60, 50, 10, [[32, 32]]), was: true }]);
    expect(near.get('a')).toBe(0);
  });

  test('a chip in alert never hides, sits compact over a crowd, grows where there is room', () => {
    const chip = item('c', 'alert', 50, 50, 9, [[80, 28], [30, 28], [30, 28, 0, -34], [30, 28, 0, 34]], { chip: true });
    const crowd = [0, -34, 34].map((dy, i) => item(`a${i}`, 'alert', 50, 50 + dy, 1, [[40, 32]]));
    const levels = collide([...crowd, chip]);
    expect(levels.get('c')).toBe(1);
    crowd.forEach((a) => expect(levels.get(a.id)).toBe(0));
    const m = item('m', 'marker', 50, 50, 1, [[32, 32], [10, 10]]);
    const over = collide([m, chip]);
    expect(over.get('c')).toBe(0);
    expect(over.get('m')).toBe(-1);
    expect(collide([chip]).get('c')).toBe(0);
  });
});

describe('inChip', () => {
  test('quiet markers and the ones the chip counts are in it, the rest show alone', () => {
    const chip = { room: 'r1', ids: ['binary_sensor.motion', 'binary_sensor.door'] };
    expect(inChip({ id: 'x', room: 'r1', state: 'idle' }, chip, null)).toBe(true);
    expect(inChip({ id: 'x', room: 'r1', state: 'off' }, chip, null)).toBe(true);
    expect(inChip({ id: 'binary_sensor.motion', room: 'r1', state: 'on' }, chip, null)).toBe(true);
    expect(inChip({ id: 'binary_sensor.door', room: 'r1', state: 'alert' }, chip, null)).toBe(true);
    expect(inChip({ id: 'climate.floor', room: 'r1', state: 'on' }, chip, null)).toBe(false);
    expect(inChip({ id: 'binary_sensor.door', room: 'r1', state: 'alert' }, chip, 'r1')).toBe(false);
    expect(inChip({ id: 'x', room: 'carport', state: 'idle' }, chip, null)).toBe(false);
    expect(inChip({ id: 'x', state: 'idle' }, chip, null)).toBe(false);
    expect(inChip({ id: 'binary_sensor.door', room: 'r1', state: 'alert' }, null, null)).toBe(false);
  });
});

describe('markerClass', () => {
  test('round without a value, cam for a camera, its state, pulse and the selection', () => {
    expect(markerClass({ id: 'a', icon: 'camera', state: 'idle' })).toBe('h3d-marker round cam');
    expect(markerClass({ id: 'a', icon: 'camera', state: 'off' }, true)).toBe('h3d-marker round cam off sel');
    expect(markerClass({ id: 'a', icon: 'temp', value: '21,3°', state: 'idle' })).toBe('h3d-marker');
    expect(markerClass({ id: 'a', icon: 'motion', state: 'on', pulse: true })).toBe('h3d-marker round on pulse');
    expect(markerClass({ id: 'a', icon: 'light', value: '', state: 'alert' }, false)).toBe('h3d-marker round alert');
  });

  test('a ghost (an open door drawn as its glow) has ghost and no pulse', () => {
    const door = { id: 'd', icon: 'door', state: 'alert' as const, pulse: true };
    expect(markerClass(door)).toBe('h3d-marker round alert pulse');
    expect(markerClass(door, false, true)).toBe('h3d-marker round alert ghost');
    expect(markerClass(door, true, true)).toBe('h3d-marker round alert ghost sel');
  });
});

describe('drawnAt', () => {
  test('a marker is drawn at its at when it has one, else at the device', () => {
    expect(drawnAt({ id: 'a', pos: [1, 2, 3] })).toEqual([1, 2, 3]);
    expect(drawnAt({ id: 'a', pos: [1, 2, 3], at: [2, 2, 4] })).toEqual([2, 2, 4]);
    expect(drawnAt({ id: 'a', pos: [1, 2, 3], at: [2, 2, 4] }, null)).toEqual([2, 2, 4]);
    expect(drawnAt({ id: 'a', pos: [1, 2, 3], at: [2, 2, 4] }, [5, 1.3, 6])).toEqual([5, 1.3, 6]);
    expect(drawnAt({ id: 'a' })).toBeUndefined();
  });
});

function fakeElement(): OverlayElement & { children: OverlayElement[]; removed: boolean; click(): void; width: number } {
  const classes = new Set<string>();
  const listeners: ((ev: { stopPropagation(): void }) => void)[] = [];
  const el = {
    className: '',
    title: '',
    type: '',
    innerHTML: '',
    textContent: null as string | null,
    children: [] as OverlayElement[],
    removed: false,
    width: 40,
    get offsetWidth() {
      return el.width;
    },
    offsetHeight: 40,
    clientWidth: 38,
    classList: {
      add: (...n: string[]) => n.forEach((c) => classes.add(c)),
      remove: (...n: string[]) => n.forEach((c) => classes.delete(c)),
      contains: (n: string) => classes.has(n) || el.className.split(' ').includes(n),
      toggle: (n: string, force?: boolean) => {
        const on = force ?? !classes.has(n);
        if (on) classes.add(n);
        else classes.delete(n);
        return on;
      },
    },
    style: { display: '', opacity: '', transform: '' },
    appendChild: (c: OverlayElement) => el.children.push(c),
    remove: () => {
      el.removed = true;
    },
    setAttribute: () => undefined,
    querySelector: () => null,
    addEventListener: (_t: 'click', l: (ev: { stopPropagation(): void }) => void) => {
      listeners.push(l);
    },
    getBoundingClientRect: () => ({ left: 10, top: 20 }),
    click: () => listeners.forEach((l) => l({ stopPropagation: () => undefined })),
  };
  return el;
}

describe('toScreen', () => {
  const camera = new PerspectiveCamera(60, 2, 0.1, 100);
  camera.position.set(0, 0, 10);
  camera.updateMatrixWorld();
  test('the view centre for a point ahead, null behind the camera', () => {
    const p = toScreen(camera, [0, 0, 0], 800, 400);
    expect(p?.x).toBeCloseTo(400);
    expect(p?.y).toBeCloseTo(200);
    expect(toScreen(camera, [0, 0, 20], 800, 400)).toBeNull();
  });
});

describe('createOverlay', () => {
  const room: Room = { id: 'r1', name: 'Hall', rects: [[0, 0, 4, 4]] };
  const camera = new PerspectiveCamera(60, 2, 0.1, 100);
  camera.position.set(0, 0, 10);
  camera.updateMatrixWorld();

  function setup(open = false, view = camera) {
    const host = fakeElement();
    const made: ReturnType<typeof fakeElement>[] = [];
    const onMarker = vi.fn();
    const invalidate = vi.fn();
    const overlay = createOverlay(host, {
      camera: view,
      width: () => 800,
      height: () => 400,
      rooms: [room],
      roomById: { r1: room },
      narrowBelow: 500,
      icon: (n) => `<i>${n ?? ''}</i>`,
      options: { onMarker },
      reduceMotion: true,
      roofFade: () => (open ? 0 : 1),
      mode: () => (open ? 'open' : 'closed'),
      selection: () => null,
      focus: () => null,
      markersOn: () => true,
      invalidate,
      createElement: () => {
        const el = fakeElement();
        made.push(el);
        return el;
      },
    });
    return { host, made, onMarker, invalidate, overlay };
  }

  test('places a marker, finds it by position, escapes its value, and disposes', () => {
    const { host, made, onMarker, invalidate, overlay } = setup();
    // made[0] is the room label
    overlay.setMarkers([{ id: 'light.x', icon: 'light', value: '<b>', state: 'on', at: [0, 0, 0] }]);
    expect(invalidate).toHaveBeenCalled();
    expect(overlay.count).toBe(1);
    const marker = made[1];
    if (!marker) throw new Error('no marker element');
    expect(marker.innerHTML).toContain('&#60;b&#62;');
    expect(marker.className).toBe('h3d-marker on');
    expect(host.children).toHaveLength(2);

    expect(overlay.frame(0.016)).toBe(false);
    expect(marker.style.transform).toContain('translate(400.0px, 200.0px)');
    // the host sits at (10, 20), so the view centre is at client (410, 220)
    expect(overlay.at({ clientX: 410, clientY: 220, pointerType: 'mouse' })).toBe('m:light.x');
    expect(overlay.at({ clientX: 600, clientY: 220, pointerType: 'mouse' })).toBeNull();

    marker.click();
    expect(onMarker).toHaveBeenCalledWith('light.x');

    overlay.hover('m:light.x');
    expect(marker.classList.contains('hover')).toBe(true);

    overlay.setMarkers([]);
    expect(marker.removed).toBe(true);
    expect(overlay.count).toBe(0);

    overlay.dispose();
    expect(made.every((e) => e.removed)).toBe(true);
  });

  test('what is drawn under the pointer wins over the finger\'s square of its small neighbour', () => {
    const { made, overlay } = setup();
    overlay.setMarkers([{ id: 'wide', value: '-3,6', at: [0, 0, 0] }, { id: 'small', at: [1.357, 0, 0] }]);
    [60, 26].forEach((w, i) => {
      Object.defineProperty(made[i + 1], 'offsetWidth', { get: () => w });
      Object.defineProperty(made[i + 1], 'offsetHeight', { get: () => 26 });
    });
    overlay.frame(0.016);
    // the small one is centred 47 px to the right
    const at = (dx: number) => overlay.at({ clientX: 410 + dx, clientY: 220, pointerType: 'mouse' });
    expect(at(28)).toBe('m:wide');
    expect(at(47 + 18)).toBe('m:small');
    expect(at(47 + 22)).toBeNull();
  });

  test('a room name shows inside its room, not from far away and not over a marker', () => {
    const view = camera.clone();
    const { made, overlay } = setup(true, view);
    const look = (z: number) => {
      view.position.z = z;
      view.updateMatrixWorld();
      overlay.frame(0.016);
      return made[0]?.style.display;
    };
    expect(look(10)).toBe('');
    expect(look(100)).toBe('none');
    expect(look(10)).toBe('');
    overlay.setMarkers([{ id: 'light.x', icon: 'light', state: 'on', at: [2, 2.2, 2] }]);
    expect(look(10)).toBe('none');
  });

  test('a chip that is only a room name follows the same rule, one with a part does not', () => {
    const view = camera.clone();
    const { made, overlay } = setup(true, view);
    const chip = (parts: { icon: string }[], z: number) => {
      overlay.setRoomChips([{ room: 'r1', parts }]);
      view.position.z = z;
      view.updateMatrixWorld();
      overlay.frame(0.016);
      return made[1]?.style.display;
    };
    expect(chip([], 10)).toBe('');
    expect(chip([], 100)).toBe('none');
    expect(chip([{ icon: 'light' }], 100)).toBe('');
    // an alert never hides, however far
    overlay.setRoomChips([{ room: 'r1', state: 'alert' }]);
    overlay.frame(0.016);
    expect(made[1]?.style.display).toBe('');
    expect(made[0]?.style.display).toBe('none');
  });

  test('a covered indoor marker stays hidden under the roof, an alert shows through', () => {
    const { made, overlay } = setup();
    overlay.setMarkers([
      { id: 'quiet', room: 'r1', icon: 'light', state: 'idle', at: [0, 0, 0] },
      { id: 'alarm', room: 'r1', icon: 'door', state: 'alert', at: [0, 0, 0] },
    ]);
    overlay.frame(0.016);
    expect(made[1]?.style.display).toBe('none');
    expect(made[2]?.style.display).toBe('');
  });
});
