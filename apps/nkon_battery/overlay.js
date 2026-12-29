'use strict';
/**
 * overlay.js - the picture over the cluster's battery gauge.
 *
 * Which picture (levelFor), where it goes (compose) and when it shows (Overlay). It is hidden whenever the charge
 * is not known, so BMW's own gauge is seen again: never a wrong or old level.
 */
const zlib = require('zlib');
const Art = require('./art');

const PANEL_W = 1920;
const MARGIN = 44;                      // room to move the picture left and up inside the layer
// The layer ends where the picture's area does (y 644): moving down cuts the picture off, never draws lower.
const RECT = { x: Art.x - MARGIN, y: Art.y - MARGIN, w: PANEL_W - (Art.x - MARGIN), h: Art.h + MARGIN };

const isPct = (v) => typeof v === 'number' && isFinite(v) && v >= 0 && v <= 100;

/** The charge in the car's message: 0..100, or null when it is missing or not valid. */
function chargeOf(v) {
    const raw = v && typeof v === 'object' ? v.displayChargingConditionHighVoltageStorage : v;
    return isPct(raw) ? raw : null;
}

/** The highest picture the charge has reached (below 30 %: the "10" one). */
function levelFor(pct) {
    if (!isPct(pct)) return null;
    let level = Art.levels[0];
    for (const l of Art.levels) if (pct >= l) level = l;
    return level;
}

const unpacked = {};
function picture(layout, level) {
    const set = Art.art[layout] || Art.art.stacked, key = layout + level;
    if (!unpacked[key]) unpacked[key] = zlib.inflateSync(Buffer.from(set[level], 'base64'));
    return unpacked[key];
}

/** The layer's pixels: the picture moved by dx, dy, cut off at the layer's edges. */
function compose(layout, level, dx, dy) {
    const src = picture(layout, level), out = Buffer.alloc(RECT.w * RECT.h * 4);
    const ox = MARGIN + dx, oy = MARGIN + dy;
    const sx = Math.max(0, -ox), n = Math.min(Art.w - sx, RECT.w - Math.max(0, ox));
    for (let y = 0; y < Art.h; y++) {
        const ty = y + oy;
        if (ty < 0 || ty >= RECT.h || n <= 0) continue;
        const from = (y * Art.w + sx) * 4;
        src.copy(out, (ty * RECT.w + Math.max(0, ox)) * 4, from, from + n * 4);
    }
    return out;
}

/** The logo alone, cut out of its black surroundings, for the app's own page: { w, h, px }. */
function logo(layout, level) {
    const src = picture(layout, level);
    let x0 = Art.w, y0 = Art.h, x1 = -1, y1 = -1;
    for (let y = 0; y < Art.h; y++) for (let x = 0; x < Art.w; x++) {
        const i = (y * Art.w + x) * 4;
        if (src[i] + src[i + 1] + src[i + 2] < 60) continue;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    const w = x1 - x0 + 1, h = y1 - y0 + 1, px = Buffer.alloc(w * h * 4);
    for (let y = 0; y < h; y++) { const from = ((y + y0) * Art.w + x0) * 4; src.copy(px, y * w * 4, from, from + w * 4); }
    return { w, h, px };
}

class Overlay {
    /** cr: a ClusterRender (not connected yet). */
    constructor(cr, log) {
        this.cr = cr; this.log = log;
        this.ref = 0; this.key = ''; this.visible = false;
        this.state = 'connecting';
        cr.on('ready', () => { this.state = 'connected'; log.info('connected to cluster-render, targets ' + cr.targets); });
        cr.on('disconnected', () => { this.state = 'connecting'; log.warn('cluster-render went away, reconnecting'); });
        cr.on('layer', (ref, state, reason) => {
            if (ref !== this.ref) return;
            this.state = state;
            log.info('layer ' + state + (reason ? ' (' + reason + ')' : ''));
        });
        cr.on('refused', (op, ref, reason) => { this.state = 'refused'; log.warn('refused ' + op + ': ' + reason); });
    }

    /** want: { layout, level, dx, dy }, or null for nothing (BMW's gauge). Sends only what changed. */
    show(want) {
        if (!want) {
            if (this.visible) { this.cr.set(this.ref, { visible: false }); this.visible = false; }
            return;
        }
        const key = [want.layout, want.level, want.dx, want.dy].join();
        if (!this.ref) {
            this.ref = this.cr.image(Object.assign({ target: 'panel', klass: 'overlay', z: 0, visible: false }, RECT));
            if (!this.ref) { this.state = 'refused'; return; }
        }
        // the new picture first, then shown: an old level never flashes up
        if (key !== this.key && this.cr.pixels(this.ref, null, compose(want.layout, want.level, want.dx, want.dy))) this.key = key;
        if (!this.visible) { this.cr.set(this.ref, { visible: true }); this.visible = true; }
    }
}

module.exports = { RECT, chargeOf, levelFor, compose, logo, Overlay };
