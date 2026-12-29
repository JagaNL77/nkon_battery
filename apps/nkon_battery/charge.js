'use strict';
/**
 * charge.js - the high-voltage battery's charge in %, from whichever source this car has:
 *
 *   1. statusChargeOfBatteryHybrid, a signal some cars send by themselves
 *   2. the battery unit (SME, 0x07), asked with a UDS read (22): DDBC on plug-in hybrids, E5CE on fully electric
 *      cars, the identifiers and scaling of idrive7-apps' eDrive (config.battery.soc)
 *
 * Only reading: the kit's ReadOnlyDiag refuses anything else before it is sent, and sends nothing once the car is
 * locked and left or the head unit is off. The battery unit is asked only while active() and while the signal gives
 * nothing: every READ_MS, or every RETRY_MS after MISSES reads without an answer.
 */
const { ReadOnlyDiag } = require('./kit/readonly-diag');
const { DidReader } = require('./kit/dids');

const IFACE = 'de.bmw.infotainment.drivingexcitement.Efficiencytainment2';
const SME = 0x07;
const SOC = [
    // (from 0.5: a fully electric car answers DDBC with zero bytes, which is no charge)
    { ecu: SME, did: 'DDBC', bytes: 2, factor: 0.1, min: 0.5, max: 100, timeoutMs: 1500 },
    { ecu: SME, did: 'E5CE', bytes: 2, factor: 0.01, min: 0, max: 100, timeoutMs: 1500 },
];
const TICK_MS = 1000, READ_MS = 10000, RETRY_MS = 60000, MISSES = 5;
const KEEP_MS = 60000;                  // a read charge counts this long: then "no data", never an old level

const isPct = (v) => typeof v === 'number' && isFinite(v) && v >= 0 && v <= 100;

/** The charge in the signal: 0..100, or null when it is missing or not valid. */
function chargeOf(v) {
    const raw = v && typeof v === 'object' ? v.displayChargingConditionHighVoltageStorage : v;
    return isPct(raw) ? raw : null;
}

class Charge {
    /** active(): is the charge needed now? onChange(): it may have changed. link: for tests. */
    constructor({ signals, log, active, onChange, link }) {
        this.log = log; this.active = active; this.onChange = onChange;
        this.sig = null; this.sub = null;
        this.link = link || new ReadOnlyDiag(signals, log);
        this.rd = new DidReader(this.link, { ecu: SME });
        this.read = null; this.readAt = 0; this.triedAt = -Infinity; this.misses = 0; this.busy = false;
        this.why = 'waiting'; this.said = '';

        Promise.resolve(signals.watch(IFACE, '1', { statusChargeOfBatteryHybrid: (v) => { this.sig = chargeOf(v); this._say(); onChange(); } }, log))
            .then((s) => { this.sub = s; onChange(); })
            .catch((e) => log.warn('charge signal: ' + e));
        Promise.resolve(this.link.init()).catch((e) => log.warn('battery unit: ' + e));
        this.timer = setInterval(() => this.tick(), TICK_MS);
        if (this.timer.unref) this.timer.unref();
    }

    _signal() { return this.sub && this.sub.available ? this.sig : null; }
    _reading() { return this.read !== null && Date.now() - this.readAt < KEEP_MS ? this.read : null; }

    /** { pct (whole %, or null), from: 'signal' | 'battery unit' | '', why: the reason while there is none } */
    value() {
        const s = this._signal(), r = this._reading();
        if (s !== null) return { pct: Math.round(s), from: 'signal', why: '' };
        if (r !== null) return { pct: Math.round(r), from: 'battery unit', why: '' };
        return { pct: null, from: '', why: this.why };
    }

    _say() {
        const v = this.value(), line = v.pct !== null ? 'charge from the ' + v.from + ': ' + v.pct + ' %' : 'no charge: ' + v.why;
        const kind = v.from || v.why;
        if (kind !== this.said) { this.said = kind; this.log.info(line); }
    }

    async tick() {
        const now = Date.now();
        if (this.busy || !this.active() || this._signal() !== null) return;
        if (now - this.triedAt < (this.misses >= MISSES ? RETRY_MS : READ_MS)) return;
        if (!this.link.ready || !this.link.available) { this.why = 'no diagnostic link'; this._say(); return; }
        this.busy = true; this.triedAt = now;
        try {
            this.link.wake(SME);
            const v = await this.rd.value('soc', SOC);
            if (v !== null) { this.read = v; this.readAt = Date.now(); this.misses = 0; } else {
                this.misses++;
                this.why = SOC.map((c) => c.did + ' ' + ((this.rd.raws[this.rd.key(c)] || {}).why || '?')).join(', ');
            }
        } catch (e) { this.misses++; this.why = String(e && e.message || e); } finally { this.busy = false; }
        this._say();
        this.onChange();
    }
}

module.exports = { Charge, chargeOf, SOC, READ_MS, RETRY_MS, KEEP_MS };
