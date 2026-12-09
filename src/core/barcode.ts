import { render, drawingSVG, type RenderOptions } from "@bwip-js/generic";
import { catalog, validateDesign, xml, type Design } from "./model";
export function checkDigit(body: string) {
  if (!/^\d+$/.test(body)) throw Error("Use digits only.");
  let sum = 0;
  for (let i = body.length - 1, w = 3; i >= 0; i--, w = 4 - w)
    sum += Number(body[i]) * w;
  return String((10 - (sum % 10)) % 10);
}
export function prepareData(d: Design) {
  const type = catalog.find((t) => t.id === d.type)!;
  let data = d.data;
  if (d.hexInput) {
    if (!/^(?:[0-9a-f]{2}\s*)+$/i.test(data))
      throw Error("Hex input needs complete byte pairs, e.g. 41 42 43.");
    data = data
      .replace(/\s/g, "")
      .match(/../g)!
      .map((h) => String.fromCharCode(parseInt(h, 16)))
      .join("");
  }
  if (!data.length) throw Error("Enter data to create a barcode.");
  if (type.digits) {
    if (
      !/^\d+$/.test(data) ||
      ![type.digits - 1, type.digits].includes(data.length)
    )
      throw Error(
        `Enter ${type.digits - 1} digits, or ${type.digits} with a check digit.`,
      );
    const digit = checkDigit(
      data.length === type.digits ? data.slice(0, -1) : data,
    );
    if (data.length === type.digits - 1) data += digit;
    else if (data.at(-1) !== digit)
      throw Error(`Check digit should be ${digit}.`);
  }
  return data;
}
function contrast(a: string, b: string) {
  const lum = (h: string) => {
    const v = h
      .slice(1)
      .match(/../g)!
      .map((x) => parseInt(x, 16) / 255)
      .map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
    return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
  };
  const l = [lum(a), lum(b)].sort((x, y) => y - x);
  return (l[0] + 0.05) / (l[1] + 0.05);
}
/** Width of one character in em, a little generous so text never spills. */
export function glyph(ch: string) {
  const c = ch.codePointAt(0)!;
  if (c > 0xffff) return 1.1;
  if (c >= 0x2e80 && c <= 0xffef && !(c >= 0xfb1d && c <= 0xfdff)) return 1.05;
  if (".,:;'|!iljI ".includes(ch)) return 0.34;
  if ("()[]{}-/\\\"ftr".includes(ch)) return 0.42;
  if ("mwMW@%".includes(ch)) return 0.95;
  if (/[A-Z0-9]/.test(ch)) return 0.7;
  return 0.6;
}
export const textWidth = (text: string, size: number) =>
  [...text].reduce((n, ch) => n + glyph(ch), 0) * size;
/** Breaks text into lines no wider than max: at spaces first, inside a word only when it must. */
export function wrapText(text: string, size: number, max: number) {
  const lines: string[] = [];
  for (const paragraph of text.split(/\r?\n/)) {
    let line = "";
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const joined = line ? line + " " + word : word;
      if (textWidth(joined, size) <= max) {
        line = joined;
        continue;
      }
      if (line) lines.push(line);
      line = "";
      for (const ch of word) {
        if (line && textWidth(line + ch, size) > max) {
          lines.push(line);
          line = "";
        }
        line += ch;
      }
    }
    lines.push(line);
  }
  return lines;
}
/** The space a label offers its symbol, in millimetres. */
export interface LabelBox {
  widthMm: number;
  heightMm: number;
}
/**
 * A label with words only. The largest type that fits the label is chosen,
 * and the words flow onto as many lines as that needs.
 */
function textSymbol(d: Design, box: LabelBox) {
  const text = d.data.trim();
  if (!text) throw Error("Enter the text for the label.");
  const sideways = d.rotation === 90 || d.rotation === 270;
  const mm = (v: number) => Math.floor((v * d.dpi) / 25.4);
  const width = mm((sideways ? box.heightMm : box.widthMm) - 2);
  const height = mm((sideways ? box.widthMm : box.heightMm) - 2);
  if (width < 8 || height < 8) throw Error("The label is too small for text.");
  const padX = Math.min(mm(d.quietX), width / 4),
    padY = Math.min(mm(d.quietY), height / 4);
  const room = { w: width - 2 * padX, h: height - 2 * padY };
  const leading = 1.18;
  const smallest = (4 * d.dpi) / 72;
  let size = Math.min(room.h, (96 * d.dpi) / 72);
  let lines = wrapText(text, size, room.w);
  const fits = () =>
    lines.length * size * leading <= room.h &&
    lines.every((l) => textWidth(l, size) <= room.w);
  while (!fits() && size > smallest) {
    size = Math.max(smallest, size * 0.96);
    lines = wrapText(text, size, room.w);
  }
  if (!fits())
    throw Error(
      "The text does not fit on the label. Shorten it or choose a larger label.",
    );
  const anchor = { left: "start", center: "middle", right: "end" }[d.textAlign];
  const x = { left: padX, center: width / 2, right: width - padX }[d.textAlign];
  const top = (height - lines.length * size * leading) / 2;
  const body = lines
    .map(
      (l, i) =>
        `<text x="${x}" y="${top + (i + 0.5) * size * leading}" dominant-baseline="central" text-anchor="${anchor}" fill="${d.foreground}" font-family="Arial,sans-serif" font-size="${size}">${xml(l)}</text>`,
    )
    .join("");
  return { inner: body, width, height };
}
export function encode(
  d: Design,
  box: LabelBox = { widthMm: 60, heightMm: 30 },
) {
  validateDesign(d);
  const type = catalog.find((t) => t.id === d.type)!;
  if (d.type === "text") {
    const t = textSymbol(d, box);
    let { inner, width, height } = t;
    if (d.rotation === 90) {
      inner = `<g transform="translate(${height} 0) rotate(90)">${inner}</g>`;
      [width, height] = [height, width];
    } else if (d.rotation === 180)
      inner = `<g transform="translate(${width} ${height}) rotate(180)">${inner}</g>`;
    else if (d.rotation === 270) {
      inner = `<g transform="translate(0 ${width}) rotate(-90)">${inner}</g>`;
      [width, height] = [height, width];
    }
    return {
      svg: `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${(width * 25.4) / d.dpi}mm" height="${(height * 25.4) / d.dpi}mm" viewBox="0 0 ${width} ${height}"><rect width="100%" height="100%" fill="${d.background}"/>${inner}</svg>`,
      width,
      height,
      widthMm: (width * 25.4) / d.dpi,
      heightMm: (height * 25.4) / d.dpi,
      data: d.data.trim(),
      actualModule: 0,
      pixelsPerModule: 0,
      warnings: [] as string[],
    };
  }
  const data = prepareData(d);
  let advanced: Record<string, string | number | boolean>;
  try {
    advanced = JSON.parse(d.options);
  } catch {
    throw Error("Advanced options must be valid JSON.");
  }
  if (
    !advanced ||
    Array.isArray(advanced) ||
    typeof advanced !== "object" ||
    Object.entries(advanced).some(
      ([k, v]) =>
        !/^[a-z][a-z0-9]*$/i.test(k) ||
        !["string", "number", "boolean"].includes(typeof v) ||
        (typeof v === "number" && !Number.isFinite(v)),
    )
  )
    throw Error(
      "Advanced options need simple option names and string, number or boolean values.",
    );
  const pixelsPerModule = Math.max(1, Math.round((d.module * d.dpi) / 25.4));
  const actualModule = (pixelsPerModule * 25.4) / d.dpi;
  // bwip scale is in pixels per nominal module; physical dimensions come from the target DPI.
  const scale = pixelsPerModule;
  const options = {
    ...type.options,
    ...advanced,
    bcid: d.type,
    text: data,
    scale,
    ...(type.adjustableHeight
      ? { height: (d.height * d.dpi) / (72 * scale) }
      : {}),
    includetext: d.showText && type.showTextOption,
    textsize: (d.textSize * d.dpi) / (72 * scale),
    textxalign: d.textAlign,
    barcolor: d.foreground.slice(1),
    backgroundcolor: d.background.slice(1),
    textcolor: d.foreground.slice(1),
    paddingleft: (d.quietX * d.dpi) / (25.4 * scale),
    paddingright: (d.quietX * d.dpi) / (25.4 * scale),
    paddingtop: (d.quietY * d.dpi) / (25.4 * scale),
    paddingbottom: (d.quietY * d.dpi) / (25.4 * scale),
    inkspread: (d.reduction * d.dpi) / (25.4 * scale),
    dotty: d.dotty,
    includecheck: d.includeCheck,
    parse: d.parseEscapes,
    parsefnc: d.parseEscapes,
    binarytext: d.hexInput,
  } as RenderOptions;
  let svg: string;
  try {
    svg = render(options, drawingSVG());
  } catch (e) {
    throw Error(
      (e instanceof Error ? e.message : String(e)).replace(
        /^bwipp\.[^:]+:\s*/,
        "",
      ),
    );
  }
  const match = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg);
  if (!match) throw Error("Encoder returned an invalid image.");
  let width = +match[1],
    height = +match[2];
  if (width * height > 40_000_000 || width > 24000 || height > 24000)
    throw Error("Image too large; reduce DPI or content.");
  const fontpx = (d.textSize * d.dpi) / 72;
  const captionHeight = fontpx * 1.55;
  const top = d.captionAbove ? captionHeight : 0,
    bottom = d.captionBelow ? captionHeight : 0;
  let inner = svg.replace(/^.*?<svg[^>]*>/s, "").replace(/<\/svg>\s*$/, "");
  if (d.logo) {
    if (!["qrcode", "azteccode", "datamatrix"].includes(d.type))
      throw Error(
        "Logo overlays are available for QR, Aztec and Data Matrix only.",
      );
    const size = (Math.min(width, height) * d.logoPercent) / 100;
    inner += `<rect x="${(width - size) / 2 - 3}" y="${(height - size) / 2 - 3}" width="${size + 6}" height="${size + 6}" fill="${d.background}"/><image href="${d.logo}" x="${(width - size) / 2}" y="${(height - size) / 2}" width="${size}" height="${size}"/>`;
  }
  inner = `<g transform="translate(0 ${top})">${inner}</g>`;
  const caption = (text: string, y: number) =>
    `<text x="${width / 2}" y="${y}" text-anchor="middle" fill="${d.foreground}" font-family="Arial,sans-serif" font-size="${fontpx}">${xml(text)}</text>`;
  if (d.captionAbove) inner += caption(d.captionAbove, fontpx * 1.15);
  if (d.captionBelow)
    inner += caption(d.captionBelow, top + height + fontpx * 1.15);
  height += top + bottom;
  if (d.rotation === 90) {
    inner = `<g transform="translate(${height} 0) rotate(90)">${inner}</g>`;
    [width, height] = [height, width];
  } else if (d.rotation === 180)
    inner = `<g transform="translate(${width} ${height}) rotate(180)">${inner}</g>`;
  else if (d.rotation === 270) {
    inner = `<g transform="translate(0 ${width}) rotate(-90)">${inner}</g>`;
    [width, height] = [height, width];
  }
  const warnings: string[] = [];
  if (contrast(d.foreground, d.background) < 4.5)
    warnings.push(
      "Low color contrast. Prefer dark bars on a light background.",
    );
  if (
    d.quietX < actualModule * (type.twoDimensional ? 4 : 10) ||
    d.quietY < (type.twoDimensional ? 4 : 1) * actualModule
  )
    warnings.push(
      "Small quiet zone. Check the requirements for this barcode format.",
    );
  if (d.logo || d.dotty || d.reduction)
    warnings.push(
      "Custom styling changes scan reliability. Test the exported and printed barcode.",
    );
  if (Math.abs(actualModule - d.module) > 0.005)
    warnings.push(
      `Module width aligned to ${pixelsPerModule} printer dots (${actualModule.toFixed(3)} mm).`,
    );
  svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${(width * 25.4) / d.dpi}mm" height="${(height * 25.4) / d.dpi}mm" viewBox="0 0 ${width} ${height}"><rect width="100%" height="100%" fill="${d.background}"/>${inner}</svg>`;
  return {
    svg,
    width,
    height,
    widthMm: (width * 25.4) / d.dpi,
    heightMm: (height * 25.4) / d.dpi,
    data,
    actualModule,
    pixelsPerModule,
    warnings,
  };
}
