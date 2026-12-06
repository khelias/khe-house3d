// What a theme is: how a compiled scene's roles are dressed. The assembler asks it for one
// material per fill batch and one per edge batch, and hands each band's fade as a shared node
// uniform the material reads, so a fade never clones a material.
import { uniform } from 'three/tsl';
import type { Material, UniformNode } from 'three/webgpu';
import type { MaterialRole } from '../compiler/types.js';

/** A band's fade, 0 (gone) to 1 (shown), shared by every material of that band. */
export type Fade = UniformNode<'float', number>;

export interface Theme {
  /** Opaque at rest: its materials turn `transparent` on only while a band's fade is between 0 and 1. */
  readonly opaqueAtRest: boolean;
  /** Whether it draws a part flagged decor, or edges. */
  draws(item: { decor: boolean }): boolean;
  /** Two roles sharing a key share a material (per band). */
  materialKey(role: MaterialRole, band: number): string;
  edgeKey(band: number): string;
  material(role: MaterialRole, band: number, fade: Fade): Material;
  edgeMaterial(band: number, fade: Fade): Material;
  /** Frees every material it made, for every scene. */
  dispose(): void;
}

/** A new fade, shown (1). */
export const newFade = (): Fade => uniform(1);
