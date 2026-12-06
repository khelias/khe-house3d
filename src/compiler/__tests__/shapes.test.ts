import { describe, expect, test } from 'vitest';
import { seeded } from '../shapes.js';

// the first four draws of kit.js seeded() (house3d/scene/kit.js) for two keys, read from v1 itself
describe('seeded', () => {
  test.each([
    ['neighbour 0', [0.9871904903557152, 0.9843448009341955, 0.04834539256989956, 0.40392341068945825]],
    ['tree 3', [0.8592613304499537, 0.7551051762420684, 0.5867026913911104, 0.3442766258958727]],
  ] as const)('gives v1\'s sequence for "%s"', (key, want) => {
    const r = seeded(key);
    expect(want.map(() => r())).toEqual(want);
  });
});
