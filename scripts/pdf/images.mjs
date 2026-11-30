/**
 * Finds pictures of text inside pages that otherwise have a text layer, such as stat blocks pasted into
 * a PDF as images. Those regions can then be read with OCR and merged into the page's text.
 */
import { applyTransform, readPath } from './paths.mjs';

/** Ignore images smaller than this (in PDF units), they are icons or decoration. */
const MIN_WIDTH = 120;
const MIN_HEIGHT = 80;

/** Text drawn as outlines: a filled shape no larger than this (in PDF units) can be a glyph. */
const MAX_GLYPH_SIZE = 16;
/** Glyphs closer than this horizontally / vertically belong to the same block of text. */
const GLYPH_GAP_X = 8;
const GLYPH_GAP_Y = 14;
/** A block of outlined text needs this many glyphs; fewer is a logo, an icon or decoration. */
const MIN_GLYPHS = 40;
/**
 * Render scale for outlined text (about 288 dpi). Such stat blocks are often set very small (5pt), and at
 * the 216 dpi used for images OCR misreads or drops bold words ("ATK:").
 */
export const OUTLINE_SCALE = 4;
/** White space around outlined text, so OCR doesn't read glyphs touching the crop edge poorly. */
const OUTLINE_MARGIN = 4;

/**
 * Regions of a page that show text as pictures, in page units measured from the top left: the images
 * drawn on the page, and blocks of text drawn as filled outlines instead of with a font (some layout
 * tools export stat blocks that way; they have no text layer at all).
 * Requires the page's operator list, which decodes the page's images (slow on image-heavy PDFs).
 * @param {object} pdfjs   The pdf.js library (for OPS and Util)
 * @param {object} page    A pdf.js page
 * @returns {Promise<{x: number, y: number, w: number, h: number, outlines?: boolean}[]>}
 */
export async function findPictureRegions(pdfjs, page) {
    const { OPS, Util } = pdfjs;
    const [vx0, , , vy1] = page.view;
    const ops = await page.getOperatorList();
    const paint = new Set([OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject, OPS.paintImageXObjectRepeat]);
    const fills = new Set([OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke]);
    // Page box of a rectangle given by two corners in the current transformation.
    const box = (ctm, x0, y0, x1, y1) => {
        const corners = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].map(p => applyTransform(p, ctm));
        const xs = corners.map(c => c[0]);
        const ys = corners.map(c => c[1]);
        const left = Math.min(...xs) - vx0;
        const top = vy1 - Math.max(...ys);
        return { x: left, y: top, w: Math.max(...xs) - vx0 - left, h: vy1 - Math.min(...ys) - top };
    };
    let ctm = [1, 0, 0, 1, 0, 0];
    const stack = [];
    const regions = [];
    const glyphs = [];
    let path = null;
    const addGlyph = p => {
        if (p && p.w <= MAX_GLYPH_SIZE && p.h <= MAX_GLYPH_SIZE && p.w + p.h > 0.5) glyphs.push(p);
    };
    for (let i = 0; i < ops.fnArray.length; i++) {
        const fn = ops.fnArray[i];
        if (fn === OPS.save) stack.push(ctm);
        else if (fn === OPS.restore) ctm = stack.pop() ?? ctm;
        else if (fn === OPS.transform) ctm = Util.transform(ctm, ops.argsArray[i]);
        else if (paint.has(fn)) {
            // Images are drawn into the unit square of the current transformation.
            const r = box(ctm, 0, 0, 1, 1);
            if (r.w >= MIN_WIDTH && r.h >= MIN_HEIGHT) regions.push(r);
        } else if (fn === OPS.constructPath) {
            // pdf.js 4 leaves curves out of these bounds, but every glyph outline starts with a moveTo,
            // which is close enough.
            const { paint: painter, minMax, inline } = readPath(OPS, ops, i);
            path = minMax && Number.isFinite(minMax[0]) ? box(ctm, minMax[0], minMax[2], minMax[1], minMax[3]) : null;
            // pdf.js 5+ paints the path in the same operation.
            if (inline) {
                if (fills.has(painter)) addGlyph(path);
                path = null;
            }
        } else if (fills.has(fn)) {
            addGlyph(path);
            path = null;
        } else if (fn !== OPS.endPath) path = null;
    }
    return [...regions, ...outlineTextRegions(glyphs)];
}

/**
 * Group glyph-sized filled shapes into blocks of text.
 * @param {{x: number, y: number, w: number, h: number}[]} glyphs
 */
export function outlineTextRegions(glyphs) {
    if (glyphs.length < MIN_GLYPHS) return [];
    const blocks = [];
    for (const g of [...glyphs].sort((a, b) => a.y - b.y || a.x - b.x)) {
        const near = blocks.filter(
            b => g.x <= b.x1 + GLYPH_GAP_X && g.x + g.w >= b.x0 - GLYPH_GAP_X && g.y <= b.y1 + GLYPH_GAP_Y && g.y + g.h >= b.y0 - GLYPH_GAP_Y
        );
        // A glyph that bridges blocks joins them into one.
        const block = near[0] ?? { x0: g.x, y0: g.y, x1: g.x + g.w, y1: g.y + g.h, count: 0 };
        if (!near.length) blocks.push(block);
        for (const other of near.slice(1)) {
            Object.assign(block, {
                x0: Math.min(block.x0, other.x0),
                y0: Math.min(block.y0, other.y0),
                x1: Math.max(block.x1, other.x1),
                y1: Math.max(block.y1, other.y1),
                count: block.count + other.count
            });
            blocks.splice(blocks.indexOf(other), 1);
        }
        Object.assign(block, {
            x0: Math.min(block.x0, g.x),
            y0: Math.min(block.y0, g.y),
            x1: Math.max(block.x1, g.x + g.w),
            y1: Math.max(block.y1, g.y + g.h),
            count: block.count + 1
        });
    }
    return blocks
        .filter(b => b.count >= MIN_GLYPHS && b.x1 - b.x0 >= MIN_WIDTH && b.y1 - b.y0 >= MIN_HEIGHT)
        .map(b => ({
            x: b.x0 - OUTLINE_MARGIN,
            y: b.y0 - OUTLINE_MARGIN,
            w: b.x1 - b.x0 + OUTLINE_MARGIN * 2,
            h: b.y1 - b.y0 + OUTLINE_MARGIN * 2,
            outlines: true
        }));
}

/**
 * Of the picture regions of a page, those worth reading: on the page, not mostly a duplicate of another
 * region, and without the page's own text printed on top (background artwork behind real text).
 * Outlined text comes first: artwork overlapping it would otherwise be read first and claim part of it.
 * @param {{width: number, height: number, items: object[]}} page   Extracted page
 * @param {{x: number, y: number, w: number, h: number}[]} regions
 */
export function regionsToRecognise(page, regions) {
    const clip = r => {
        const x = Math.max(0, r.x);
        const y = Math.max(0, r.y);
        return { x, y, w: Math.min(page.width, r.x + r.w) - x, h: Math.min(page.height, r.y + r.h) - y, ...(r.outlines ? { outlines: true } : {}) };
    };
    const text = page.items.filter(i => i.str.trim() && !i.ocr);
    const chosen = [];
    for (const region of regions.toSorted((a, b) => Number(!!b.outlines) - Number(!!a.outlines)).map(clip)) {
        if (region.w < MIN_WIDTH || region.h < MIN_HEIGHT) continue;
        // A whole page background is handled by full page OCR of image-only pages.
        if (region.w * region.h > page.width * page.height * 0.85) continue;
        // Text printed over the image means it is a background; reading it would duplicate that text.
        const overlapping = text.filter(i => overlap(itemBox(i), region) > 0);
        if (overlapping.length >= 2) continue;
        if (chosen.some(c => overlap(c, region) > 0.8 * region.w * region.h)) continue;
        chosen.push(region);
    }
    return chosen;
}

/** The box of a text item, from its baseline and font size. */
const itemBox = i => ({ x: i.x, y: i.y - i.size * 0.8, w: i.w, h: i.size * 1.05 });

/**
 * Recognised items that don't duplicate text the page already has: words OCR read from an image that
 * has real text printed over part of it, or that overlapping regions already read, are dropped.
 * @param {{items: object[]}} page
 * @param {object[]} items       Recognised items in page coordinates
 * @param {object[]} [earlier]   Items recognised in other regions of the page
 */
export function withoutDuplicates(page, items, earlier = []) {
    const text = [...page.items.filter(i => i.str.trim() && !i.ocr), ...earlier].map(itemBox);
    return items.filter(item => {
        const box = itemBox(item);
        return !text.some(t => overlap(t, box) > box.w * box.h * 0.2);
    });
}

function overlap(a, b) {
    const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
    const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
    return w > 0 && h > 0 ? w * h : 0;
}

/**
 * Keep recognised text only if it looks like real text, not noise found in artwork.
 * @param {object[]} items   OCR items of one region
 */
export function isMeaningfulText(items) {
    const words = items.flatMap(i => i.str.split(/\s+/)).filter(w => /[A-Za-z]{3,}/.test(w));
    return words.length >= 8;
}
