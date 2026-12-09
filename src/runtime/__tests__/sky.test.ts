import { describe, expect, test, vi } from 'vitest';
import { OVERCAST_HEMI, OVERCAST_KEY, CLEAR_HEMI, fotoShares, fotoSky, loadOvercastLate, needsOvercast, type SkyLoader } from '../sky.js';

// v1's tests/house3d/engine-photo.test.mjs 'Foto's weather sky' and 'Foto in winter', as a table
describe('Foto sky by altitude, season and weather', () => {
  test.each([
    // alt, winter, weather, sky
    [30, false, undefined, 'day'],
    [10, false, undefined, 'day'],
    [4, false, undefined, 'dusk'],
    [-2, false, undefined, 'dusk'],
    [30, true, undefined, 'overcast'],
    [10, true, undefined, 'overcast'],
    [4, true, undefined, 'overcast'],
    [-2, true, undefined, 'dusk'],
    [0, true, undefined, 'overcast'],
    [30, false, 'overcast', 'overcast'],
    [4, false, 'overcast', 'dusk'],
    [30, true, 'clear', 'day'],
    [4, true, 'clear', 'day'],
    [-2, true, 'clear', 'dusk'],
    [30, true, null, 'overcast'],
    [30, false, null, 'day'],
    [30, false, 'clear', 'day'],
  ] as const)('at %i degrees, winter %s, weather %s: %s', (alt, winter, weather, sky) => {
    expect(fotoSky(alt, winter, weather)).toBe(sky);
  });

  test('the overcast softens the sun and gives the hemisphere more; the dusk and the day keep v1\'s share', () => {
    expect(fotoShares('overcast')).toEqual({ key: OVERCAST_KEY, hemi: OVERCAST_HEMI });
    expect(fotoShares('day')).toEqual({ key: 1, hemi: CLEAR_HEMI });
    expect(fotoShares('dusk')).toEqual({ key: 1, hemi: CLEAR_HEMI });
    expect([OVERCAST_KEY, OVERCAST_HEMI, CLEAR_HEMI]).toEqual([0.55, 0.3, 0.15]);
  });

  test('the overcast panorama is wanted in winter unless it is clear, and in summer only when overcast', () => {
    expect([needsOvercast(true), needsOvercast(true, 'clear'), needsOvercast(true, 'overcast'), needsOvercast(false), needsOvercast(false, 'overcast'), needsOvercast(false, 'clear')]).toEqual([true, false, true, false, true, false]);
  });
});

describe('the overcast panorama arriving late', () => {
  const theme = (): { loader: SkyLoader<null>; loadSky: ReturnType<typeof vi.fn>; resolve(ok: boolean): void } => {
    let done: (ok: boolean) => void = () => undefined, loaded = false;
    const loadSky = vi.fn(() => new Promise<boolean>((res) => { done = res; }));
    return { loader: { hasSky: (name) => name === 'overcast' && loaded, loadSky }, loadSky, resolve(ok) { loaded = ok; done(ok); } };
  };

  test('the flat haze is drawn first, then the panorama, then the rig is applied again', async () => {
    const t = theme(), reapply = vi.fn();
    const late = loadOvercastLate(t.loader, null, true, reapply);
    expect(t.loadSky).toHaveBeenCalledWith('overcast', null);
    expect(reapply, 'the haze\'s flat sky until the panorama is in').not.toHaveBeenCalled();
    t.resolve(true);
    expect(await late).toBe(true);
    expect(reapply).toHaveBeenCalledTimes(1);
    // in hand now: nothing more to fetch
    expect(await loadOvercastLate(t.loader, null, true, reapply)).toBe(false);
    expect(t.loadSky).toHaveBeenCalledTimes(1);
  });

  test('a summer clear sky fetches nothing, and a failed fetch leaves the flat sky', async () => {
    const t = theme(), reapply = vi.fn();
    expect(await loadOvercastLate(t.loader, null, false, reapply)).toBe(false);
    expect(t.loadSky).not.toHaveBeenCalled();
    const late = loadOvercastLate(t.loader, null, true, reapply);
    t.resolve(false);
    expect(await late).toBe(false);
    expect(reapply).not.toHaveBeenCalled();
  });
});
