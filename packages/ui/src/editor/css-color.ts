const HEX_DIGITS_RE = /^#[\da-f]+$/i;
const CSS_MANTISSA_RE = /^[+-]?(?:\d+|\d*\.\d+)$/;
const CSS_EXPONENT_RE = /^[+-]?\d+$/;
const FUNC_RE = /^([a-z]+)\(([^()]+)\)$/i;

const ANGLE_UNITS: readonly (readonly [string, number])[] = [
  ["deg", 1],
  ["grad", 0.9],
  ["rad", 180 / Math.PI],
  ["turn", 360],
];

const toHexByte = (value: number): string =>
  Math.round(Math.max(0, Math.min(255, value)))
    .toString(16)
    .padStart(2, "0");

const formatHex = (channels: {
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly alpha: number | undefined;
}): string => {
  const base = `#${toHexByte(channels.r)}${toHexByte(channels.g)}${toHexByte(channels.b)}`;
  return channels.alpha === undefined ? base : `${base}${toHexByte(channels.alpha * 255)}`;
};

const parseFinite = (raw: string): null | number => {
  const [mantissa = "", exponent, extra] = raw.split(/e/i, 3);
  if (
    extra !== undefined ||
    !CSS_MANTISSA_RE.test(mantissa) ||
    (exponent !== undefined && !CSS_EXPONENT_RE.test(exponent))
  ) {
    return null;
  }
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
};

const parseAlpha = (raw: string): null | number => {
  const trimmed = raw.trim();
  if (trimmed === "none") {
    return 0;
  }
  const isPercent = trimmed.endsWith("%");
  const value = parseFinite(isPercent ? trimmed.slice(0, -1) : trimmed);
  if (value === null) {
    return null;
  }
  const normalized = isPercent ? value / 100 : value;
  return Math.max(0, Math.min(1, normalized));
};

const parseHexColor = (trimmed: string): null | string => {
  if (!HEX_DIGITS_RE.test(trimmed)) {
    return null;
  }
  const digits = trimmed.slice(1).toLowerCase();
  if (digits.length === 6 || digits.length === 8) {
    return `#${digits}`;
  }
  if (digits.length === 3 || digits.length === 4) {
    return `#${digits.replaceAll(/[\da-f]/g, "$&$&")}`;
  }
  return null;
};

const parseUnitScaled = (raw: string, percentScale: number): null | number => {
  const trimmed = raw.trim();
  if (trimmed === "none") {
    return 0;
  }
  if (!trimmed.endsWith("%")) {
    return parseFinite(trimmed);
  }
  const percent = parseFinite(trimmed.slice(0, -1));
  return percent === null ? null : (percent / 100) * percentScale;
};

const splitRgbArgs = (
  body: string,
): null | { readonly channels: readonly string[]; readonly alphaToken: string | undefined } => {
  if (body.includes("/")) {
    const slashParts = body.split("/");
    if (slashParts.length !== 2) {
      return null;
    }
    const [rgbPart = "", alphaPart = ""] = slashParts;
    const channels = rgbPart.trim().split(/\s+/);
    return channels.length === 3 ? { channels, alphaToken: alphaPart.trim() } : null;
  }
  const parts = body.trim().split(/[\s,]+/);
  if (parts.length === 3) {
    return { channels: parts, alphaToken: undefined };
  }
  return parts.length === 4 ? { channels: parts.slice(0, 3), alphaToken: parts[3] } : null;
};

const parseRgbColor = (body: string): null | string => {
  const split = splitRgbArgs(body);
  if (split === null) {
    return null;
  }
  const r = parseUnitScaled(split.channels[0] ?? "", 255);
  const g = parseUnitScaled(split.channels[1] ?? "", 255);
  const b = parseUnitScaled(split.channels[2] ?? "", 255);
  const alpha = split.alphaToken === undefined ? undefined : parseAlpha(split.alphaToken);
  return r === null || g === null || b === null || alpha === null
    ? null
    : formatHex({ r, g, b, alpha });
};

const parseAngleDegrees = (raw: string): null | number => {
  const trimmed = raw.trim().toLowerCase();
  if (trimmed === "none") {
    return 0;
  }
  for (const [unit, scale] of ANGLE_UNITS) {
    if (trimmed.endsWith(unit)) {
      const value = parseFinite(trimmed.slice(0, -unit.length));
      return value === null ? null : value * scale;
    }
  }
  return parseFinite(trimmed);
};

const linearToSrgbByte = (channel: number): number => {
  const clamped = Math.max(0, Math.min(1, channel));
  const encoded = clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * clamped ** (1 / 2.4) - 0.055;
  return encoded * 255;
};

type LinearRgb = readonly [number, number, number];

const toLinearRgb = (lightness: number, chroma: number, hue: number): LinearRgb => {
  const a = chroma * Math.cos(hue);
  const b = chroma * Math.sin(hue);
  const lPrime = lightness + 0.3963377774 * a + 0.2158037573 * b;
  const mPrime = lightness - 0.1055613458 * a - 0.0638541728 * b;
  const sPrime = lightness - 0.0894841775 * a - 1.291485548 * b;
  const lCube = lPrime ** 3;
  const mCube = mPrime ** 3;
  const sCube = sPrime ** 3;

  const rLin = 4.0767416621 * lCube - 3.3077115913 * mCube + 0.2309699292 * sCube;
  const gLin = -1.2684380046 * lCube + 2.6097574011 * mCube - 0.3413193965 * sCube;
  const bLin = -0.0041960863 * lCube - 0.7034186147 * mCube + 1.707614701 * sCube;

  return [rLin, gLin, bLin];
};

const isInGamut = (rgb: LinearRgb): boolean =>
  rgb.every((channel) => channel >= -1e-7 && channel <= 1 + 1e-7);

const mapToSrgb = (lightness: number, chroma: number, hue: number): LinearRgb => {
  const rgb = toLinearRgb(lightness, chroma, hue);
  if (isInGamut(rgb)) {
    return rgb;
  }
  // All sRGB colors have OKLCH chroma below 0.5. Search at fixed lightness and hue.
  let low = 0;
  let high = Math.min(chroma, 0.5);
  for (let i = 0; i < 20; i += 1) {
    const mid = (low + high) / 2;
    if (isInGamut(toLinearRgb(lightness, mid, hue))) {
      low = mid;
    } else {
      high = mid;
    }
  }
  return toLinearRgb(lightness, low, hue);
};

const oklchToHex = (input: {
  readonly l: number;
  readonly c: number;
  readonly hDeg: number;
  readonly alpha: number | undefined;
}): string => {
  const [r, g, b] = mapToSrgb(input.l, input.c, ((input.hDeg % 360) * Math.PI) / 180);
  return formatHex({
    r: linearToSrgbByte(r),
    g: linearToSrgbByte(g),
    b: linearToSrgbByte(b),
    alpha: input.alpha,
  });
};

const parseOklchChannels = (
  lchPart: string,
): null | { readonly l: number; readonly c: number; readonly hDeg: number } => {
  const tokens = lchPart.trim().split(/\s+/);
  if (tokens.length !== 3) {
    return null;
  }
  const l = parseUnitScaled(tokens[0] ?? "", 1);
  const c = parseUnitScaled(tokens[1] ?? "", 0.4);
  const hDeg = parseAngleDegrees(tokens[2] ?? "");
  return l === null || c === null || hDeg === null
    ? null
    : { l: Math.max(0, Math.min(1, l)), c: Math.max(0, c), hDeg };
};

const parseOklchColor = (body: string): null | string => {
  const slashParts = body.split("/");
  if (slashParts.length > 2) {
    return null;
  }
  const [lchPart = "", alphaPart] = slashParts;
  const channels = parseOklchChannels(lchPart);
  const alpha = alphaPart === undefined ? undefined : parseAlpha(alphaPart);
  return channels === null || alpha === null ? null : oklchToHex({ ...channels, alpha });
};

/** Converts CSS #hex, rgb()/rgba(), and oklch() color strings into Monaco #rrggbb/#rrggbbaa hex. */
export const normalizeCssColor = (raw: string): null | string => {
  const trimmed = raw.trim();
  if (trimmed.startsWith("#")) {
    return parseHexColor(trimmed);
  }
  const match = FUNC_RE.exec(trimmed);
  if (match === null) {
    return null;
  }
  const fnName = (match[1] ?? "").toLowerCase();
  const body = match[2] ?? "";
  if (fnName === "rgb" || fnName === "rgba") {
    return parseRgbColor(body);
  }
  return fnName === "oklch" ? parseOklchColor(body) : null;
};
