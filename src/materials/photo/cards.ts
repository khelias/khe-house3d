// Foto's card class: the leaf, hedge, bare-twig, thuja-needle, fern-frond and grass-tuft cards as layers of one
// compressed array texture, joined at run time from the card KTX2s (all one size and level count, so the card class
// is one material however many kinds of card a scene draws: Foto's 40-material limit, ADR-002 point 8).
import { CompressedArrayTexture, type CompressedTexture, type Texture } from 'three';
import type { MaterialRole } from '../../compiler/index.js';

/** A card file and the alpha it is cut at: the twigs cut lower, so their thin twigs hold together further into the mipmaps (v1 CARD_KINDS). The array's layers are in this order. */
const LAYERS = [
  { file: 'twig.ktx2', cut: 0.5 },
  { file: 'hedge-twig.ktx2', cut: 0.5 },
  { file: 'bare-twig.ktx2', cut: 0.3 },
  { file: 'thuja-needles.ktx2', cut: 0.5 },
  { file: 'fern-fronds.ktx2', cut: 0.5 },
  { file: 'tuft.ktx2', cut: 0.5 },
] as const;
export const CARD_FILES: readonly string[] = LAYERS.map((l) => l.file);

/** Each card role's layer of the array (the bare and the birch twig share one). */
const CARD_LAYER = { leafCard: 0, hedgeCard: 1, hedgeWinter: 1, bareCard: 2, birchCard: 2, needleCard: 3, frondCard: 4, tuft: 5 } as const satisfies Partial<Record<MaterialRole, number>>;
export type CardRole = keyof typeof CARD_LAYER;
export const CARD_ROLES = Object.keys(CARD_LAYER) as CardRole[];

/** A card role's layer and the alpha it is cut at. */
export const CARD_OF = (role: CardRole): { layer: number; cut: number } => ({ layer: CARD_LAYER[role], cut: LAYERS[CARD_LAYER[role]].cut });

/**
 * The card files joined into one array texture, or null when one is missing or they do not agree (compressed,
 * the same format, size and level count: the loader transcodes alike what is encoded alike).
 */
export function cardArray(textures: Readonly<Record<string, Texture>>): CompressedArrayTexture | null {
  const layers = CARD_FILES.map((f) => textures[f] as CompressedTexture | undefined);
  if (layers.some((t) => !t || !t.isCompressedTexture || !t.mipmaps.length)) return null;
  const all = layers as CompressedTexture[], first = all[0]!, { width, height } = first.mipmaps[0]!;
  const agree = all.every((t) => t.format === first.format && t.type === first.type && t.mipmaps.length === first.mipmaps.length
    && t.mipmaps.every((m, l) => m.width === first.mipmaps[l]!.width && m.height === first.mipmaps[l]!.height && (m.data as Uint8Array).byteLength === (first.mipmaps[l]!.data as Uint8Array).byteLength));
  if (!agree) return null;
  // each level is the layers' data one after the other
  const mipmaps = first.mipmaps.map((m, l) => {
    const data = new Uint8Array(all.reduce((n, t) => n + (t.mipmaps[l]!.data as Uint8Array).byteLength, 0));
    let at = 0;
    for (const t of all) {
      const part = t.mipmaps[l]!.data as Uint8Array;
      data.set(part, at);
      at += part.byteLength;
    }
    return { data, width: m.width, height: m.height };
  });
  const array = new CompressedArrayTexture(mipmaps, width, height, all.length, first.format, first.type);
  array.colorSpace = first.colorSpace;
  array.minFilter = first.minFilter;
  array.magFilter = first.magFilter;
  array.anisotropy = first.anisotropy;
  array.generateMipmaps = false;
  array.needsUpdate = true;
  return array;
}
