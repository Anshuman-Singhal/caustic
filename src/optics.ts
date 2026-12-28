// The physics: refractive index as a function of wavelength, Fresnel
// reflectance at an interface, and wavelength-to-color conversion for
// rendering. Everything here is a textbook formula with no fitted hacks,
// so the tests can check it against known values.

export interface Material {
  name: string;
  /** Cauchy coefficient A: index at infinite wavelength. */
  a: number;
  /** Cauchy coefficient B in um^2: how strongly index rises toward blue. */
  b: number;
}

/**
 * Cauchy's equation, n(lambda) = A + B / lambda^2 with lambda in microns.
 * It is an empirical fit, but a good one in the visible band, and it is the
 * entire reason a prism fans white light into a spectrum: blue sees a
 * higher index than red, so blue bends more at both faces.
 */
export function refractiveIndex(material: Material, wavelengthNm: number): number {
  const um = wavelengthNm / 1000;
  return material.a + material.b / (um * um);
}

// Coefficients for real materials (visible band fits).
export const MATERIALS: Record<string, Material> = {
  water: { name: "water", a: 1.324, b: 0.00311 },
  crown: { name: "crown glass (BK7-like)", a: 1.5046, b: 0.0042 },
  flint: { name: "flint glass (SF10-like)", a: 1.728, b: 0.01342 },
  diamond: { name: "diamond", a: 2.378, b: 0.0126 },
};

/** Index of air, treated as vacuum. The 0.0003 difference is invisible here. */
export const AIR_INDEX = 1.0;

/**
 * Fresnel reflectance for unpolarized light: the fraction of intensity
 * reflected at an interface between n1 and n2, given cos of the incidence
 * angle. The rest transmits (absent absorption).
 *
 * Two sanity anchors the tests pin down: at normal incidence this reduces
 * to ((n1 - n2) / (n1 + n2))^2, about 4% for air to crown glass, which is
 * why camera lenses need anti-reflective coatings. At grazing incidence it
 * goes to 1, which is why a lake mirrors the sky at a shallow angle.
 * Returns 1 under total internal reflection.
 */
export function fresnelReflectance(n1: number, n2: number, cosI: number): number {
  const sin2T = (n1 / n2) ** 2 * (1 - cosI * cosI);
  if (sin2T >= 1) return 1; // total internal reflection
  const cosT = Math.sqrt(1 - sin2T);
  const rs = (n1 * cosI - n2 * cosT) / (n1 * cosI + n2 * cosT);
  const rp = (n1 * cosT - n2 * cosI) / (n1 * cosT + n2 * cosI);
  return (rs * rs + rp * rp) / 2;
}

/** Critical angle in degrees for light inside `n1` hitting `n2` < n1.
 *  Beyond it, nothing transmits. Crown glass to air: about 41.2 degrees. */
export function criticalAngleDeg(n1: number, n2: number): number {
  if (n2 >= n1) return 90;
  return (Math.asin(n2 / n1) * 180) / Math.PI;
}

/**
 * Approximate RGB for a visible wavelength, after Dan Bruton's widely used
 * piecewise fit. Intensities fall off near the violet and red edges where
 * the eye is less sensitive. Returns [r, g, b] in 0..255.
 */
export function wavelengthToRgb(wavelengthNm: number): [number, number, number] {
  const w = wavelengthNm;
  let r = 0;
  let g = 0;
  let b = 0;
  if (w >= 380 && w < 440) {
    r = (440 - w) / 60;
    b = 1;
  } else if (w < 490) {
    g = (w - 440) / 50;
    b = 1;
  } else if (w < 510) {
    g = 1;
    b = (510 - w) / 20;
  } else if (w < 580) {
    r = (w - 510) / 70;
    g = 1;
  } else if (w < 645) {
    r = 1;
    g = (645 - w) / 65;
  } else if (w <= 780) {
    r = 1;
  }
  // Edge falloff so 405 nm violet and 680 nm deep red do not clip to neon.
  let falloff = 1;
  if (w < 420) falloff = 0.35 + (0.65 * (w - 380)) / 40;
  else if (w > 660) falloff = 0.35 + (0.65 * (780 - w)) / 120;
  const gamma = 0.8;
  const channel = (c: number) => Math.round(255 * Math.pow(c * falloff, gamma));
  return [channel(r), channel(g), channel(b)];
}

export function wavelengthCss(wavelengthNm: number, alpha = 1): string {
  const [r, g, b] = wavelengthToRgb(wavelengthNm);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** Wavelengths sampled when the source is "white". Seven bands is enough to
 *  read as a continuous spectrum once the beams overlap on a screen, and
 *  each band is traced honestly through the same physics. */
export const WHITE_SPECTRUM_NM = [405, 450, 490, 530, 580, 630, 680];
