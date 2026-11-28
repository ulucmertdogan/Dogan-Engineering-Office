// Deterministic engineering calculations. The model only supplies inputs; results come from here.
const G = 9.81, GPM = 0.227124707, PSI_M = 0.70307, BAR_M = 10.1972;
const n = v => { const x = typeof v === 'string' ? parseFloat(v.replace(',', '.')) : v; return Number.isFinite(x) ? x : NaN; };
const r = (v, d = 2) => Math.round(v * 10 ** d) / 10 ** d;
const IEC = [0.37, 0.55, 0.75, 1.1, 1.5, 2.2, 3, 4, 5.5, 7.5, 11, 15, 18.5, 22, 30, 37, 45, 55, 75, 90, 110, 132, 160, 200, 250, 315, 355, 400, 450, 500, 560, 630];
const nextIEC = p => IEC.find(k => k >= p - 1e-9) ?? null;

export const CALC_HELP = `Hesap tipleri (calc.type ve calc.inputs):
- hydraulic_power: {q_m3h, h_m, eff (0-1), sg?} → mil gücü kW
- curve_max_power: {points:[{q_m3h,h_m,eff}] } veya {powers_kw:[..]} → eğri üzerindeki maksimum güç
- motor_check: {p_max_kw, margin (ör. 1.10; yoksa 1.0), motor_kw, service_factor (IEC için 1.0)} → gereken güç ve uygunluk
- npsh_margin: {npsha_m, npshr_m, required_margin_m} → marj ve uygunluk
- interpolate: {x, x1, y1, x2, y2} → doğrusal enterpolasyon
- convert: {value, from, to} (gpm↔m3h, psi↔m, bar↔m, psi↔bar)
- fire_curve_nfpa: {rated_psi, churn_psi, p150_psi, rated_point_psi?} → %140 kapama ve %65@150% kontrolü
- elevation_chain: {start_m, subtract_m:[..], compare_to_m, label} → sonuç kotu ve karşılaştırma (sonuç < compare_to ise çakışma)
- field_head: {bowl_head_m, losses_m:[..], required_m} → net saha basma yüksekliği ve uygunluk`;

const conv = { 'gpm>m3h': v => v * GPM, 'm3h>gpm': v => v / GPM, 'psi>m': v => v * PSI_M, 'm>psi': v => v / PSI_M, 'bar>m': v => v * BAR_M, 'm>bar': v => v / BAR_M, 'psi>bar': v => v * 0.0689476, 'bar>psi': v => v / 0.0689476 };
const hp = (q, h, e, sg = 1) => 1000 * sg * G * (q / 3600) * h / e / 1000;

export function runCalc(c) {
  if (!c || !c.type) return null;
  const i = c.inputs || {};
  try {
    switch (c.type) {
      case 'hydraulic_power': { const q = n(i.q_m3h), h = n(i.h_m), e = n(i.eff), sg = n(i.sg ?? 1); if ([q, h, e].some(isNaN) || e <= 0 || e > 1) throw 'girdi'; const p = hp(q, h, e, sg); return ok(r(p), 'kW', `P = 1000·${sg}·9,81·(${q}/3600)·${h}/${e}/1000`, null); }
      case 'curve_max_power': {
        let arr = Array.isArray(i.powers_kw) ? i.powers_kw.map(n) : (i.points || []).map(p => hp(n(p.q_m3h), n(p.h_m), n(p.eff)));
        arr = arr.filter(Number.isFinite); if (!arr.length) throw 'girdi'; const m = Math.max(...arr);
        return ok(r(m), 'kW', `max(${arr.map(v => r(v, 1)).join('; ')})`, null);
      }
      case 'motor_check': {
        const p = n(i.p_max_kw), m = n(i.margin ?? 1), mk = n(i.motor_kw), sf = n(i.service_factor ?? 1); if ([p, m, mk, sf].some(isNaN)) throw 'girdi';
        const req = p * m, cap = mk * sf, pass = cap + 1e-9 >= req;
        return ok(r(req), 'kW', `gereken = ${p} × ${m} = ${r(req)} kW; kapasite = ${mk} × SF ${sf} = ${r(cap)} kW${pass ? '' : `; önerilen IEC kademe: ${nextIEC(req / sf)} kW`}`, pass);
      }
      case 'npsh_margin': { const a = n(i.npsha_m), b = n(i.npshr_m), q = n(i.required_margin_m ?? 0); if ([a, b, q].some(isNaN)) throw 'girdi'; const mm = a - b; return ok(r(mm), 'm', `${a} − ${b} = ${r(mm)} m (gereken ≥ ${q})`, mm + 1e-9 >= q); }
      case 'interpolate': { const [x, x1, y1, x2, y2] = ['x', 'x1', 'y1', 'x2', 'y2'].map(k => n(i[k])); if ([x, x1, y1, x2, y2].some(isNaN) || x1 === x2) throw 'girdi'; const y = y1 + (x - x1) / (x2 - x1) * (y2 - y1); return ok(r(y, 3), i.unit || '', `${y1} + (${x}−${x1})/(${x2}−${x1})·(${y2}−${y1})`, null); }
      case 'convert': { const f = conv[`${String(i.from).toLowerCase().replace(/[\s/³]/g, m => m === '³' ? '3' : '')}>${String(i.to).toLowerCase().replace(/[\s/³]/g, m => m === '³' ? '3' : '')}`]; const v = n(i.value); if (!f || isNaN(v)) throw 'birim'; return ok(r(f(v), 3), i.to, `${v} ${i.from} → ${i.to}`, null); }
      case 'fire_curve_nfpa': {
        const R = n(i.rated_psi), ch = n(i.churn_psi), p150 = n(i.p150_psi), rp = n(i.rated_point_psi ?? R); if ([R, ch, p150].some(isNaN)) throw 'girdi';
        const a = ch <= 1.4 * R + 1e-9, b = p150 + 1e-9 >= 0.65 * R, c2 = rp + 1e-9 >= R;
        return ok(r(ch / R * 100, 1), '% kapama', `kapama ${ch} ≤ ${r(1.4 * R)} (${a ? 'uygun' : 'değil'}); %150'de ${p150} ≥ ${r(0.65 * R)} (${b ? 'uygun' : 'değil'}); nominalde ${rp} ≥ ${R} (${c2 ? 'uygun' : 'değil'})`, a && b && c2);
      }
      case 'elevation_chain': {
        const s = n(i.start_m), subs = (i.subtract_m || []).map(n), cmp = n(i.compare_to_m); if (isNaN(s) || subs.some(isNaN)) throw 'girdi';
        const res = s - subs.reduce((a, b) => a + b, 0); const pass = isNaN(cmp) ? null : res >= cmp;
        return ok(r(res), 'm', `${s} − (${subs.join(' + ')}) = ${r(res)} m${isNaN(cmp) ? '' : `; karşılaştırma ${cmp} m → fark ${r(res - cmp)} m`}`, pass);
      }
      case 'field_head': { const b = n(i.bowl_head_m), L = (i.losses_m || []).map(n), q = n(i.required_m); if (isNaN(b) || L.some(isNaN)) throw 'girdi'; const h = b - L.reduce((a, c) => a + c, 0); return ok(r(h), 'm', `${b} − (${L.join(' + ')}) = ${r(h)} m (gereken ${q})`, isNaN(q) ? null : h + 1e-9 >= q); }
      default: return { error: `Bilinmeyen hesap tipi: ${c.type}` };
    }
  } catch (e) { return { error: 'Hesap girdileri eksik veya geçersiz' }; }
}
const ok = (value, unit, formula, pass) => ({ value, unit, formula, pass });
