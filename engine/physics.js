// Travel times and shaking. Simple on purpose: one crust layer, point source.
export const VP = 6.1, VS = 3.5, DEPTH = 10, P_FRACTION = .2;    // P_FRACTION: early P peak as a share of the S peak (assumption)
const D = Math.PI / 180;
export function dist(a, b, c, d) { const s = Math.sin((c - a) * D / 2) ** 2 + Math.cos(a * D) * Math.cos(c * D) * Math.sin((d - b) * D / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(s))); }
export const tP = (km, z = DEPTH) => Math.hypot(km, z) / VP, tS = (km, z = DEPTH) => Math.hypot(km, z) / VS;
// Atkinson & Wald (2007) intensity prediction, California coefficients
export function mmi(M, km, z = DEPTH) { const R = Math.hypot(km, z, 14), l = Math.log10(R), B = R > 30 ? Math.log10(R / 30) : 0;
  return Math.min(10, 12.27 + 2.27 * (M - 6) + .1304 * (M - 6) ** 2 - 1.3 * l - .000707 * R + 1.95 * B - .577 * M * l); }
// Worden et al. (2012) intensity <-> peak ground acceleration (returned in g)
export const pga = I => 10 ** (I < 4.22 ? (I - 1.78) / 1.55 : (I + 1.6) / 3.7) / 981;
export const mmiFromPga = g => { const l = Math.log10(Math.max(g * 981, 1e-6)); return l <= 1.57 ? 1.78 + 1.55 * l : -1.6 + 3.7 * l; };
// the same formula turned around: which magnitude gives this intensity here (a quadratic in M - 6)
export function magFrom(I, km, z = DEPTH) { const R = Math.sqrt(km * km + z * z + 196), l = Math.log10(R), B = R > 30 ? Math.log10(R / 30) : 0, b = 2.27 - .577 * l, c = 12.27 - 1.3 * l - .000707 * R + 1.95 * B - 3.462 * l - I;
  return Math.max(2, Math.min(9, 6 + (Math.sqrt(Math.max(0, b * b - .5216 * c)) - b) / .2608)); }
