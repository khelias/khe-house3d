// What a procedural pattern gives a lit material: nodes of the surface's UV (and world position),
// read by RealTheme and PhotoTheme alike. Grey shades multiply the vertex colour (the role colour
// times the builders' shade), so a pattern never changes a model's colour, only its texture.
import type { Node } from 'three/webgpu';

export interface Pattern {
  /** A vec3 multiplier of the colour (grey shades, the pattern's mean near what v1's texture had). */
  color?: Node<'vec3'>;
  /** A float multiplier of the opacity (the wire mesh's veil). */
  alpha?: Node<'float'>;
  /** A tangent-space normal (the water's ripples). */
  normal?: Node<'vec3'>;
  /** The material stays transparent whatever the fade (it has an alpha pattern). */
  transparent?: boolean;
}
