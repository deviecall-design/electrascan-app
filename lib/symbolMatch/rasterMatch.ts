import { nms } from "./geometry";
import type { SampleBox, SymbolHit, SymbolRotation } from "./types";

export interface RasterMatchOptions {
  minConfidence?: number;
  excludeTitleBlock?: boolean;
}

interface GrayImage {
  data: Float32Array;
  width: number;
  height: number;
}

function clampBox(box: SampleBox, width: number, height: number): { x: number; y: number; w: number; h: number } {
  const x = Math.max(0, Math.min(width - 2, Math.round((box.x / 100) * width)));
  const y = Math.max(0, Math.min(height - 2, Math.round((box.y / 100) * height)));
  const w = Math.max(2, Math.min(width - x, Math.round((box.w / 100) * width)));
  const h = Math.max(2, Math.min(height - y, Math.round((box.h / 100) * height)));
  return { x, y, w, h };
}

function downsample(gray: Uint8Array, width: number, height: number, maxSide: number): GrayImage {
  const scale = Math.min(1, maxSide / Math.max(width, height));
  const nextW = Math.max(8, Math.round(width * scale));
  const nextH = Math.max(8, Math.round(height * scale));
  const data = new Float32Array(nextW * nextH);
  for (let y = 0; y < nextH; y += 1) {
    const srcY = Math.min(height - 1, Math.floor((y / nextH) * height));
    for (let x = 0; x < nextW; x += 1) {
      const srcX = Math.min(width - 1, Math.floor((x / nextW) * width));
      data[y * nextW + x] = gray[srcY * width + srcX];
    }
  }
  return { data, width: nextW, height: nextH };
}

function crop(image: GrayImage, box: { x: number; y: number; w: number; h: number }): GrayImage {
  const data = new Float32Array(box.w * box.h);
  for (let y = 0; y < box.h; y += 1) {
    for (let x = 0; x < box.w; x += 1) {
      data[y * box.w + x] = image.data[(box.y + y) * image.width + (box.x + x)];
    }
  }
  return { data, width: box.w, height: box.h };
}

function rotate(image: GrayImage, turns: number): GrayImage {
  const steps = ((turns % 4) + 4) % 4;
  if (steps === 0) return image;
  const width = steps % 2 === 0 ? image.width : image.height;
  const height = steps % 2 === 0 ? image.height : image.width;
  const data = new Float32Array(width * height);
  for (let y = 0; y < image.height; y += 1) {
    for (let x = 0; x < image.width; x += 1) {
      let nx = x;
      let ny = y;
      if (steps === 1) { nx = image.height - 1 - y; ny = x; }
      else if (steps === 2) { nx = image.width - 1 - x; ny = image.height - 1 - y; }
      else { nx = y; ny = image.width - 1 - x; }
      data[ny * width + nx] = image.data[y * image.width + x];
    }
  }
  return { data, width, height };
}

function mirror(image: GrayImage): GrayImage {
  const data = new Float32Array(image.data.length);
  for (let y = 0; y < image.height; y += 1) {
    for (let x = 0; x < image.width; x += 1) {
      data[y * image.width + (image.width - 1 - x)] = image.data[y * image.width + x];
    }
  }
  return { data, width: image.width, height: image.height };
}

function integral(image: GrayImage): { sum: Float64Array; stride: number } {
  const stride = image.width + 1;
  const sum = new Float64Array(stride * (image.height + 1));
  for (let y = 1; y <= image.height; y += 1) {
    let row = 0;
    for (let x = 1; x <= image.width; x += 1) {
      row += image.data[(y - 1) * image.width + (x - 1)];
      const index = y * stride + x;
      sum[index] = sum[(y - 1) * stride + x] + row;
    }
  }
  return { sum, stride };
}

function rectSum(table: Float64Array, stride: number, x: number, y: number, w: number, h: number): number {
  const x2 = x + w;
  const y2 = y + h;
  return table[y2 * stride + x2] - table[y * stride + x2] - table[y2 * stride + x] + table[y * stride + x];
}

function prepareTemplate(image: GrayImage): { inkX: Uint16Array; inkY: Uint16Array; paperX: Uint16Array; paperY: Uint16Array } | null {
  const ink: number[] = [];
  const paper: number[] = [];
  for (let i = 0; i < image.data.length; i += 1) {
    if (image.data[i] < 200) ink.push(i);
    else paper.push(i);
  }
  if (ink.length < 8) return null;
  const inkX = new Uint16Array(ink.length);
  const inkY = new Uint16Array(ink.length);
  ink.forEach((index, n) => {
    inkX[n] = index % image.width;
    inkY[n] = Math.floor(index / image.width);
  });
  const paperX = new Uint16Array(paper.length);
  const paperY = new Uint16Array(paper.length);
  paper.forEach((index, n) => {
    paperX[n] = index % image.width;
    paperY[n] = Math.floor(index / image.width);
  });
  return { inkX, inkY, paperX, paperY };
}

function titleBlocked(box: SampleBox, sample: SampleBox): boolean {
  const sampleIn = sample.x + sample.w / 2 > 75 && sample.y + sample.h / 2 > 78;
  if (sampleIn) return false;
  return box.x + box.w / 2 > 75 && box.y + box.h / 2 > 78;
}

/**
 * Normalised cross-correlation over 4 rotations and 2 mirrors.
 * The page is reduced so a sheet stays searchable on a phone.
 * Blank windows are skipped. Hits below the floor are dropped;
 * the confidence slider filters the rest without searching again.
 */
export function rasterMatch(
  gray: Uint8Array,
  width: number,
  height: number,
  sample: SampleBox,
  options: RasterMatchOptions = {},
): SymbolHit[] {
  if (width < 8 || height < 8 || gray.length < width * height) return [];
  const minConfidence = options.minConfidence ?? 0.5;
  // Keep linework. A long side past 900px is reduced; smaller renders are searched as drawn.
  const image = downsample(gray, width, height, 900);
  const pixel = clampBox(sample, image.width, image.height);
  if (pixel.w < 6 || pixel.h < 6) return [];
  const template = crop(image, pixel);
  const tables = integral(image);
  const hits: SymbolHit[] = [];
  const variants: Array<{ image: GrayImage; rotation: SymbolRotation; mirrored: boolean }> = [];
  for (const mirrored of [false, true]) {
    const base = mirrored ? mirror(template) : template;
    ROTATION_TURNS.forEach((turns, index) => {
      variants.push({
        image: rotate(base, turns),
        rotation: ([0, 90, 180, 270] as SymbolRotation[])[index],
        mirrored,
      });
    });
  }

  for (const variant of variants) {
    const prepared = prepareTemplate(variant.image);
    if (!prepared) continue;
    const tw = variant.image.width;
    const th = variant.image.height;
    const step = prepared.inkX.length > 500 ? 2 : 1;
    const inkCount = prepared.inkX.length;
    const paperCount = prepared.paperX.length;
    for (let y = 0; y <= image.height - th; y += step) {
      for (let x = 0; x <= image.width - tw; x += step) {
        const sum = rectSum(tables.sum, tables.stride, x, y, tw, th);
        const area = tw * th;
        if (sum > area * 248) continue;
        let hitInk = 0;
        for (let k = 0; k < inkCount; k += 1) {
          const value = image.data[(y + prepared.inkY[k]) * image.width + (x + prepared.inkX[k])];
          if (value < 200) hitInk += 1;
        }
        const hitRate = hitInk / inkCount;
        if (hitRate < 0.45) continue;
        let extra = 0;
        for (let k = 0; k < paperCount; k += 1) {
          const value = image.data[(y + prepared.paperY[k]) * image.width + (x + prepared.paperX[k])];
          if (value < 200) extra += 1;
        }
        // Extra ink is compared with the symbol, not the blank margin, so a
        // lookalike with another stroke inside the same circle scores lower.
        const score = Math.max(0, hitRate - extra / inkCount);
        if (score < minConfidence) continue;
        const box: SampleBox = {
          x: (x / image.width) * 100,
          y: (y / image.height) * 100,
          w: (tw / image.width) * 100,
          h: (th / image.height) * 100,
        };
        if (options.excludeTitleBlock !== false && titleBlocked(box, sample)) continue;
        hits.push({
          box,
          confidence: Math.max(0, Math.min(1, score)),
          rotation: variant.rotation,
          mirrored: variant.mirrored,
        });
      }
    }
  }

  return nms(hits, 0.3);
}

const ROTATION_TURNS = [0, 1, 2, 3];
