// 组合生成：随机拼接各片段（各自已知正确答案），看拼在一起会不会互相干扰。第 140 轮由此发现「5月入职」被当成「月入」、「工资，2023年」被当成月薪 2023
const test = require('node:test');
const assert = require('node:assert');
const F = require('../engine/facts.js');
let seed = 1; const rnd = n => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
const START = [['2023年5月入职', { start_date: '2023-05-01' }], ['22年10月进的公司', { start_date: '2022-10-01' }], ['2021年3月15日入职', { start_date: '2021-03-15' }], ['前年7月开始上班', { start_date: '2024-07-01' }], ['去年2月入职', { start_date: '2025-02-01' }]];
const END = [['上个月被辞退', { separation: 'company_terminated', end_date: '2026-11-01' }], ['11月20日被开了', { separation: 'company_terminated', end_date: '2026-11-20' }], ['上周五老板说明天别来了', { separation: 'company_terminated', end_date: '2026-12-04' }], ['今年10月我辞职了', { separation: 'resigned' }], ['还在职', { separation: 'still_employed' }]];
const WAGE = [['月薪8000', { monthly_wage: 8000 }], ['工资6k', { monthly_wage: 6000 }], ['税前1.2万', { monthly_wage: 12000 }], ['每月到手七千左右', { monthly_wage: 7000 }], ['底薪3000，提成每月大概2000', { monthly_wage: 5000 }], ['基本工资5000，绩效1500', { monthly_wage: 6500 }]];
const CON = [['没签合同', { signed_contract: 'no' }], ['签了劳动合同', { signed_contract: 'yes' }], ['入职三个月后才补签的合同', { signed_contract: 'later' }], ['', {}]];
const OWE = [['公司还欠我两个月工资', { wages_owed: 'yes', wages_owed_months: 2 }], ['工资都按时发了', { wages_owed: 'no' }], ['', {}]];
const CITY = [['在杭州', {}], ['在成都上班，', {}], ['', {}]];
const run = (s, n) => { seed = s; let bad = 0; const out = [];
for (let i = 0; i < n; i++) {
  const parts = [START, END, WAGE, CON, OWE].map(a => a[rnd(a.length)]);
  // 打乱顺序（入职总在离职前面更自然，但也试反过来）
  const order = rnd(2) ? parts : [parts[1], parts[0], ...parts.slice(2)].sort(() => rnd(3) - 1);
  const text = CITY[rnd(3)][0] + order.map(p => p[0]).filter(Boolean).join('，');
  const exp = Object.assign({}, ...parts.map(p => p[1]));
  if (exp.separation !== 'company_terminated' && exp.separation !== 'resigned') delete exp.end_date;
  if (exp.separation === 'still_employed') delete exp.end_date;
  const got = F.keywordExtract(text, '2026-12-09');
  const diff = Object.keys(exp).filter(k => JSON.stringify(got[k]) !== JSON.stringify(exp[k]));
  if (diff.length) { bad++; out.push(text + ' → ' + diff.map(k => `${k}: ${JSON.stringify(got[k])} ≠ ${JSON.stringify(exp[k])}`).join('; ')); }
}
return out; };
test('组合拼接的描述（入职、离职、工资、合同、欠薪任意顺序）每个字段都认对（第 140 轮）', () => {
  for (const s of [1, 2, 3, 4, 5]) assert.deepStrictEqual(run(s, 400).slice(0, 5), []);
});
