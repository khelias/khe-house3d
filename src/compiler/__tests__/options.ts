// Compile options for the compiler's own tests, which are theme-free: a class per role, decor and edges on.
import type { Finish } from '../finish.js';
import type { CompileOptions } from '../types.js';

export const BY_ROLE: CompileOptions = { classOf: (role) => role, decor: true, edges: true };
/** What a theme that draws no decor and outlines every solid asks for, with one class. */
export const WIREFRAME: CompileOptions = { classOf: () => 'all', decor: false, edges: true };
export const PLAIN_FINISH: Finish = {
  cladding: { pattern: 'plain' }, roof: { pattern: 'plain' },
  trims: { openings: false, corners: false, base: false, fascia: false }, base: { height: 0.12 }, surfaces: {},
};
