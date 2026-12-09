// 随机事实 → analyze：不抛错、金额不为负不为 NaN、2N 不小于 N、二倍工资不超过 11 个月月工资
const test = require('node:test');
const assert = require('node:assert');
const E = require('../engine/engine.js');
const G = require('../rules/regions.js');
let seed = 1; const rnd = n => { seed = (seed * 1103515245 + 12345) % 2147483648; return (seed >>> 16) % n; };
const pick = a => a[rnd(a.length)];
const day = () => `${2016 + rnd(11)}-${String(1 + rnd(12)).padStart(2, '0')}-${String(1 + rnd(28)).padStart(2, '0')}`;
const CITIES = ['北京', '上海', '深圳', '苏州', '杭州', '成都', '重庆', '温州', '雄安新区', '拉萨', '东莞', null];
function run(s0, N) { seed = s0; let bad = 0;
for (let i = 0; i < N; i++) {
  const s = day(), e = rnd(5) ? day() : undefined;
  const f = { start_date: s, end_date: e, monthly_wage: pick([undefined, 0, 1500, 2600, 8000, 35000, 120000, 8000.5, '8000', '', -100]),
    separation: pick(['company_terminated', 'resigned', 'mutual', 'still_employed', undefined]), signed_contract: pick(['yes', 'no', 'later', undefined]),
    termination_reason: pick(['none', 'misconduct', 'incompetence', 'layoff', 'other', undefined]), termination_form: pick(['oral', 'chat', 'written', undefined]),
    notice_30days: pick(['yes', 'no', undefined]), mutual_initiator: pick(['company', 'employee', undefined]), wages_owed: pick(['yes', 'no', undefined]),
    wages_owed_amount: pick([undefined, 5000, 0]), wages_owed_months: pick([undefined, 2]), hr_role: pick(['yes', 'no', undefined]), refused_to_sign: pick(['yes', 'no', undefined]),
    other_issues: pick([undefined, [], ['pregnancy'], ['over_age'], ['social_insurance'], ['medical_leave', 'overtime']]), labor_proof: pick(['social', 'payroll', 'none', undefined]) };
  if (f.signed_contract === 'later') f.contract_signed_date = rnd(3) ? day() : undefined;
  for (const k of Object.keys(f)) if (f[k] === undefined) delete f[k];
  const city = pick(CITIES); const std = city ? G.standardsFor(city, f.end_date || '2026-12-09') : null;
  try {
    const a = E.analyze(f, std, {}, '2026-12-09');
    for (const c of a.claims) {
      const v = c.calc && c.calc.amount; const vs = [v, c.calc && c.calc.conservative].filter(x => x != null);
      if (vs.some(x => typeof x !== 'number' || isNaN(x) || x < 0)) { bad++; if (bad < 4) console.error('✗ amount', c.id, v, JSON.stringify(f), city); }
      const yrs = f.start_date && f.end_date ? (new Date(f.end_date) - new Date(f.start_date)) / 3.156e10 : 0;
      if (c.id === 'illegal_termination' && v != null && f.monthly_wage && v > 2 * Math.max(f.monthly_wage, 3000) * (yrs + 1) + 1) { bad++; if (bad < 4) console.error('✗ 2N big', v, yrs.toFixed(2), JSON.stringify(f), city); }
      if (c.id === 'notice_pay' && v != null && f.monthly_wage && v > Math.max(f.monthly_wage, 3000) * 1.01) { bad++; if (bad < 4) console.error('✗ notice big', v, JSON.stringify(f), city); }
      if (c.id === 'double_wage' && v != null && f.monthly_wage && v > f.monthly_wage * 11 * 1.01 + 1) { bad++; if (bad < 4) console.error('✗ dw>11', v, JSON.stringify(f), city); }
    }
  } catch (err) { bad++; if (bad < 4) console.error('✗ throw', err.message, JSON.stringify(f), city); }
}
return bad; }
test('随机事实算金额：不抛错、没有负数和 NaN、赔偿金和代通知金不超上限、二倍工资不超 11 个月（第 146 轮）', () => {
  for (const s of [1, 2, 3]) assert.strictEqual(run(s, 2000), 0);
});
