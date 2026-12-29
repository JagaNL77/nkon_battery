'use strict';
/**
 * NKON Battery - the high-voltage battery's charge as the NKON logo, over the cluster's battery gauge.
 *
 * Reads one signal the car sends by itself (statusChargeOfBatteryHybrid); it asks no control unit anything and
 * writes nothing to the car. The cluster-render tool (MGU Store) draws the picture. Runs without its screen too
 * (app.json autostart). The screen shows the state; pressing the Battery % value steps through the levels as a test.
 */
const mgu = require('./kit/mgu');
const G = require('./kit/gauges');
const { withAlpha } = require('./kit/canvas');
const { makePicture } = require('./kit/record');
const { ClusterRender } = require('./cluster_render_client');
const Art = require('./art');
const { chargeOf, levelFor, logo, Overlay } = require('./overlay');

const IFACE = 'de.bmw.infotainment.drivingexcitement.Efficiencytainment2';
const TEST_MS = 3000;                   // a test level goes back to the car's charge this long after the last press

async function background({ settings, signals, log, onPanic }) {
    const overlay = new Overlay(new ClusterRender('nkon_battery'), log);
    let pct = null, sub = null, test = null, testTimer = null, stopped = false;

    const testing = () => test !== null;
    const charge = () => (sub && sub.available ? pct : null);
    const level = () => (testing() ? test : levelFor(charge()));
    const look = () => ({ layout: settings.get('layout'), level: level(), dx: settings.get('dx'), dy: settings.get('dy') });
    const update = () => {
        const on = !stopped && settings.get('enabled') && level() !== null;
        overlay.show(on ? look() : null);
    };

    const handler = (v) => {
        const c = chargeOf(v);
        if (c === null && pct !== null) log.warn('charge not valid: ' + JSON.stringify(v));
        if (c !== null && pct === null) log.info('charge ' + c + ' %');
        pct = c;
        update();
    };
    Promise.resolve(signals.watch(IFACE, '1', { statusChargeOfBatteryHybrid: handler }, log))
        .then((s) => { sub = s; if (s && s.error) log.warn('charge signal: ' + s.error); update(); })
        .catch((e) => log.warn('charge signal: ' + e));

    if (onPanic) onPanic((on) => { stopped = on; update(); });
    settings.onChange(update);
    // the signal's provider going away comes with no event
    const timer = setInterval(update, 1000);
    if (timer.unref) timer.unref();
    overlay.cr.connect();

    return {
        overlay, charge, level, look, testing,
        nextTest() {
            const i = testing() ? Art.levels.indexOf(test) : -1;
            test = Art.levels[(i + 1) % Art.levels.length];
            if (testTimer) clearTimeout(testTimer);
            testTimer = setTimeout(() => { test = null; testTimer = null; update(); }, TEST_MS);
            update();
        },
    };
}

mgu.run({
    background,
    async start(ctx) {
        const b = ctx.background || await background(ctx);
        const next = () => b.nextTest();
        // The value on the page is the button; the bar's own is only for a head unit without the GPU renderer, where
        // nothing on the page can be pressed
        ctx.ui.onClick('BTN_TEST', next);
        ctx.hideButton('BTN_TEST');

        // (makePicture: setImage's pictures are not drawn on a page with tabs and a button bar)
        const pics = {};
        const pic = (layout, level) => {
            const key = layout + level;
            if (!pics[key]) { const l = logo(layout, level); pics[key] = makePicture(l.w, l.h, () => l.px); }
            return pics[key];
        };
        const BOX = { x: 40, y: 60, w: 480, h: 440 };

        ctx.loop('MAIN', 10, () => {
            const t = ctx.theme(), cv = ctx.canvas(1600, 520).clear(t.bg);
            G.frame(cv, t, ['Battery'], 0, [b.testing() && { text: 'TEST' }]);
            const lv = b.level(), pct = b.charge(), look = b.look();

            // the design as chosen in Settings; dimmed and empty while there is no charge to show
            const box = G.panel(cv, t, BOX.x, BOX.y, BOX.w, BOX.h) || BOX;   // (taller where the screen has room)
            const p = pic(look.layout, lv === null ? Art.levels[0] : lv);
            const s = Math.min((box.w - 100) / p.w, (box.h - 100) / p.h), w = p.w * s, h = p.h * s;
            const x = box.x + (box.w - w) / 2, y = box.y + (box.h - h) / 2 + 4;
            cv.fillRect(x - 24, y - 24, w + 48, h + 48, '#000000');
            if (lv === null) cv.alpha(0.4);
            cv.picture(p, x, y, w, h);
            cv.alpha(1);

            const label = (yy, text) => cv.text(text, 580, yy, 24, t.dim);
            const row = (yy, name, value) => { label(yy, name); cv.text(value, 900, yy, 28, t.text, { font: 'bold' }); };
            row(130, 'Charge from the car', pct === null ? 'No data' : pct + ' %');
            label(200, 'Battery %');
            cv.roundRect(884, 166, 130, 48, 8, withAlpha(t.text, 0.1));
            cv.text(lv === null ? '--' : lv + ' %', 949, 200, 28, b.testing() ? t.warn : t.text, { font: 'bold', align: 'center' });
            if (cv.target && cv.own) cv.target(884, 166, 130, 48, next, 'level', 8);
            row(270, 'On the cluster', !ctx.settings.get('enabled') ? 'Off (see Settings)' : !b.overlay.cr.ready ? 'Waiting for the renderer'
                : b.overlay.visible ? b.overlay.state : 'Hidden, no charge data');
            row(340, 'Cluster renderer', b.overlay.cr.ready ? 'Connected' : 'Not found');
            if (!b.overlay.cr.ready) label(410, 'Install Cluster renderer from the MGU Store');
            return ctx.ui.image('MAIN_GFX', cv);
        });
    },
});
