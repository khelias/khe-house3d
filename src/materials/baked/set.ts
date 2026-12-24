// A baked set as scripts/house3d-bake-light.sh writes it (ADR-003): geo.json (what the parts are), geo.bin
// (their vertices) and one lightmap per part and state. Read once, checked here, so the theme can trust it.
import { BufferAttribute, BufferGeometry } from 'three';

/** What is baked: by day, at night with every room lit, and at night with the rooms dark. */
export const BAKED_STATES = ['day', 'night', 'dark'] as const;
export type BakedState = (typeof BAKED_STATES)[number];

/** Added to a room's number where a surface only takes its light through a window: it glows with the room and takes no tint. */
export const OUTSIDE = 64;

export type BakedLayer = 'future' | 'surroundings';

export interface BakedPart {
  n: number;
  lo: readonly [number, number, number];
  hi: readonly [number, number, number];
  pos: number;
  uv: number;
  room: number;
  idx: number;
  idxN: number;
  /** False: the engine draws it live (glass), so it has no lightmap. */
  baked: boolean;
}

export interface BakedHead {
  format: 1;
  /** The card model's hash (`house3d model --card --hash`) the set was made from. */
  model: string;
  /** The season it was baked in, `bare` being winter without its snow; a set without one is winter's. */
  season?: 'winter' | 'bare' | 'spring' | 'summer' | 'autumn';
  /** The layers baked in beside the lot itself: Tulevik's items, the neighbours as plain blocks. */
  holds?: readonly BakedLayer[];
  parts: Record<string, BakedPart>;
  /** The plinth's plan, [x0, x1, z0, z1] in metres: what the home view frames. */
  plinth: readonly [number, number, number, number];
  /** The floor's colour far from the house by day and by night, sRGB 0 to 1: the page round the view. */
  bg: { day: readonly [number, number, number]; night: readonly [number, number, number] };
}

/** Where a set's file is: under a folder, or as a consumer answers (Home Assistant signs each address). */
export type BakedSource = string | ((file: string) => string | Promise<string>);

export const bakedUrl = async (source: BakedSource, file: string): Promise<string> =>
  typeof source === 'string' ? `${source.replace(/\/?$/, '/')}${file}` : source(file);

/** The lightmap files of a part, `open` for the house with its roof off. */
export const lightmap = (part: string, state: BakedState, open = false): string => `${part}-${state}${open ? '-open' : ''}.ktx2`;

export function checkHead(head: unknown): BakedHead {
  const h = head as Partial<BakedHead> | null;
  if (!h || h.format !== 1 || typeof h.model !== 'string' || !h.parts?.house || !h.parts.lid || !h.bg || !h.plinth) throw new Error('not a baked set this engine reads (geo.json)');
  return h as BakedHead;
}

/** One part's vertices from geo.bin, in the model's metres; copies, so the file's memory can go. */
export function partGeometry(bin: ArrayBuffer, p: BakedPart): BufferGeometry {
  const { n, lo, hi } = p, pos = new Uint16Array(bin, p.pos, n * 4), uv = new Uint16Array(bin, p.uv, n * 2), room = new Int8Array(bin, p.room, n);
  const at = new Float32Array(n * 3), st = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) at[i * 3 + k] = lo[k]! + (pos[i * 4 + k]! / 65535) * (hi[k]! - lo[k]!);
    st[i * 2] = uv[i * 2]! / 65535;
    // the pictures are stored top row first
    st[i * 2 + 1] = 1 - uv[i * 2 + 1]! / 65535;
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(at, 3));
  g.setAttribute('uv', new BufferAttribute(st, 2));
  g.setAttribute('room', new BufferAttribute(Float32Array.from(room), 1));
  g.setIndex(new BufferAttribute(new Uint32Array(bin, p.idx, p.idxN).slice(), 1));
  g.computeBoundingSphere();
  return g;
}
