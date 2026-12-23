// What a theme is: how a compiled scene's material classes are dressed. The theme declares the
// compiler's options (its class of each role, decor, edges, replaced props); the assembler asks
// it for one material per fill batch and one per edge batch, and hands each band's fade as a
// shared node uniform the material reads, so a fade never clones a material.
import type { Box3, BufferGeometry, Color, Mesh } from 'three';
import { uniform } from 'three/tsl';
import type { Material, UniformNode } from 'three/webgpu';
import type { Batch, CompiledScene, CompileOptions, Finish, GroupId, MaterialRole, Season } from '../compiler/index.js';

/** One part of a prop model (a glTF material): its geometry in the model's own space, with position and normal, uv optional. */
export interface PropPart {
  name: string;
  geometry: BufferGeometry;
  /** Drawn by this role's class material in the role's colour, merged with other kinds' parts of that class; else by the theme's prop material. */
  role?: MaterialRole;
}

/** A model the theme draws at a compiler slot: fitted by its box (the parts' union) and stood on the slot by its foot. */
export interface PropModel {
  parts: readonly PropPart[];
  box: Box3;
}

/** A band's fade, 0 (gone) to 1 (shown), shared by every material of that band. */
export type Fade = UniformNode<'float', number>;

/** A mesh of the theme's own, shown, lifted and moved as the compiler's batches of its group, band and mover are. */
export interface ExtraMesh {
  mesh: Mesh;
  group: GroupId;
  band: number;
  mover?: string;
  /** Its render order while its band fades, when that is not the one it has at rest. */
  fadingOrder?: number;
  /** Stands in a tap's way, as no compiled batch does it for it. */
  blocks?: true;
}

/** The layer of the batches a theme does not draw: a tap's ray still meets them, the camera does not. */
export const PICK_LAYER = 1;

export interface Theme {
  /** Opaque at rest: its materials turn `transparent` on only while a band's fade is between 0 and 1 (those flagged `userData.alwaysTransparent` stay so). */
  readonly opaqueAtRest: boolean;
  /** What it asks of the compiler: its class of each role, whether it draws decor and edges, the kinds it replaces. */
  readonly compile: CompileOptions;
  /** Two classes sharing a key share a material (per band). */
  materialKey(cls: string, band: number, finish: Finish): string;
  edgeKey(band: number): string;
  material(cls: string, band: number, fade: Fade, finish: Finish): Material;
  edgeMaterial(band: number, fade: Fade): Material;
  /** The linear colour a role's vertices are multiplied by (the material reads `vertexColor`); absent when the material carries the colour. `group` is the batch's. */
  roleColor?(role: MaterialRole, finish: Finish, group?: GroupId): Color;
  /** The model of a kind it replaces (`compile.replace`); none draws nothing at that kind's slots. */
  prop?(kind: string): PropModel | undefined;
  /** Two prop parts sharing a key share a material; required with `prop` for parts without a role. */
  propMaterialKey?(kind: string, part: string, band: number, finish: Finish): string;
  propMaterial?(kind: string, part: string, band: number, fade: Fade, finish: Finish): Material;
  /** Maximum rooms supported by the theme's room-tint uniform array; assembleScene throws when a model has more. */
  readonly roomCap?: number;
  /** Updates one room's tint and night glow (warm, hover, selection, glow), 0 to 1. */
  setRoomState?(index: number, warm: number, hover: number, selection: number, glow: number): void;
  /** Maximum glow driver slots supported by the theme; assembleScene throws when a scene has more. */
  readonly driverCap?: number;
  /** Updates one glow driver slot (0 is `'night'`, 1+ are fixture and door refs), 0 to 1. */
  setDriver?(index: number, value: number): void;
  /** False for a batch that only answers taps; absent, every batch is drawn. */
  drawn?(batch: Pick<Batch, 'class' | 'group'>): boolean;
  /** The render order of a batch, 0 when absent. */
  order?(batch: Pick<Batch, 'band'>): number;
  /** The one season it draws; absent, it follows the viewer's. */
  readonly season?: Season;
  /** The model's layers drawn into it, on for good; absent, it draws what it is given. */
  readonly holds?: readonly GroupId[];
  /** Meshes the theme brings itself. */
  extra?(compiled: CompiledScene, fadeOf: (band: number) => Fade): ExtraMesh[];
  /** What the first frame did not need, loaded after it; `changed` draws again. */
  afterFirstFrame?(changed: () => void): Promise<void>;
  /** Frees every material it made, for every scene. */
  dispose(): void;
}

/** A new fade, shown (1). */
export const newFade = (): Fade => uniform(1);
