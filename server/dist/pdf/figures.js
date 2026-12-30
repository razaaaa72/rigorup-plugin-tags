import { createCanvas, loadImage } from "@napi-rs/canvas";
import { withPage, renderPage } from "./reader.js";
/**
 * Finds the pictures of a PDF page from the page itself: the printed text is painted out of a small rendering and
 * what is left (photographs, drawings, graphs, table rules) is grouped into regions. Nothing here names a picture: it
 * only says where one is, so that an inventory written by an AI cannot leave one out without saying why.
 */
const WIDTH = 620;
const CELL = 4;
const REACH = 3;
/** Smaller than this (share of the page's width, height) is a bullet, an icon or a line of dots, not a figure. */
const MIN_WIDTH = 0.07;
const MIN_HEIGHT = 0.03;
const round = (v) => Math.round(v * 1000) / 1000;
/** Text items as rectangles in pixels of the rendering; only used to paint the words out. */
function textBoxes(items, viewport) {
    return items.filter((i) => typeof i.str === "string" && i.str.trim()).map((item) => {
        const [a, b, c, d, e, f] = item.transform;
        const h = Math.hypot(c, d) || item.height || 8;
        const upright = Math.abs(b) < 0.01 * Math.abs(a || 1);
        const corners = upright
            ? [[e, f - h * 0.3], [e + item.width, f + h]]
            : [[e - h, f - item.width], [e + h, f + item.width]];
        const points = corners.map(([x, y]) => viewport.convertToViewportPoint(x, y));
        const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
        return { x: Math.min(...xs) - 1, y: Math.min(...ys) - 1, w: Math.abs(xs[1] - xs[0]) + 2, h: Math.abs(ys[1] - ys[0]) + 2, upright };
    });
}
/** The regions of one rendered page that hold something other than text. */
export async function pageFigures(path, number) {
    return withPage(path, number, async (page) => {
        const scale = WIDTH / page.getViewport({ scale: 1 }).width;
        const viewport = page.getViewport({ scale });
        const canvas = await renderPage(page, scale);
        const { items } = await page.getTextContent();
        const g = canvas.getContext("2d");
        const boxes = textBoxes(items, viewport);
        const { width, height } = canvas;
        const { data } = g.getImageData(0, 0, width, height);
        const masked = new Uint8Array(width * height);
        for (const b of boxes)
            for (let y = Math.max(0, Math.floor(b.y)); y < Math.min(height, b.y + b.h); y++)
                for (let x = Math.max(0, Math.floor(b.x)); x < Math.min(width, b.x + b.w); x++)
                    masked[y * width + x] = 1;
        const ink = new Uint8Array(width * height);
        for (let i = 0; i < ink.length; i++) {
            const r = data[4 * i], gr = data[4 * i + 1], b = data[4 * i + 2];
            // Very light panels behind text are layout, not a figure.
            if (!masked[i] && (Math.min(r, gr, b) < 215))
                ink[i] = 1;
        }
        const cols = Math.ceil(width / CELL), rows = Math.ceil(height / CELL);
        const cells = new Uint8Array(cols * rows);
        for (let y = 0; y < height; y++)
            for (let x = 0; x < width; x++)
                if (ink[y * width + x])
                    cells[Math.floor(y / CELL) * cols + Math.floor(x / CELL)] = 1;
        const seen = new Uint8Array(cols * rows);
        const found = [];
        for (let start = 0; start < cells.length; start++) {
            if (!cells[start] || seen[start]) continue;
            seen[start] = 1;
            const stack = [start];
            let left = cols, right = 0, top = rows, bottom = 0;
            while (stack.length) {
                const at = stack.pop(), cx = at % cols, cy = (at - cx) / cols;
                left = Math.min(left, cx); right = Math.max(right, cx); top = Math.min(top, cy); bottom = Math.max(bottom, cy);
                for (let y = Math.max(0, cy - REACH); y <= Math.min(rows - 1, cy + REACH); y++)
                    for (let x = Math.max(0, cx - REACH); x <= Math.min(cols - 1, cx + REACH); x++) {
                        const n = y * cols + x;
                        if (cells[n] && !seen[n]) { seen[n] = 1; stack.push(n); }
                    }
            }
            found.push({ x0: left * CELL, x1: Math.min(width, (right + 1) * CELL), y0: top * CELL, y1: Math.min(height, (bottom + 1) * CELL) });
        }
        const regions = merge(found).flatMap((r) => {
            const w = r.x1 - r.x0, h = r.y1 - r.y0;
            if (w < MIN_WIDTH * width || h < MIN_HEIGHT * height) return [];
            if (onlyRules(ink, width, r)) return [];
            return [{ left: round(r.x0 / width), top: round(r.y0 / height), right: round(r.x1 / width), bottom: round(r.y1 / height), print: print(data, width, r) }];
        });
        return { page: number, regions, has_text: items.some((i) => String(i.str ?? "").trim()) };
    });
}
/** The mean brightness of a region's 12 by 12 parts: two copies of one logo have the same print, two photographs do not. */
function print(data, width, r) {
    const n = 12, out = [];
    for (let a = 0; a < n; a++)
        for (let b = 0; b < n; b++) {
            let sum = 0, count = 0;
            for (let y = Math.floor(r.y0 + (r.y1 - r.y0) * a / n); y < r.y0 + (r.y1 - r.y0) * (a + 1) / n && y < r.y1; y++)
                for (let x = Math.floor(r.x0 + (r.x1 - r.x0) * b / n); x < r.x0 + (r.x1 - r.x0) * (b + 1) / n && x < r.x1; x++) { const i = 4 * (y * width + x); sum += 0.3 * data[i] + 0.59 * data[i + 1] + 0.11 * data[i + 2]; count++; }
            out.push(Math.round(sum / Math.max(1, count)));
        }
    return out;
}
const samePrint = (a, b) => a.reduce((sum, v, i) => sum + Math.abs(v - b[i]), 0) / a.length < 5;
/** Boxes inside or overlapping one another are one region. */
function merge(list) {
    const out = [...list];
    for (let changed = true; changed;) {
        changed = false;
        for (let i = 0; i < out.length && !changed; i++)
            for (let j = i + 1; j < out.length && !changed; j++) {
                const a = out[i], b = out[j];
                if (a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1) {
                    out[i] = { x0: Math.min(a.x0, b.x0), x1: Math.max(a.x1, b.x1), y0: Math.min(a.y0, b.y0), y1: Math.max(a.y1, b.y1) };
                    out.splice(j, 1);
                    changed = true;
                }
            }
    }
    return out;
}
/** True for answer lines and section rules: nearly all of the ink lies in long horizontal strokes, with no upright one. */
function onlyRules(ink, width, r) {
    let total = 0, ruled = 0;
    const w = r.x1 - r.x0;
    for (let y = r.y0; y < r.y1; y++) {
        let run = 0;
        for (let x = r.x0; x <= r.x1; x++) {
            if (x < r.x1 && ink[y * width + x]) { run++; total++; }
            else { if (run >= w * 0.5) ruled += run; run = 0; }
        }
    }
    if (!total || ruled / total < 0.9) return total === 0;
    // A filled rectangle is all long strokes too: rules leave most rows empty.
    let inked = 0;
    for (let y = r.y0; y < r.y1; y++) if (ink.subarray(y * width + r.x0, y * width + r.x1).some(Boolean)) inked++;
    return inked / (r.y1 - r.y0) < 0.4;
}
const area = (b) => Math.max(0, b.right - b.left) * Math.max(0, b.bottom - b.top);
export const overlap = (a, b) => area({ left: Math.max(a.left, b.left), top: Math.max(a.top, b.top), right: Math.min(a.right, b.right), bottom: Math.min(a.bottom, b.bottom) });
/** The share of `inner` that lies inside `outer`. */
export const insideShare = (inner, outer) => (area(inner) ? overlap(inner, outer) / area(inner) : 0);
/** Intersection over union: 1 for the same box. */
export const sameness = (a, b) => { const both = overlap(a, b); return both / (area(a) + area(b) - both || 1); };
/** Logos, headers and page frames: the same picture in the same place on most pages (and on at least three). */
export function withoutDecoration(pages) {
    const repeated = (box) => {
        const count = pages.filter((p) => p.regions.some((r) => sameness(r, box) > 0.85 && samePrint(r.print, box.print))).length;
        return count >= 3 && count > pages.length / 2;
    };
    return pages.map((p) => ({ ...p, regions: p.regions.filter((r) => !repeated(r)), decoration: p.regions.filter(repeated) }));
}
/**
 * Measures of a crop's pixels. A photograph or micrograph fills its area with fine, irregular grey or colour changes;
 * a drawing, however shaded, is mostly flat areas and sharp lines. Measured, never guessed from a name:
 * - textured: share of small blocks with weak irregular variation (neither flat nor a sharp line)
 * - soft: share of blocks whose brightness changes gently, without any line: blur, shadow, an out-of-focus photograph
 * - tones: how many of 32 brightness levels are used by more than a trace of the picture
 * - flat: share of blocks that are one plain tone.
 */
export async function pixelEvidence(bytes) {
    const image = await loadImage(bytes);
    const scale = Math.min(1, 480 / Math.max(image.width, image.height));
    const w = Math.max(16, Math.round(image.width * scale)), h = Math.max(16, Math.round(image.height * scale));
    const canvas = createCanvas(w, h), g = canvas.getContext("2d");
    g.fillStyle = "white"; g.fillRect(0, 0, w, h); g.drawImage(image, 0, 0, w, h);
    const { data } = g.getImageData(0, 0, w, h);
    const lum = new Float32Array(w * h), bins = new Uint32Array(32);
    for (let i = 0; i < lum.length; i++) {
        lum[i] = 0.3 * data[4 * i] + 0.59 * data[4 * i + 1] + 0.11 * data[4 * i + 2];
        bins[Math.min(31, Math.floor(lum[i] / 8))]++;
    }
    const size = 8;
    let blocks = 0, flat = 0, soft = 0, textured = 0, sharp = 0, drawnBlocks = 0;
    for (let y = 0; y + size <= h; y += size)
        for (let x = 0; x + size <= w; x += size) {
            blocks++;
            let sum = 0, sq = 0, steps = 0, big = 0, small = 0, min = 255, max = 0;
            for (let j = 0; j < size; j++)
                for (let i = 0; i < size; i++) {
                    const v = lum[(y + j) * w + x + i];
                    sum += v; sq += v * v; min = Math.min(min, v); max = Math.max(max, v);
                    if (i) { const d = Math.abs(v - lum[(y + j) * w + x + i - 1]); steps++; if (d > 45) big++; else if (d >= 2) small++; }
                    if (j) { const d = Math.abs(v - lum[(y + j - 1) * w + x + i]); steps++; if (d > 45) big++; else if (d >= 2) small++; }
                }
            const n = size * size, sd = Math.sqrt(Math.max(0, sq / n - (sum / n) ** 2));
            if (sd < 1.5) flat++;
            else {
                drawnBlocks++;
                if (!big && max - min < 60) soft++;
                if (small / steps > 0.45 && big / steps < 0.12) textured++;
                else sharp++;
            }
        }
    // Lines right across, and how much of the height they fill together.
    let rules = 0, full = 0, before = false;
    for (let y = 0; y < h; y++) {
        let run = 0, best = 0;
        for (let x = 0; x < w; x++) { run = lum[y * w + x] < 246 ? run + 1 : 0; best = Math.max(best, run); }
        const across = best >= w * 0.8;
        if (across) { full++; if (!before) rules++; }
        before = across;
    }
    const tones = [...bins].filter((n) => n > lum.length * 0.004).length;
    const share = (n) => round(n / Math.max(1, blocks));
    return { textured: share(textured), soft: share(soft), flat: share(flat), sharp: share(sharp), tones, rules, panel: full / h >= 0.6,
        // A printed heading: a wide low strip with one solid colour behind part of it.
        heading: w >= h * 6 && Math.max(...bins.subarray(0, 30)) >= lum.length * 0.15 };
}
