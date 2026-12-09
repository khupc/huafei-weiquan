// 组合生成：随机拼接各片段（各自已知正确答案），看拼在一起会不会互相干扰。第 140–142、152–153 轮由此发现多处会算错钱或漏认的问题（「5月入职」当成「月入」、「工资，2023年」当成月薪、空格分句时后半句被挡掉、没标点时「没加班费11月」的 11 当成加班费）
const test = require('node:test');
const assert = require('node:assert');
const F = require('../engine/facts.js');
let seed = 1, EXT = 0; const rnd = n => { seed = (seed * 1103515245 + 12345) % 2147483648; return (seed >>> 16) % n; };
const START = [['三年前入职的', { start_date: '2023-12-09' }], ['2020年6月份进厂', { start_date: '2020-06-01' }], ['2023年5月入职', { start_date: '2023-05-01' }], ['22年10月进的公司', { start_date: '2022-10-01' }], ['2021年3月15日入职', { start_date: '2021-03-15' }], ['前年7月开始上班', { start_date: '2024-07-01' }], ['去年2月入职', { start_date: '2025-02-01' }], ['2021年国庆后入职', { start_date: '2021-10-01' }], ['2022年下半年开始干', { start_date: '2022-07-01' }]];
const END = [['上个月10号被辞退了', { separation: 'company_terminated', end_date: '2026-11-10' }], ['因为公司拖欠工资我提了被迫辞职', { separation: 'resigned', wages_owed: 'yes' }], ['老板天天骂我我受不了就走了', { separation: 'resigned' }], ['公司说我不行让我就走了', { separation: 'company_terminated' }], ['上个月被辞退', { separation: 'company_terminated', end_date: '2026-11-01' }], ['11月20日被开了', { separation: 'company_terminated', end_date: '2026-11-20' }], ['上周五老板说明天别来了', { separation: 'company_terminated', end_date: '2026-12-04' }], ['今年10月我辞职了', { separation: 'resigned' }], ['还在职', { separation: 'still_employed' }], ['上周一被开了', { separation: 'company_terminated', end_date: '2026-11-30' }], ['说我旷工三天按自动离职处理', { separation: 'company_terminated', termination_reason: 'misconduct', noWhy: 1 }], ['大前天被辞退了', { separation: 'company_terminated', end_date: '2026-12-06' }], ['上上周被开了', { separation: 'company_terminated', end_date: '2026-11-25' }], ['公司让我签了协商解除协议', { separation: 'mutual', mutual_initiator: 'company', signed_exit_doc: 'yes' }], ['我写了辞职信因为公司没交社保', { separation: 'resigned', signed_exit_doc: 'yes', other: 'social_insurance' }]];
const WAGE = [['月薪8000', { monthly_wage: 8000 }], ['工资6k', { monthly_wage: 6000 }], ['税前1.2万', { monthly_wage: 12000 }], ['每月到手七千左右', { monthly_wage: 7000 }], ['底薪3000，提成每月大概2000', { monthly_wage: 5000 }], ['基本工资5000，绩效1500', { monthly_wage: 6500 }]];
const CON = [['没签合同', { signed_contract: 'no' }], ['只是口头约定没有书面合同', { signed_contract: 'no' }], ['合同签过', { signed_contract: 'yes' }], ['签了劳动合同', { signed_contract: 'yes' }], ['入职三个月后才补签的合同', { signed_contract: 'later' }], ['', {}]];
const OWE = [['公司还欠我两个月工资', { wages_owed: 'yes', wages_owed_months: 2 }], ['10月和11月工资都没发', { wages_owed: 'yes', wages_owed_months: 2 }], ['一共欠了我一万二工资', { wages_owed: 'yes', wages_owed_amount: 12000 }], ['工资都按时发了', { wages_owed: 'no' }], ['', {}]];
const WHY = [['没给理由', { termination_reason: 'none' }], ['HR说是末位淘汰', { termination_reason: 'incompetence' }], ['说部门撤销了', { termination_reason: 'layoff' }], ['说我业绩不达标', { termination_reason: 'incompetence' }], ['说是公司裁员', { termination_reason: 'layoff' }], ['说我旷工', { termination_reason: 'misconduct' }], ['', {}]];
const HOW = [['微信上通知的', { termination_form: 'chat' }], ['发了书面解除通知书', { termination_form: 'written' }], ['', {}]];
const ISS = [['经常加班没加班费', { other: 'overtime' }], ['没交社保', { other: 'social_insurance' }], ['年假一直没休', { other: 'annual_leave' }], ['', {}]];
const WAGE2 = [['底薪4500，提成每月两千左右', { monthly_wage: 6500 }], ['工资3到4千', { monthly_wage: 3000 }], ['每个月一万左右', { monthly_wage: 10000 }], ['年薪十二万', { monthly_wage: 10000 }], ['每天200块一个月干26天', { monthly_wage: 5200 }], ['月薪8,500元', { monthly_wage: 8500 }], ['一个月八千五', { monthly_wage: 8500 }], ['工资一万二', { monthly_wage: 12000 }], ['月薪1w2', { monthly_wage: 12000 }], ['工资7000', { monthly_wage: 7000 }]];
const EXTRA = [['我怀孕了', { other: 'pregnancy' }], ['我今年62岁了', { other: 'over_age' }], ['我是退休返聘的', { other: 'over_age' }], ['前阵子住院做了手术', { other: 'medical_leave' }], ['我是人力公司派到厂里的', { other: 'dispatch' }], ['公司叫杭州星河科技有限公司', { company_name: '杭州星河科技有限公司' }], ['我被逼着写了辞职信', { signed_exit_doc: 'yes', noResign: 1 }], ['', {}], ['', {}]];
const NEUTRAL = [['我老婆怀孕了', { not: 'pregnancy' }], ['我妈住院了', { not: 'medical_leave' }], ['听说同事也被开了', {}], ['期望下份工作月薪两万', {}], ['朋友说可以去仲裁', {}], ['', {}]];
const ASK = [['能赔多少钱', {}], ['我能拿到2N吗', {}], ['公司会不会反过来告我', {}], ['要不要请律师', {}], ['仲裁要多久', {}], ['需要准备什么材料', {}], ['如果公司不给钱怎么办', {}], ['', {}]];
const CITY = [['在杭州', {}], ['在成都上班，', {}], ['', {}]];
const run = (s, n, e) => { seed = s; EXT = e; let bad = 0; const out = [];
for (let i = 0; i < n; i++) {
  const ext = EXT;
  const parts = [START, END, ext ? (rnd(2) ? WAGE : WAGE2) : WAGE, CON, OWE].map(a => a[rnd(a.length)]);
  if (parts[1][1].wages_owed && parts[4][1].wages_owed === 'no') parts[4] = ['', {}];   // 「因为欠薪被迫辞职」和「工资都按时发了」自相矛盾，不拼
  if (ext && parts[1][1].separation === 'company_terminated' && !parts[1][1].noWhy) parts.push(WHY[rnd(WHY.length)], HOW[rnd(HOW.length)]);
  if (ext) parts.push(ISS[rnd(ISS.length)]);
  if (ext >= 2) parts.push(NEUTRAL[rnd(NEUTRAL.length)]);
  if (ext >= 2) parts.push(ASK[rnd(ASK.length)]);
  if (ext >= 2) { const x = EXTRA[rnd(EXTRA.length)]; if (!(x[1].noResign && /辞职信/.test(parts[1][0]))) parts.push(x); }
  // 打乱顺序（入职总在离职前面更自然，但也试反过来）
  const order = rnd(2) ? parts : [parts[1], parts[0], ...parts.slice(2)].sort(() => rnd(3) - 1);
  let text = CITY[rnd(3)][0] + order.map(p => p[0]).filter(Boolean).join('，');
  if (ext >= 2 && rnd(5) === 0) text = ['帮我老公问一下，', '替我妈咨询，', '我是帮朋友问的，'][rnd(3)] + text.replace(/我/g, '他');   // 第 167 轮：替家人朋友问
  let text2 = text;
  if (ext >= 4) text2 = text.replace(/，(?=\d|三年前)/g, ' ').replace(/[，。]/g, '');   // 下一段以数字开头时留一个空格（语音输入常见；完全粘连如「150010月」本身分不清）
  else if (ext >= 3) { const sep = ['，', '。', '；', '、', '！', ',', ' ']; text2 = text.split('，').map(x => x + (rnd(3) ? '' : ' ')).join(sep[rnd(sep.length)]); if (rnd(3) === 0) text2 = text2.replace(/\d/g, d => String.fromCharCode(d.charCodeAt(0) + 0xFEE0)); }
  const exp = Object.assign({}, ...parts.map(p => p[1])); const other = exp.other; const not = exp.not; delete exp.not; delete exp.other; delete exp.noWhy; delete exp.noResign;
  if (exp.separation !== 'company_terminated' && exp.separation !== 'resigned') delete exp.end_date;
  if (exp.separation === 'still_employed') delete exp.end_date;
  const got = F.keywordExtract(text2, '2026-12-09');
  const diff = Object.keys(exp).filter(k => JSON.stringify(got[k]) !== JSON.stringify(exp[k]));
  if (other && !(got.other_issues || []).includes(other)) diff.push('other'), got.other = got.other_issues, exp.other = other;
  if (not && not !== other && (got.other_issues || []).includes(not)) diff.push('not'), got.not = got.other_issues, exp.not = '不该有 ' + not;
  if (diff.length) { bad++; out.push(text2 + ' → ' + diff.map(k => `${k}: ${JSON.stringify(got[k])} ≠ ${JSON.stringify(exp[k])}`).join('; ')); }
}
return out; };
for (const [e, name] of [[0, '入职、离职（含被迫辞职、受不了就走了、上个月10号）、工资、合同、欠薪各多种说法任意顺序（第 140、158–160、167、169 轮）'], [1, '再加辞退理由（含末位淘汰、部门撤销）、通知方式、中文金额、年薪日薪、千分位、「3到4千」、底薪加中文提成、加班社保年假（第 141、159、161、175 轮）'], [2, '再加孕期、超龄、退休返聘、住院、派遣、公司全称、被逼写辞职信、节日和半年日期，夹「我老婆怀孕了」「我妈住院了」「同事也被开了」「期望下份工作月薪两万」这类干扰句，结尾再问一句「能赔多少」「要准备什么材料」，五分之一改成替家人朋友问（第 142、161、162、166、167 轮）'], [3, '再把逗号换成空格、顿号、感叹号、分号、半角逗号，夹全角数字（第 152 轮）'], [4, '整段没有标点，只在数字前留空格（语音输入常见，第 153、160 轮）']])
  test('组合拼接的描述每个字段都认对：' + name, () => { for (const s of [1, 2, 3, 4, 5]) assert.deepStrictEqual(run(s, 400, e).slice(0, 5), []); });
