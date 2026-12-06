const HEX_DIGITS_RE = /^#[\da-f]+$/i;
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
  if (raw.length === 0) {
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

const oklchToHex = (input: {
  readonly l: number;
  readonly c: number;
  readonly hDeg: number;
  readonly alpha: number | undefined;
}): string => {
  const hRad = (input.hDeg * Math.PI) / 180;
  const a = input.c * Math.cos(hRad);
  const b = input.c * Math.sin(hRad);

  const lPrime = input.l + 0.3963377774 * a + 0.2158037573 * b;
  const mPrime = input.l - 0.1055613458 * a - 0.0638541728 * b;
  const sPrime = input.l - 0.0894841775 * a - 1.291485548 * b;

  const lCube = lPrime ** 3;
  const mCube = mPrime ** 3;
  const sCube = sPrime ** 3;

  const rLin = 4.0767416621 * lCube - 3.3077115913 * mCube + 0.2309699292 * sCube;
  const gLin = -1.2684380046 * lCube + 2.6097574011 * mCube - 0.3413193965 * sCube;
  const bLin = -0.0041960863 * lCube - 0.7034186147 * mCube + 1.707614701 * sCube;

  return formatHex({
    r: linearToSrgbByte(rLin),
    g: linearToSrgbByte(gLin),
    b: linearToSrgbByte(bLin),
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
