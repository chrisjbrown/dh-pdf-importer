/**
 * Reading vector paths from a pdf.js operator list, for both pdf.js versions Foundry v14 ships:
 *
 * - pdf.js 4 (Foundry 14.369 and earlier): `constructPath` args are [subOps, coords, [minX, maxX, minY, maxY]]
 *   and the paint operation (fill, stroke…) is the next entry in the operator list.
 * - pdf.js 5+ (Foundry 14.371 and later): args are [paintOp, [Float32Array of DrawOPS], [minX, minY, maxX, maxY]];
 *   the paint operation is part of `constructPath` and no separate entry follows.
 */

/**
 * A point transformed by a PDF matrix. pdf.js 5+ changed Util.applyTransform to work in place and return
 * nothing, so this doesn't use it.
 * @param {number[]} p  [x, y]
 * @param {number[]} m  [a, b, c, d, e, f]
 * @returns {number[]}
 */
export function applyTransform([x, y], m) {
    return [x * m[0] + y * m[2] + m[4], x * m[1] + y * m[3] + m[5]];
}

// DrawOPS codes of pdf.js 5+ and the number of values each one takes.
const DRAW_SIZE = { 0: 2, 1: 2, 2: 6, 3: 4, 4: 0 };

/**
 * Describe the `constructPath` entry at index i.
 * @param {object} OPS        pdf.js OPS
 * @param {{fnArray: number[], argsArray: any[]}} ops  The operator list
 * @param {number} i
 * @returns {{paint: number|null, inline: boolean, bounds: number[]|null, minMax: number[]|null}}
 *   paint: the operation that paints the path, if any; inline: whether that is part of this operation (pdf.js 5+)
 *   rather than the next entry; bounds: [minX, maxX, minY, maxY] from the path's own
 *   points (curve control points included); minMax: pdf.js's bounds in the same order.
 */
export function readPath(OPS, ops, i) {
    const args = ops.argsArray[i] ?? [];
    if (typeof args[0] === 'number') {
        const minMax = args[2]?.length === 4 ? [args[2][0], args[2][2], args[2][1], args[2][3]] : null;
        return { paint: args[0], inline: true, bounds: drawOpsBounds(args[1]?.[0]), minMax };
    }
    const next = ops.fnArray[i + 1];
    return { paint: next, inline: false, bounds: legacyBounds(OPS, args), minMax: args[2]?.length === 4 ? [...args[2]] : null };
}

function drawOpsBounds(data) {
    if (!data?.length) return null;
    const xs = [];
    const ys = [];
    for (let i = 0; i < data.length; ) {
        const n = DRAW_SIZE[data[i++]];
        if (n === undefined) break;
        for (let k = 0; k < n; k += 2) {
            xs.push(data[i + k]);
            ys.push(data[i + k + 1]);
        }
        i += n;
    }
    return bounds(xs, ys);
}

function legacyBounds(OPS, [subOps, coords]) {
    const size = { [OPS.moveTo]: 2, [OPS.lineTo]: 2, [OPS.curveTo]: 6, [OPS.curveTo2]: 4, [OPS.curveTo3]: 4, [OPS.rectangle]: 4 };
    const xs = [];
    const ys = [];
    let j = 0;
    for (const op of subOps ?? []) {
        const n = size[op] ?? 0;
        const values = coords.slice(j, j + n);
        j += n;
        if (op === OPS.rectangle) {
            const [x, y, w, h] = values;
            xs.push(x, x + w);
            ys.push(y, y + h);
        } else {
            for (let k = 0; k < values.length; k += 2) {
                xs.push(values[k]);
                ys.push(values[k + 1]);
            }
        }
    }
    return bounds(xs, ys);
}

function bounds(xs, ys) {
    return xs.length ? [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)] : null;
}
