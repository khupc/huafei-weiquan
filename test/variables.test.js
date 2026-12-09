// 2026-12 自主迭代的数据变量（D1–D3）：开了之后地区表有值，不开时 regions.js 原样
const test = require('node:test');
const assert = require('node:assert');

function fresh() {
  for (const k of Object.keys(require.cache)) if (/rules[\\/](regions|minwage-2026|cities-2026)\.js$/.test(k)) delete require.cache[k];
  return { R: require('../rules/regions.js'), M: require('../rules/minwage-2026.js'), C: require('../rules/cities-2026.js') };
}

test('D1 最低工资：按解除日取当时有效的标准', () => {
  const { R, M } = fresh();
  M.apply(R);
  assert.strictEqual(R.standardsFor('成都', '2026-11-30').min_wage, 2330);
  assert.strictEqual(R.standardsFor('成都', '2026-12-01').min_wage, 2500);
  assert.strictEqual(R.standardsFor('深圳', '2026-10-01').min_wage, 2700);
  assert.strictEqual(R.standardsFor('东莞', '2026-10-01').min_wage, 2300);
  assert.strictEqual(R.standardsFor('苏州', '2026-06-01').min_wage, 2660);
});

test('D1 没核到市区档的城市用本省最低一档，并写明可能更高', () => {
  const { R, M } = fresh();
  M.apply(R);
  const s = R.standardsFor('徐州', '2026-06-01');
  assert.strictEqual(s.min_wage, 2180);
  assert.match(s.min_wage_tier, /可能更高/);
});

test('D1 不开时省会以外仍为空', () => {
  const { R } = fresh();
  assert.strictEqual(R.standardsFor('徐州', '2026-06-01').min_wage, null);
});

test('D2 地级市管辖写进 application_format，不覆盖已核城市', () => {
  const { R, C } = fresh();
  const before = R.standardsFor('杭州', '2026-06-01').application_format.jurisdiction;
  C.apply(R);
  assert.match(R.standardsFor('温州', '2026-06-01').application_format.jurisdiction, /浙劳人仲〔2015〕7号/);
  assert.strictEqual(R.standardsFor('杭州', '2026-06-01').application_format.jurisdiction, before);
});

test('D3 四川其他市州用成都的提交路线', () => {
  const { R, C } = fresh();
  assert.ok(R.routeOf(R.standardsFor('绵阳', '2026-06-01').application_format).unverified);
  C.applySichuan(R);
  assert.strictEqual(R.routeOf(R.standardsFor('绵阳', '2026-06-01').application_format).type, 'online_then_window');
});

test('D1 已找到官方原文的省份不标待核，其余新标准仍标待核', () => {
  const { R, M } = fresh();
  M.apply(R);
  assert.doesNotMatch(R.standardsFor('银川', '2026-12-05').origin.min_wage, /待核/);
  assert.doesNotMatch(R.standardsFor('拉萨', '2026-12-05').origin.min_wage, /待核/);
  assert.match(R.standardsFor('合肥', '2026-12-05').origin.min_wage, /待核/);
});

test('D5 上一版最低工资：解除日在调整前按当时标准，广东四类对应正确', () => {
  const { R, M } = fresh();
  M.apply(R);
  assert.strictEqual(R.standardsFor('苏州', '2025-12-20').min_wage, 2490);
  assert.strictEqual(R.standardsFor('苏州', '2026-01-01').min_wage, 2660);
  assert.strictEqual(R.standardsFor('深圳', '2026-05-01').min_wage, 2520);
  assert.strictEqual(R.standardsFor('江门', '2026-05-01').min_wage, 1850);
  assert.strictEqual(R.standardsFor('梅州', '2026-05-01').min_wage, 1750);
  assert.strictEqual(R.standardsFor('梅州', '2026-09-01').min_wage, 2040);
});

test('D1 重庆新标准已对上官方文号和区县名单，不标待核', () => {
  const { R, M } = fresh();
  M.apply(R);
  assert.strictEqual(R.standardsFor('重庆', '2026-12-05').min_wage, 2500);
  assert.doesNotMatch(R.standardsFor('重庆', '2026-12-05').origin.min_wage, /待核/);
});

test('P18 按月数开的价只记月数，用户自己想要的不算', () => {
  const F = require('../engine/facts.js');
  assert.strictEqual(F.keywordExtract('公司说给我两个月工资作为补偿', '2026-12-08').company_offer_months, 2);
  assert.strictEqual(F.keywordExtract('HR说补偿给一个半月工资', '2026-12-08').company_offer_months, 1.5);
  assert.strictEqual(F.keywordExtract('我想要三个月补偿', '2026-12-08').company_offer_months, undefined);
  assert.strictEqual(F.keywordExtract('公司给我5万补偿', '2026-12-08').company_offer, 50000);
});

test('D6 工作日按国务院放假安排扣节假日、算调休上班日', () => {
  const P = require('../engine/procedure.js');
  assert.strictEqual(P.addWorkdays('2026-09-28', 5), '2026-10-10');   // 国庆 10-01–07 放假，10-10 周六上班
  assert.strictEqual(P.addWorkdays('2027-02-03', 5), '2027-02-17');   // 春节 02-05–13，02-14 周日上班
  assert.strictEqual(P.shiftWorkdays('2026-10-12', -3), '2026-10-08');
  assert.strictEqual(P.addWorkdays('2025-12-01', 5), '2025-12-08');   // 2025 年没有数据，只跳周末
});

test('关键词识别不把年份当月薪、不收不存在的日期（第 29 轮修）', () => {
  const F = require('../engine/facts.js');
  assert.strictEqual(F.keywordExtract('月薪一万二，2099年入职', '2026-12-08').monthly_wage, 12000);
  assert.strictEqual(F.keywordExtract('在深圳，2020年13月入职', '2026-12-08').start_date, undefined);
});

test('P25 关键词兜底补识别书面解除、30 天通知、拒签，且不把劳动者解除当成公司解除', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-08');
  assert.strictEqual(k('公司书面通知说我业绩不达标，当天就解除合同，没有提前30天通知').separation, 'company_terminated');
  assert.strictEqual(k('公司书面通知说我业绩不达标，当天就解除合同，没有提前30天通知').notice_30days, 'no');
  assert.strictEqual(k('我以公司拖欠工资为由提出解除劳动合同').separation, 'resigned');
  assert.strictEqual(k('我自己提出解除合同').separation, undefined);
  assert.strictEqual(k('公司书面通知过我签合同，我嫌条件不好一直没签').refused_to_sign, 'yes');
  const C = require('../eval/cases.json').cases;
  for (const c of C) { const x = k(c.narrative); for (const f of ['separation', 'termination_reason', 'termination_form', 'signed_contract', 'refused_to_sign', 'notice_30days']) if (x[f] !== undefined && c.facts[f] !== undefined) assert.strictEqual(x[f], c.facts[f], c.id + ' ' + f); }
});

test('P27 区县名认城市，会撞名的不收', () => {
  const F = require('../engine/facts.js');
  assert.strictEqual(F.cityAlias('我在朝阳区一家公司'), '北京');
  assert.strictEqual(F.cityAlias('在昆山做了两年'), '苏州');
  assert.strictEqual(F.cityAlias('顺德一家家具厂'), '佛山');
  assert.strictEqual(F.cityAlias('南京鼓楼区'), null);
  assert.strictEqual(F.cityAlias('在福田汽车上班'), null);
  assert.strictEqual(F.cityText('在中山大学当行政'), '在当行政');
  assert.doesNotMatch(F.cityText('广州北京路'), /北京/);
  assert.doesNotMatch(F.cityText('在阿里上班'), /阿里/);
  assert.match(F.cityText('西藏阿里地区'), /阿里/);
});

test('P28 怕被辞退、同事被辞退、假设和否定都不算已被辞退', () => {
  const F = require('../engine/facts.js');
  const sep = t => F.keywordExtract(t, '2026-12-09').separation;
  assert.strictEqual(sep('公司欠我两个月工资，我怕被辞退，还在职'), 'still_employed');
  assert.strictEqual(sep('我同事被辞退了，我还在上班'), 'still_employed');
  assert.strictEqual(sep('如果公司辞退我能拿多少'), undefined);
  assert.strictEqual(sep('公司没有辞退我，是我自己辞职的'), 'resigned');
  assert.strictEqual(sep('他们没说原因就把我辞退了'), 'company_terminated');
  assert.strictEqual(sep('上个月被口头通知明天别来了，没给理由'), 'company_terminated');
});

test('P28 没欠工资不当成欠薪', () => {
  const F = require('../engine/facts.js');
  const owed = t => F.keywordExtract(t, '2026-12-09').wages_owed;
  assert.strictEqual(owed('公司没有欠我工资'), 'no');
  assert.strictEqual(owed('工资都按时发了，没拖欠'), 'no');
  assert.strictEqual(owed('公司不欠工资，就是把我辞退了'), 'no');
  assert.strictEqual(owed('公司拖欠工资三个月'), 'yes');
  assert.strictEqual(owed('以前按时发，最近两个月工资没发'), 'yes');
  assert.strictEqual(owed('老板欠薪'), 'yes');
});

test('P29 中文数字的开价', () => {
  const F = require('../engine/facts.js');
  const offer = t => F.keywordExtract(t, '2026-12-09').company_offer;
  assert.strictEqual(offer('公司说补偿两万五'), 25000);
  assert.strictEqual(offer('HR说给一万补偿'), 10000);
  assert.strictEqual(offer('我想要公司赔偿五万'), undefined);
  assert.strictEqual(offer('公司欠我两万工资，没给补偿'), undefined);
  assert.strictEqual(offer('公司说补偿0元'), undefined);
});

test('P30 公司说 N+1、2N 只记加几、乘几', () => {
  const F = require('../engine/facts.js');
  const k = t => { const o = F.keywordExtract(t, '2026-12-09'); return [o.company_offer, o.company_offer_n_plus, o.company_offer_n_times]; };
  assert.deepStrictEqual(k('公司只愿意给N+1补偿'), [undefined, 1, undefined]);
  assert.deepStrictEqual(k('公司说给2N补偿'), [undefined, 0, 2]);
  assert.deepStrictEqual(k('我要求N+1补偿'), [undefined, undefined, undefined]);
});

test('P31 常见口语说法', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  const a = k('我22年10月进的公司，今年8月被开了');
  assert.deepStrictEqual([a.separation, a.start_date, a.end_date], ['company_terminated', '2022-10-01', '2026-08-01']);
  assert.strictEqual(k('干了两年半，老板让我明天别来了').start_date, '2024-06-09');
  assert.strictEqual(k('合同到期了公司说不续了').separation, undefined);   // 不认：rules.js 合同到期一律不给 N 的口径待律师定（见 P16 注释）
  assert.strictEqual(k('合同到期我不想续了').separation, undefined);
  assert.strictEqual(k('被公司优化了').separation, 'company_terminated');
  assert.strictEqual(k('我被开了个玩笑').separation, undefined);
  assert.strictEqual(k('2023年4月入职，我11月30日自己辞职了').end_date, '2026-11-30');
  assert.strictEqual(k('12月20日入职的，上周被辞退').start_date, '2025-12-20');
});

test('P32 工资口径：税前优先、底薪加提成取合计、年薪、月入', () => {
  const F = require('../engine/facts.js');
  const w = t => F.keywordExtract(t, '2026-12-09').monthly_wage;
  assert.strictEqual(w('基本工资2500，加上绩效一个月大概6000'), 6000);
  assert.strictEqual(w('税后9000，税前11000'), 11000);
  assert.strictEqual(w('年薪20万，做了3年'), 16667);
  assert.strictEqual(w('月入八千'), 8000);
  assert.strictEqual(w('工资7000，其中加班费2000'), 7000);
});

test('P31 前天、上周、入职半年', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.strictEqual(k('上周被辞退，2024年5月入职').end_date, '2026-12-02');
  assert.strictEqual(k('前天被辞退了，2025年1月入职').end_date, '2026-12-07');
  assert.strictEqual(k('入职半年，被辞退').start_date, '2026-06-09');
});

test('P33 解除通知书、离职申请、人事岗位、钉钉通知、劳动关系材料', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.strictEqual(k('公司给我发了解除劳动合同通知书').separation, 'company_terminated');
  assert.strictEqual(k('公司让我签离职协议我没签').signed_exit_doc, 'no');
  assert.strictEqual(k('我签了离职申请，写的个人原因').signed_exit_doc, 'yes');
  assert.strictEqual(k('我是公司的人事，负责签合同').hr_role, 'yes');
  assert.strictEqual(k('我就是做人事的').hr_role, 'yes');
  assert.strictEqual(k('我是做销售的，人事说我不合格').hr_role, undefined);
  assert.strictEqual(k('2024年3月入职，在钉钉上通知我不用来了').termination_form, 'chat');
  assert.strictEqual(k('工资是公司账户转的').labor_proof, 'payroll');
  assert.strictEqual(k('有工牌和打卡记录').labor_proof, 'badge');
  assert.strictEqual(k('没有工牌，也没打卡').labor_proof, undefined);
  assert.strictEqual(k('工资是老板微信转的').labor_proof, undefined);
});

test('P32 底薪加提成的合计用中文数字说', () => {
  const F = require('../engine/facts.js');
  assert.strictEqual(F.keywordExtract('底薪三千加提成，平均七千多', '2026-12-09').monthly_wage, 7000);
  assert.strictEqual(F.keywordExtract('底薪两千，加提成大概一万二', '2026-12-09').monthly_wage, 12000);
});

test('P31 「辞的职」算辞职', () => {
  const F = require('../engine/facts.js');
  assert.strictEqual(F.keywordExtract('我自己辞的职', '2026-12-09').separation, 'resigned');
});

test('P31 只有一个日期且说的是辞退那天，算离职日期', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.strictEqual(k('我记错了，是被辞退那天是11月21号').end_date, '2026-11-21');
  assert.strictEqual(k('2024年3月，被辞退').end_date, undefined);
  assert.strictEqual(k('2024年3月入职').end_date, undefined);
});

test('P31 不存在的日期（2 月 30 日）不收', () => {
  const F = require('../engine/facts.js');
  assert.strictEqual(F.keywordExtract('被辞退那天是2月30号', '2026-12-09').end_date, undefined);
  assert.strictEqual(F.keywordExtract('2024年2月29日入职，2026年11月1日被辞退', '2026-12-09').start_date, '2024-02-29');
});

test('P37 知识库有「离职多久内要申请仲裁」', () => {
  const A = require('../engine/assist.js');
  assert.ok(A.kb(null).some(e => e.id === 'FAQ-limit' && /1 年/.test(e.text)));
});

test('P31 「站长说不用跑了」「什么理由也没说」「我先跟公司提的」', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  const a = k('2025年4月30日站长说我不用跑了，没理由');
  assert.deepStrictEqual([a.separation, a.termination_form, a.termination_reason], ['company_terminated', 'oral', 'none']);
  assert.strictEqual(k('老板微信通知我不用来了，什么理由也没说').termination_reason, 'none');
  assert.strictEqual(k('是我自己先跟公司提想走的，最后签了协商一致解除协议').mutual_initiator, 'employee');
});

test('P38 按月说的欠薪相加', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  const a = k('2025年7月工资欠了8000，8月欠了6000，我2025年9月1日以公司欠薪为由辞职了');
  assert.deepStrictEqual([a.wages_owed_amount, a.wages_owed_months], [14000, 2]);
  const b = k('4月工资6000还没发，2025年4月30日店长说明天别来了');
  assert.deepStrictEqual([b.wages_owed, b.wages_owed_amount], ['yes', 6000]);
  assert.strictEqual(k('公司欠了3个月工资，每月7000').wages_owed_per_month, 7000);
});

test('P33 书面通知日到解除日满 30 天', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.strictEqual(k('2022年7月1日入职。公司说我不能胜任工作，2025年6月1日书面通知我，2025年7月1日解除合同。').notice_30days, 'yes');
  const b = k('公司说我不胜任，2025年6月20日书面通知我，2025年7月1日解除合同');
  assert.deepStrictEqual([b.notice_30days, b.start_date, b.end_date], ['no', undefined, '2025-07-01']);
});

test('P39 材料识别的日期写法换成标准日期，不存在的日期不收', () => {
  const D = require('../engine/docs.js');
  const st = { facts: {}, manual: {}, applicant: {}, respondent: {}, sources: {} };
  D.apply('contract', { start_date: '2024年3月1日', end_date: '2026-2-30' }, st, '劳动合同照片');
  assert.strictEqual(st.facts.start_date, '2024-03-01');
  assert.strictEqual(st.facts.end_date, undefined);
});

test('P39 工资流水识别的月份、金额写法也收', () => {
  const D = require('../engine/docs.js');
  const st = { facts: {}, manual: {}, applicant: {}, respondent: {}, sources: {} };
  const o = D.apply('wage', { months: [{ month: '2025年9月', gross: '8,000元' }, { month: '2025-10', gross: 9000 }, { month: '2025-11', gross: '1万' }] }, st, '工资流水照片');
  assert.strictEqual(o.wage.months, 3);
  assert.strictEqual(st.facts.monthly_wage, 9000);
});

test('第 62 轮：新说法不误认（流程被优化、开罚单、不让打卡、工资条没给）', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.strictEqual(k('公司流程被优化了，我还在职').separation, 'still_employed');
  assert.strictEqual(k('被开了一张罚单').separation, undefined);
  assert.strictEqual(k('我的岗位被优化了').separation, 'company_terminated');
  assert.strictEqual(k('公司不让我打卡').labor_proof, undefined);
  assert.strictEqual(k('工资条还没给我').wages_owed, undefined);
  assert.strictEqual(k('工资条还没给我').labor_proof, undefined);
});

test('第 63 轮：日子、涨幅、别人的事、保密协议不误认', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.strictEqual(k('工资每个月15号发').monthly_wage, undefined);
  assert.strictEqual(k('公司说给大家涨工资两千').monthly_wage, undefined);
  assert.strictEqual(k('我们部门领导被开除了').separation, undefined);
  assert.strictEqual(k('我同事的工资还没发').wages_owed, undefined);
  assert.strictEqual(k('公司让我签保密协议我没签').signed_exit_doc, undefined);
  assert.strictEqual(k('今年3月公司说要裁员，但没裁到我').end_date, undefined);
  assert.strictEqual(k('2025年6月1日领导说不要我了').separation, 'company_terminated');
});

test('第 64 轮：期望工资、别人被辞退、听说、开玩笑不误认', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.strictEqual(k('我在找新工作，期望月薪1万').monthly_wage, undefined);
  assert.strictEqual(k('去年公司辞退了一批人，我没事').separation, undefined);
  assert.strictEqual(k('我老公被公司辞退了，我帮他问').separation, undefined);
  assert.strictEqual(k('听说被辞退可以拿N+1').separation, undefined);
  assert.strictEqual(k('我们组长让我别来了，开玩笑的').separation, undefined);
  assert.strictEqual(k('今年2月被老板赶走了').separation, 'company_terminated');
});

test('P29 没说补偿两个字、但在说让你走时的开价', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.strictEqual(k('公司说给我一个月工资让我走').company_offer_months, 1);
  assert.strictEqual(k('公司愿意给两万块让我签字').company_offer, 20000);
  assert.strictEqual(k('公司说给我一个月时间考虑，签字离职').company_offer_months, undefined);
  assert.strictEqual(k('公司给我开工资8000，上个月被辞退').company_offer, undefined);
});

test('P40 公司全称前面的「我在」「一家叫」不算进公司名', () => {
  const F = require('../engine/facts.js');
  const c = t => F.keywordExtract(t, '2026-12-09').company_name;
  assert.strictEqual(c('我在杭州星河科技有限公司做行政，被辞退了'), '杭州星河科技有限公司');
  assert.strictEqual(c('我在一家叫深圳市腾达电子有限公司的厂上班'), '深圳市腾达电子有限公司');
  assert.strictEqual(c('苏州某某物流有限公司'), '苏州某某物流有限公司');
});

test('P41 带空格、横线的手机号和身份证号也遮掉', () => {
  const W = require('../engine/flow.js');
  assert.strictEqual(W.maskPII('手机 138-0000-1111'), '手机 [电话略]');
  assert.strictEqual(W.maskPII('身份证 320500 19900101 1234'), '身份证 [身份证号略]');
  assert.strictEqual(W.maskPII('工资 8000 1200 3400'), '工资 8000 1200 3400');
});

test('P30 「公司说给N+1」没说补偿两个字也认', () => {
  const F = require('../engine/facts.js');
  assert.strictEqual(F.keywordExtract('公司说给N+1我没同意', '2026-12-09').company_offer_n_plus, 1);
});

test('P32 模型提示词带税前、含提成的工资口径', () => {
  const F = require('../engine/facts.js');
  assert.match(F.extractPrompt('x', {}, '2026-12-09', null, null), /monthly_wage 取税前/);
});

test('P31 「三年前入职」「两年半前入职」按今天往前推', () => {
  const F = require('../engine/facts.js');
  assert.strictEqual(F.keywordExtract('三年前入职的，上个月被辞退', '2026-12-09').start_date, '2023-12-09');
  assert.strictEqual(F.keywordExtract('两年半前入职', '2026-12-09').start_date, '2024-06-09');
});

test('P45 退休返聘、领养老金的认出超龄；快退休、家人退休、到龄终止不算', () => {
  const F = require('../engine/facts.js');
  const E = require('../engine/engine.js');
  const has = t => (F.keywordExtract(t, '2026-12-09').other_issues || []).includes('over_age');
  assert.ok(has('我退休后被返聘到物业公司当保安，老板拖欠两个月工资'));
  assert.ok(has('领着养老金在厂里看门，被辞退了'));
  assert.ok(has('我今年63岁，在小区当保安'));
  for (const t of ['我今年58岁', '我妈65岁了', '干了61个月', '我妈退休了，我被辞退', '我快退休了公司把我辞退', '还没到退休年龄就被劝退', '公司说我到了退休年龄要终止合同', '同事退休后返聘了']) assert.ok(!has(t), t);
  const R = require('../rules/rules.js');
  assert.deepStrictEqual(R.ROUTES.over_age.when_issues, ['over_age']);
});

test('P31 试用期「没通过」「不符合录用条件」按公司给了别的理由', () => {
  const F = require('../engine/facts.js');
  assert.strictEqual(F.keywordExtract('公司说我试用期没通过，让我走', '2026-12-09').termination_reason, 'other');
  assert.strictEqual(F.keywordExtract('试用期被辞退了，没给理由', '2026-12-09').termination_reason, 'none');
});

test('P46 本人怀孕、产假、哺乳期出风险提醒；家人怀孕、打算要孩子不算', () => {
  const F = require('../engine/facts.js');
  const A = require('../engine/assist.js');
  const has = t => (F.keywordExtract(t, '2026-12-09').other_issues || []).includes('pregnancy');
  assert.ok(has('我怀孕三个月，公司把我辞退了'));
  assert.ok(has('哺乳期公司给我降工资'));
  for (const t of ['我老婆怀孕了，公司把我辞退', '同事休产假', '我打算要孩子，公司就劝退我']) assert.ok(!has(t), t);
  assert.match(A.codeRisks({ facts: { other_issues: ['pregnancy'], separation: 'company_terminated' } })[0].text, /第 42 条/);
  assert.strictEqual(A.codeRisks({ facts: {} }).length, 0);
});

test('P46 孕期以不胜任、经营困难解除按 2N', () => {
  const E = require('../engine/engine.js');
  assert.strictEqual(E.severance({ separation: 'company_terminated', termination_reason: 'incompetence', other_issues: ['pregnancy'] }).type, '2N');
  assert.strictEqual(E.severance({ separation: 'company_terminated', termination_reason: 'misconduct', other_issues: ['pregnancy'] }).alt, '0');
});

test('P47 本人生病住院出医疗期提醒；家人住院、工伤不算', () => {
  const F = require('../engine/facts.js');
  const A = require('../engine/assist.js');
  const iss = t => F.keywordExtract(t, '2026-12-09').other_issues || [];
  assert.ok(iss('我住院做手术请了一个月病假，回来公司就辞退了').includes('medical_leave'));
  assert.ok(!iss('我妈住院我请假照顾，公司把我开了').includes('medical_leave'));
  assert.ok(!iss('在工地摔伤骨折住院').includes('medical_leave'));
  assert.match(A.codeRisks({ facts: { other_issues: ['medical_leave'] } })[0].text, /3 到 24 个月/);
});

test('P48 因公司没交社保辞职按被迫辞职 N', () => {
  const E = require('../engine/engine.js');
  assert.strictEqual(E.severance({ separation: 'resigned', other_issues: ['social_insurance'] }).type, 'N');
  assert.strictEqual(E.severance({ separation: 'resigned' }).type, '0');
});

test('P45–P47 否定说法不认（我没有怀孕、不是退休返聘、没生病）', () => {
  const F = require('../engine/facts.js');
  for (const t of ['我没有怀孕', '我不是退休返聘', '我没生病']) assert.ok(!(F.keywordExtract(t, '2026-12-09').other_issues || []).length, t);
});

test('P45 「退休金每月2000」不当工资，也认超龄', () => {
  const F = require('../engine/facts.js');
  const o = F.keywordExtract('退休金每月2000，又在超市打工，月薪3000，老板欠我一个月工资', '2026-12-09');
  assert.strictEqual(o.monthly_wage, 3000);
  assert.ok(!o.wages_owed_per_month);
  assert.ok(o.other_issues.includes('over_age'));
});

test('P30 开价半句没写主语时往前一句找公司（「公司说岗位取消了，给N+1」）', () => {
  const F = require('../engine/facts.js');
  assert.strictEqual(F.keywordExtract('公司说岗位取消了，给N+1', '2026-12-09').company_offer_n_plus, 1);
  assert.strictEqual(F.keywordExtract('公司要裁员，我想要N+1', '2026-12-09').company_offer_n_plus, undefined);
});

test('P38/P31 中文数字欠薪总数、旷工按违纪', () => {
  const F = require('../engine/facts.js');
  assert.strictEqual(F.keywordExtract('老板拖了我三个月工资没发，一共一万二', '2026-12-09').wages_owed_amount, 12000);
  assert.strictEqual(F.keywordExtract('HR说我旷工三天要开除我', '2026-12-09').termination_reason, 'misconduct');
});

test('P30 「公司说我不能胜任，给了一个月工资就让我走了」按月数记开价', () => {
  const F = require('../engine/facts.js');
  assert.strictEqual(F.keywordExtract('公司说我不能胜任，给了一个月工资就让我走了', '2026-12-09').company_offer_months, 1);
});

test('P31/P32/P38 区间日期、实际发的工资、半年欠薪、辞退N个月了', () => {
  const F = require('../engine/facts.js');
  const a = F.keywordExtract('2023年5月到2025年11月在公司上班', '2026-12-09');
  assert.deepStrictEqual([a.start_date, a.end_date], ['2023-05-01', '2025-11-01']);
  assert.strictEqual(F.keywordExtract('合同上写的月薪5000，实际每月发8000', '2026-12-09').monthly_wage, 8000);
  assert.strictEqual(F.keywordExtract('公司拖欠了半年工资，每个月5000', '2026-12-09').wages_owed_months, 6);
  assert.strictEqual(F.keywordExtract('被辞退两个月了', '2026-12-09').end_date, '2026-10-09');
});

test('P31 签合同的日子不当入职、只说年份的入职不拿别的日期顶替、干了四个多月、把我辞了', () => {
  const F = require('../engine/facts.js');
  const a = F.keywordExtract('入职两年，2024年12月签的合同，公司今年8月把我开了', '2026-12-09');
  assert.deepStrictEqual([a.start_date, a.end_date], ['2024-08-01', '2026-08-01']);
  const b = F.keywordExtract('2020年入职，今年10月被裁', '2026-12-09');
  assert.deepStrictEqual([b.start_date, b.end_date], [undefined, '2026-10-01']);
  assert.strictEqual(F.keywordExtract('干了四个多月，被辞退了', '2026-12-09').start_date, '2026-08-09');
  assert.strictEqual(F.keywordExtract('上个月公司把我辞了', '2026-12-09').separation, 'company_terminated');
});

test('P31 HR 让签协商解除、我还没签：公司先提，不把「上周」当离职日', () => {
  const F = require('../engine/facts.js');
  const o = F.keywordExtract('上周五被HR叫去说公司架构调整，让我签协商解除协议，给N+1，我还没签', '2026-12-09');
  assert.strictEqual(o.mutual_initiator, 'company');
  assert.strictEqual(o.end_date, undefined);
});

test('P38 中文金额（两万五千、一万二千三百）、包工头欠钱、一年零三个月、睡岗', () => {
  const F = require('../engine/facts.js');
  assert.strictEqual(F.keywordExtract('公司欠我两万五千块', '2026-12-09').wages_owed_amount, 25000);
  assert.strictEqual(F.keywordExtract('包工头欠我们三万块钱跑了', '2026-12-09').wages_owed_amount, 30000);
  assert.strictEqual(F.keywordExtract('干了一年零三个月，被辞退了', '2026-12-09').start_date, '2025-09-09');
  assert.strictEqual(F.keywordExtract('队长说我睡岗把我开除了', '2026-12-09').termination_reason, 'misconduct');
});

test('P38 在职欠薪说法：拖了两个月、10月和11月没发、先发了3000还差4000', () => {
  const F = require('../engine/facts.js');
  assert.strictEqual(F.keywordExtract('公司说下个月统一发，已经拖了两个月', '2026-12-09').wages_owed_months, 2);
  assert.strictEqual(F.keywordExtract('10月和11月的工资都没发，每月7500', '2026-12-09').wages_owed_months, 2);
  const o = F.keywordExtract('老板说钱紧，9月工资先发了3000，还差4000没发', '2026-12-09');
  assert.strictEqual(o.wages_owed_amount, 4000); assert.ok(!o.monthly_wage);
});

test('P31/P33/P38 「还没离职」算在职；「公司不给我发工资」是欠薪，不是工资流水', () => {
  const F = require('../engine/facts.js');
  const o = F.keywordExtract('我没有离职，公司就不给我发工资了', '2026-12-09');
  assert.strictEqual(o.separation, 'still_employed'); assert.strictEqual(o.wages_owed, 'yes'); assert.strictEqual(o.labor_proof, undefined);
});

test('P31/P32 补签只说月份、干了快十年、税前中文金额、口头约定没签合同', () => {
  const F = require('../engine/facts.js');
  assert.strictEqual(F.keywordExtract('2025年3月入职，9月补签', '2026-12-09').contract_signed_date, '2025-09-01');
  assert.strictEqual(F.keywordExtract('2024年10月入职，2月补签了合同', '2026-12-09').contract_signed_date, '2025-02-01');
  assert.strictEqual(F.keywordExtract('干了快十年', '2026-12-09').start_date, '2016-12-09');
  assert.strictEqual(F.keywordExtract('月薪税后一万五，税前大概两万', '2026-12-09').monthly_wage, 20000);
  assert.strictEqual(F.keywordExtract('一直是口头约定，没有书面的东西', '2026-12-09').signed_contract, 'no');
});

test('P32 「1w2」「1.2w」、底薪加提成说「差不多六七千」', () => {
  const F = require('../engine/facts.js');
  assert.strictEqual(F.keywordExtract('月薪1w2', '2026-12-09').monthly_wage, 12000);
  assert.strictEqual(F.keywordExtract('一个月1.2w', '2026-12-09').monthly_wage, 12000);
  assert.strictEqual(F.keywordExtract('底薪两千五，提成另算，一个月拿到手差不多六七千', '2026-12-09').monthly_wage, 6000);
});

test('P31 七月份、23年的3月、没说年份的入职日晚于离职日时往前推一年', () => {
  const F = require('../engine/facts.js');
  assert.strictEqual(F.keywordExtract('前年七月份入职，上个月中旬被辞退', '2026-12-09').start_date, '2024-07-01');
  assert.strictEqual(F.keywordExtract('23年的3月入职', '2026-12-09').start_date, '2023-03-01');
  assert.strictEqual(F.keywordExtract('12月1号开始上班的，干到今年5月20号被开除', '2026-12-09').start_date, '2025-12-01');
});

test('P31 被解除了、别去了、邮件终止劳动关系、明天不用来、迟到不服从按违纪；合同到期终止不认', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.strictEqual(k('钉钉上发了个通知说我被解除了').separation, 'company_terminated');
  assert.strictEqual(k('收到一封邮件说终止劳动关系').termination_form, 'written');
  assert.strictEqual(k('HR在群里@我说明天不用来').termination_form, 'chat');
  assert.strictEqual(k('公司说我经常迟到，把我辞退了').termination_reason, 'misconduct');
  assert.strictEqual(k('合同到期终止劳动关系').separation, undefined);
  assert.strictEqual(k('老板让我明天别来晚了').separation, undefined);
});

test('P33/P31 「我是通过人力公司派到工厂的」不是人事岗位，是派遣', () => {
  const F = require('../engine/facts.js');
  const o = F.keywordExtract('我是通过人力公司派到工厂的，工厂说不要我了', '2026-12-09');
  assert.strictEqual(o.hr_role, undefined); assert.ok(o.other_issues.includes('dispatch'));
  assert.strictEqual(F.keywordExtract('我就是公司的人事，负责签合同', '2026-12-09').hr_role, 'yes');
});

test('P31 「公司只肯给我一万」「老板说最多给两个月」是开价；「老板只给发了3000工资」不是', () => {
  const F = require('../engine/facts.js');
  assert.strictEqual(F.keywordExtract('公司只肯给我一万，我觉得太少', '2026-12-09').company_offer, 10000);
  assert.strictEqual(F.keywordExtract('老板说最多给两个月，再多没有', '2026-12-09').company_offer_months, 2);
  assert.strictEqual(F.keywordExtract('老板只给发了3000工资', '2026-12-09').company_offer, undefined);
});

test('P33 交了公积金能证明劳动关系；什么证据都没有记成没有材料；补偿什么都没有不算', () => {
  const F = require('../engine/facts.js');
  assert.strictEqual(F.keywordExtract('公司给我交了公积金', '2026-12-09').labor_proof, 'social');
  assert.strictEqual(F.keywordExtract('什么证据都没有', '2026-12-09').labor_proof, 'none');
  assert.strictEqual(F.keywordExtract('补偿什么都没有', '2026-12-09').labor_proof, undefined);
});

test('P40 公司名带字母、括号、分公司；「入职了一家叫做…」', () => {
  const F = require('../engine/facts.js');
  assert.strictEqual(F.keywordExtract('公司名字是苏州XX物流有限公司苏州分公司', '2026-12-09').company_name, '苏州XX物流有限公司苏州分公司');
  assert.strictEqual(F.keywordExtract('我在ABC（中国）有限公司做销售', '2026-12-09').company_name, 'ABC（中国）有限公司');
  assert.strictEqual(F.keywordExtract('入职了一家叫做上海明天网络科技有限公司的公司', '2026-12-09').company_name, '上海明天网络科技有限公司');
});

test('P33 第 124 轮：免责声明、辞职信算签过离职文件；什么都没签算没签', () => {
  const F = require('../engine/facts.js');
  assert.strictEqual(F.keywordExtract('离职时让我签了一份声明，说双方没有争议').signed_exit_doc, 'yes');
  assert.strictEqual(F.keywordExtract('我被逼着写了辞职信').signed_exit_doc, 'yes');
  assert.strictEqual(F.keywordExtract('我被逼着写了辞职信').separation, undefined);
  assert.strictEqual(F.keywordExtract('我写了辞职信，因为公司欠了我两个月工资').separation, 'resigned');
  assert.strictEqual(F.keywordExtract('我什么都没签，公司就让我走了').signed_exit_doc, 'no');
  assert.strictEqual(F.keywordExtract('我在离职交接单上签了字').signed_exit_doc, undefined);
});

test('P33 第 125 轮：周末上班没调休、996 算加班；按最低档交社保算社保问题；「从来不加班」不算', () => {
  const F = require('../engine/facts.js');
  const oi = t => F.keywordExtract(t).other_issues || [];
  assert.ok(oi('周末也要上班，没有调休也没钱').includes('overtime'));
  assert.ok(oi('我们是996，从来没加班费').includes('overtime'));
  assert.ok(oi('加班到晚上十点没有加班费').includes('overtime'));
  assert.ok(!oi('我从来不加班，公司还说我效率低把我开了').includes('overtime'));
  assert.ok(oi('社保是按最低档交的').includes('social_insurance'));
});

test('P32 第 126 轮：年薪中文、各项相加、日薪乘天数', () => {
  const F = require('../engine/facts.js');
  const w = t => F.keywordExtract(t, '2026-12-09').monthly_wage;
  assert.strictEqual(w('年薪十二万'), 10000);
  assert.strictEqual(w('基本工资2500，绩效2000，餐补500'), 5000);
  assert.strictEqual(w('底薪3000，提成每月大概2000'), 5000);
  assert.strictEqual(w('底薪3000，绩效1000，到手一共4500'), 4500);
  assert.strictEqual(w('每天200块，一个月干26天'), 5200);
});

test('P31 第 127 轮：上周五、11月底、下半年、年份+节日、整整五年', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.strictEqual(k('去年过完年入职的，上周五被辞退').end_date, '2026-12-04');
  assert.strictEqual(k('23年5月8号进的厂，11月底走的').end_date, '2026-11-30');
  assert.strictEqual(k('从2022年下半年开始干，干到今年8月').start_date, '2022-07-01');
  const a = k('2021年国庆后入职，今年双十一被裁');
  assert.strictEqual(a.start_date, '2021-10-01'); assert.strictEqual(a.end_date, '2026-11-11');
  assert.strictEqual(k('我在这干了整整五年，上个月被辞退').start_date, '2021-11-01');
  assert.strictEqual(k('国庆节值班三天，没给任何补贴').start_date, undefined);
});

test('P27 第 128 轮：雄安、西二旗这类叫法认城市', () => {
  const F = require('../engine/facts.js');
  assert.strictEqual(F.cityAlias('我们是在雄安干活'), '雄安新区');
  assert.strictEqual(F.cityAlias('在西二旗上班'), '北京');
});

test('P31 第 129 轮：「入职半年后才签合同」是补签，不是入职半年；补签日期按入职日推', () => {
  const F = require('../engine/facts.js');
  const a = F.keywordExtract('入职半年后才签的合同', '2026-12-09');
  assert.strictEqual(a.signed_contract, 'later'); assert.strictEqual(a.start_date, undefined);
  const b = F.keywordExtract('2024年3月入职，干了一年才签合同', '2026-12-09');
  assert.strictEqual(b.contract_signed_date, '2025-03-01');
});

test('P31 第 130 轮：按自动离职处理、末位淘汰、把我们都裁了、不适合岗位', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.deepStrictEqual([k('说我旷工三天，按自动离职处理').separation, k('说我旷工三天，按自动离职处理').termination_reason], ['company_terminated', 'misconduct']);
  assert.strictEqual(k('HR说是末位淘汰').termination_reason, 'incompetence');
  assert.strictEqual(k('疫情期间公司效益不好，把我们都裁了').termination_reason, 'layoff');
  assert.strictEqual(k('领导说我不适合这个岗位，让我走').termination_reason, 'incompetence');
  assert.strictEqual(k('我自动离职了，公司扣了我半个月工资').separation, 'resigned');
});

test('P28 第 132 轮：「也不说辞退」「没说辞退我」不算被辞退；工牌被收走不算有工牌', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.strictEqual(k('公司不让我上班但也不说辞退').separation, undefined);
  assert.strictEqual(k('公司没说辞退我，就是不发工资').separation, undefined);
  assert.strictEqual(k('他们没说原因就把我辞退了').separation, 'company_terminated');
  assert.strictEqual(k('工牌被收走了，说明天不用来了').labor_proof, undefined);
});

test('P31/P38 第 136 轮：仍在岗、我没走、准备离职算在职；工资一直拖、就是不发钱算欠薪', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.deepStrictEqual([k('目前仍在岗，但工资一直拖').separation, k('目前仍在岗，但工资一直拖').wages_owed], ['still_employed', 'yes']);
  assert.strictEqual(k('我没走，还在厂里干，就是不发钱').wages_owed, 'yes');
  assert.strictEqual(k('我准备下个月离职，现在欠我两个月工资').separation, 'still_employed');
});

test('P37 第 138 轮：离职证明、没签合同、去哪申请三问有现成回答', () => {
  const A = require('../engine/assist.js');
  const ids = A.kb ? A.kb(null).map(e => e.id) : [];
  for (const id of ['FAQ-cert', 'FAQ-nocontract', 'FAQ-venue', 'FAQ-reject', 'FAQ-absent', 'FAQ-overdue']) assert.ok(ids.includes(id), id);
});

test('P31 第 143 轮：2022年底、去年底、大前天、上上周', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.strictEqual(k('2022年底入职，上个月被辞退').start_date, '2022-12-01');
  assert.strictEqual(k('去年底被辞退，2020年入职').end_date, '2025-12-01');
  assert.strictEqual(k('大前天被辞退了').end_date, '2026-12-06');
  assert.strictEqual(k('上上周被开了').end_date, '2026-11-25');
});

test('P32 第 151 轮：全角数字、千分位、8千5', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.strictEqual(k('月薪８０００，２０２３年５月入职').monthly_wage, 8000);
  assert.strictEqual(k('月薪8,000元').monthly_wage, 8000);
  assert.strictEqual(k('月薪8千5').monthly_wage, 8500);
  assert.strictEqual(k('公司一共欠了我12,000元工资').wages_owed_amount, 12000);
});

test('P28 第 163 轮：替家人朋友问的，说的那个人就是劳动者', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.strictEqual(k('帮我老公问一下，他被辞退了，月薪8000').separation, 'company_terminated');
  assert.deepStrictEqual(k('替我老婆咨询，她怀孕了被公司辞退，入职两年').other_issues, ['pregnancy']);
  const f = k('我帮我朋友问的，他被开了，工资还欠两个月');
  assert.strictEqual(f.wages_owed, 'yes'); assert.strictEqual(f.wages_owed_months, 2);
  // 没说替谁问的，第三人照旧不算
  assert.strictEqual(k('同事被辞退了，我也怕被辞退').separation, undefined);
  assert.strictEqual(k('我老婆怀孕了，我上个月被辞退').other_issues, undefined);
  assert.match(F.extractPrompt('x', {}, '2026-12-09'), /替家人朋友问的/);
});

test('P31 第 164 轮：「我受不了就走了」是辞职，「让我就走了」是辞退', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.strictEqual(k('老板天天骂我，我受不了就走了').separation, 'resigned');
  assert.strictEqual(k('我实在受不了只好辞了').separation, 'resigned');
  assert.strictEqual(k('公司说我不行，让我就走了').separation, 'company_terminated');
  assert.strictEqual(k('老板让我走了').separation, 'company_terminated');
  assert.strictEqual(k('领导让我走个流程').separation, undefined);
});

test('P29 第 165 轮：「公司开价2万」「老板出价三万五」记成公司开价，自己开价不算', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.strictEqual(k('公司开价2万，我觉得太少').company_offer, 20000);
  assert.strictEqual(k('老板出价三万五').company_offer, 35000);
  assert.strictEqual(k('我开价5万公司不同意').company_offer, undefined);
});

test('P46 第 166 轮：「需要准备什么材料我怀孕了」认孕期，「现在怀孕了吗」「打算要孩子」不认', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.deepStrictEqual(k('上个月被辞退需要准备什么材料我怀孕了').other_issues, ['pregnancy']);
  assert.deepStrictEqual(k('我怀孕了没告诉公司').other_issues, ['pregnancy']);
  assert.strictEqual(k('我们打算明年要孩子，现在怀孕了吗不确定').other_issues, undefined);
  assert.strictEqual(k('期望下份工作月薪两万一个月八千五').monthly_wage, 8500);
});

test('P31 第 168 轮：「嫌我年纪大」「看我不顺眼」按给了别的理由，「上班玩手机」按违纪', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.strictEqual(k('公司嫌我年纪大把我辞退了').termination_reason, 'other');
  assert.strictEqual(k('领导看我不顺眼就把我辞退了').termination_reason, 'other');
  assert.strictEqual(k('说我上班玩手机把我开除了').termination_reason, 'misconduct');
});

test('P31/P34 第 169 轮：「上个月10号」记到 10 日；没标点的问句结尾当分句', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.strictEqual(k('上个月10号被公司辞退了').end_date, '2026-11-10');
  assert.strictEqual(k('这个月三号被开了').end_date, '2026-12-03');
  assert.strictEqual(k('上个月31号被辞退').end_date, '2026-11-30');
  assert.strictEqual(k('上个月被辞退').end_date, '2026-11-01');
  assert.strictEqual(k('如果公司不给钱怎么办上周一被开了').separation, 'company_terminated');
  assert.strictEqual(k('如果公司辞退我怎么办').separation, undefined);
});

test('P49 第 173 轮：兼职、小时工提示非全日制，辞退赔偿和二倍工资标有争议', () => {
  const F = require('../engine/facts.js');
  const E = require('../engine/engine.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  const f = k('在杭州一家奶茶店做兼职，每天干4个小时，2025年5月开始，上个月20号老板说不用来了，没签合同，每月3000，还欠我半个月工资1500');
  assert.deepStrictEqual(f.other_issues, ['part_time']);
  assert.strictEqual(f.wages_owed_amount, 1500);
  assert.strictEqual(f.monthly_wage, 3000);
  assert.deepStrictEqual(k('我在奶茶店做小时工，时薪20，老板说不用来了').other_issues, ['part_time']);
  for (const t of ['我不是兼职，是全职', '我下班后做兼职赚外快', '我每天干8个小时', '我老婆是兼职']) assert.strictEqual(k(t).other_issues, undefined, t);
  const a = E.analyze({ ...f, termination_reason: 'none' }, { min_wage: 2660 }, {}, '2026-12-09');
  const tier = id => (a.claims.find(c => c.id === id) || {}).tier;
  assert.strictEqual(tier('illegal_termination'), '有争议');
  assert.strictEqual(tier('double_wage'), '有争议');
  assert.notStrictEqual(tier('unpaid_wages'), '有争议');
  assert.ok(require('../rules/rules.js').ROUTES.part_time);
});

test('P38 第 173 轮：「还欠我半个月工资1500」「还欠4000没发」认欠薪金额，不当月薪', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.strictEqual(k('还欠我半个月工资1500').monthly_wage, undefined);
  assert.strictEqual(k('还欠我半个月工资1500').wages_owed_amount, 1500);
  assert.strictEqual(k('还欠4000没发').wages_owed_amount, 4000);
  assert.strictEqual(k('还欠我工资3个月').wages_owed_amount, undefined);
  assert.strictEqual(k('欠了我工资5000元，月薪8000').monthly_wage, 8000);
});

test('P38 第 174 轮：「公司不给工资」「老板一直不给我们发工资」认欠薪，假设句不认', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.strictEqual(k('我是实习生，公司不给工资').wages_owed, 'yes');
  assert.strictEqual(k('老板一直不给我们发工资').wages_owed, 'yes');
  assert.strictEqual(k('如果公司不给工资怎么办').wages_owed, undefined);
  assert.strictEqual(k('公司不给工资条').wages_owed, undefined);
});

test('P32 第 175 轮：底薪加中文提成相加、「3到4千」取小、「不到一万」不当月薪、「每个月一万左右」', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.strictEqual(k('底薪4500，提成每月两千左右').monthly_wage, 6500);
  assert.strictEqual(k('底薪三千，绩效一千五').monthly_wage, 4500);
  assert.strictEqual(k('工资3到4千').monthly_wage, 3000);
  assert.strictEqual(k('工资3、4千').monthly_wage, 3000);
  assert.strictEqual(k('工资不到一万').monthly_wage, undefined);
  assert.strictEqual(k('每个月一万左右').monthly_wage, 10000);
  assert.strictEqual(k('每个月加班60小时').monthly_wage, undefined);
});

test('P38 第 177 轮：按月说的欠薪每个月都记、「工资欠了8000」不当月薪', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.strictEqual(k('公司拖欠工资，10月的8000和11月的4000都没发').wages_owed_amount, 12000);
  assert.strictEqual(k('公司拖欠工资，10月8000，11月4000').wages_owed_amount, 12000);
  const f = k('7月工资欠了8000，8月欠了6000');
  assert.strictEqual(f.wages_owed_amount, 14000); assert.strictEqual(f.monthly_wage, undefined);
  assert.strictEqual(k('我10月入职，11月8000').wages_owed_amount, undefined);
});

test('P31 第 178 轮：「三年多前」「前年春节后」「3月中旬」「去年年中」「22/3/15」', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.strictEqual(k('三年多前入职的').start_date, '2023-12-09');
  assert.strictEqual(k('前年春节后入职').start_date, '2024-02-01');
  assert.strictEqual(k('2022年3月中旬入职').start_date, '2022-03-15');
  assert.strictEqual(k('去年年中入职').start_date, '2025-07-01');
  assert.strictEqual(k('22/3/15入职').start_date, '2022-03-15');
  assert.strictEqual(k('今年中秋被辞退').end_date, undefined);
});

test('P31 第 179 轮：「入职半年才签」是补签，电子合同是书面合同', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  const f = k('2022年3月入职，入职半年才签');
  assert.strictEqual(f.signed_contract, 'later'); assert.strictEqual(f.contract_signed_date, '2022-09-01');
  assert.strictEqual(k('在钉钉上签的电子合同').signed_contract, 'yes');
  assert.strictEqual(k('没签电子合同').signed_contract, 'no');
});

test('P37 第 181 轮：试用期、怀孕、兼职被辞退和加班费有现成回答，条文写明', () => {
  const A = require('../engine/assist.js');
  const kb = A.kb ? A.kb() : null;
  if (!kb) return;
  for (const [id, law] of [['FAQ-probation', /第 21 条/], ['FAQ-pregnant', /第 42 条第 4 项/], ['FAQ-parttime', /第 71 条/], ['FAQ-overtime', /劳动法第 44 条/], ['FAQ-deposit', /第 84 条/], ['FAQ-social', /第 38 条第 1 款第 3 项/]]) {
    const it = kb.find(x => x.id === id); assert.ok(it, id); assert.match(it.text, law);
  }
});

test('P31 第 182 轮：「HR让我主动离职」不当自己辞职，「被layoff」认辞退', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.strictEqual(k('HR让我主动离职').separation, undefined);
  assert.strictEqual(k('HR让我主动离职，我就写了辞职信').separation, 'resigned');
  assert.strictEqual(k('我主动离职的').separation, 'resigned');
  const f = k('我被layoff了');
  assert.strictEqual(f.separation, 'company_terminated'); assert.strictEqual(f.termination_reason, 'layoff');
});

test('P31/P33 第 183 轮：「公司跟我协商解除……我签了协议」记成公司提出、签过协议', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  const f = k('公司跟我协商解除，给了N+1，我签了协议，钱也到账了');
  assert.strictEqual(f.mutual_initiator, 'company'); assert.strictEqual(f.signed_exit_doc, 'yes');
  assert.strictEqual(k('公司跟我协商解除，我还没签').signed_exit_doc, undefined);
});

test('P30 第 184 轮：「公司把我辞退了，赔了我两万块」记开价；「给了我3000元」没说补偿不记', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.strictEqual(k('上个月10号公司把我辞退了，赔了我两万块，让我签了离职协议').company_offer, 20000);
  assert.strictEqual(k('公司把我辞退了，给了我3000元补偿').company_offer, 3000);
  assert.strictEqual(k('公司把我辞退了，给了我3000元').company_offer, undefined);
  assert.strictEqual(k('公司把我辞退了，给了我一个月时间找工作').company_offer, undefined);
});

test('P33 第 185 轮：「2007年入职」里的 007 不当加班', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.strictEqual(k('我是2007年入职的，月薪3万，被辞退了').other_issues, undefined);
  assert.deepStrictEqual(k('天天007').other_issues, ['overtime']);
  assert.deepStrictEqual(k('公司是996，没加班费').other_issues, ['overtime']);
});

test('P31/P32 第 187 轮：一段真实口吻的长描述（转正后工资、岗位合并办交接、叫到办公室）', () => {
  const F = require('../engine/facts.js');
  const f = F.keywordExtract('我是去年三月份经朋友介绍进的这家公司，做仓库管理，一开始说好试用期三个月，转正后五千五，后来实际每个月到手也就四千八左右，因为扣了社保。干了快两年吧，上周四主管突然把我叫到办公室，说公司要降本增效，我这个岗位要合并，让我这周五之前办交接，我问有没有补偿，他说要等HR通知。到现在HR也没联系我，钉钉已经把我踢出群了，门禁卡也用不了。合同是签了的，一年一签，今年三月续签过。', '2026-12-09');
  assert.strictEqual(f.monthly_wage, 5500);
  assert.strictEqual(f.separation, 'company_terminated');
  assert.strictEqual(f.termination_form, 'oral');
  assert.strictEqual(f.termination_reason, 'layoff');
  assert.strictEqual(f.start_date, '2025-03-01');
  assert.strictEqual(F.keywordExtract('老板叫我去办公室，说明天别来了', '2026-12-09').termination_form, 'oral');
});

test('P31/P33/P38 第 188 轮：五段真实口吻描述', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  const a = k('我在深圳一家电子厂上班，2021年7月进去的，流水线普工，底薪2360加班费另算，一个月下来五六千。厂里一直没给我们交社保，合同也没签。上个月月底组长跟我说下个月不用来了，说订单少了。工资还欠我十月份的一个月没发。');
  assert.strictEqual(a.start_date, '2021-07-01'); assert.strictEqual(a.end_date, '2026-11-30'); assert.strictEqual(a.termination_reason, 'layoff');
  assert.ok(a.other_issues.includes('social_insurance'));
  const b = k('我老公在苏州一家物流公司开车，干了三年多，月薪九千左右，上个礼拜因为跟客户吵架，公司说他违反规定直接开除了，给了一张解除通知书，什么补偿都没有。合同签了。');
  assert.strictEqual(b.signed_contract, 'yes'); assert.strictEqual(b.termination_reason, 'misconduct'); assert.strictEqual(b.end_date, '2026-12-02');
  const d = k('在成都一家餐馆当服务员，老板说好一个月四千，干了八个月，从来没签过合同，九月和十月的工资一直拖着不给，我实在没办法上周辞职了。');
  assert.strictEqual(d.wages_owed_months, 2); assert.strictEqual(d.separation, 'resigned');
});

test('P31 第 189 轮：「签了…合同」「没…理由」不跨句号', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.strictEqual(k('我签了。合同到期没续').signed_contract, undefined);
  assert.strictEqual(k('公司把我辞退了，没给理由').termination_reason, 'none');
  assert.notStrictEqual(k('公司把我辞退了，没给补偿。理由是业绩不达标').termination_reason, 'none');
});

test('P31/P33/P45 第 190 轮：骑手、派遣、孕期被威胁辞退、63岁保安、病后待岗五段描述', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  const a = k('我是美团外卖骑手，在广州跑了两年，站长上周说我差评多不让我跑了，账号也被封了，每个月能挣七八千，没签过合同，社保也没有。');
  assert.strictEqual(a.separation, 'company_terminated'); assert.ok(a.other_issues.includes('social_insurance'));
  const c = k('我怀孕五个月了，在南京一家贸易公司做会计，2020年入职，月薪七千，上周公司说我经常请假产检，影响工作，让我主动辞职，我没同意，他们就说要辞退我，还没正式通知。');
  assert.strictEqual(c.separation, undefined);
  const d = k('我今年63了，在小区当保安，物业公司没给交社保，一个月三千二，干了四年，上个月物业换了，新物业不要我了。');
  assert.ok(d.other_issues.includes('over_age')); assert.ok(d.other_issues.includes('social_insurance')); assert.strictEqual(d.labor_proof, undefined);
  assert.strictEqual(k('我去年做了手术，休了两个月病假，回来后公司说我岗位已经有人了，让我先待岗，待岗期间每月只发一千五，现在已经三个月了。我在武汉，月薪原来是六千。').monthly_wage, 6000);
});

test('P30/P31 第 191 轮：签了无固定期限合同、「那你走吧」、「要么拿N走人」', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.strictEqual(k('签了无固定期限合同').signed_contract, 'yes');
  assert.strictEqual(k('上个月公司让我签一份新合同，把工资改成底薪四千加提成，我不签，他们就说那你走吧').separation, 'company_terminated');
  assert.strictEqual(k('给我两个选择：要么接受调岗降薪，要么拿N走人').company_offer_n_plus, 0);
  assert.strictEqual(k('我想拿N走人').company_offer_n_plus, undefined);
});

test('P31/P38 第 192 轮：合同到期后继续上班的到期日不当离职日；「欠了我两个月工资一万六」是欠薪总数不是月薪', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.strictEqual(k('我跟公司签了一年合同，今年8月到期了，公司没说续签也没说不续，我就继续上班，到现在也没签新的，上周突然说不用来了。在宁波，月薪六千八，2024年8月入职。').end_date, '2026-12-02');
  assert.strictEqual(k('深圳，2022年4月1日入职，签了三年合同，月薪12000。合同2025年3月31日到期，公司提前通知不续签了。').end_date, '2025-03-31');
  const f = k('机构关门了，老板说没钱，欠了我两个月工资一万六');
  assert.strictEqual(f.wages_owed_amount, 16000); assert.strictEqual(f.monthly_wage, undefined);
  assert.strictEqual(k('公司还欠我两个月工资，工资一万二').monthly_wage, 12000);
  assert.strictEqual(k('公司说我离职就不发最后一个月工资了').wages_owed, 'yes');
});

test('P50 第 193 轮：住家保姆、月嫂直接受雇于家庭的，提示可能不算劳动关系', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.deepStrictEqual(k('我是保姆，在雇主家干了三年，月薪六千，上周雇主说不用我了').other_issues, ['domestic']);
  const f = k('我在他们家当住家阿姨两年了，工钱还欠两个月');
  assert.deepStrictEqual(f.other_issues, ['domestic']); assert.strictEqual(f.wages_owed, 'yes');
  assert.strictEqual(k('我是家政公司的员工，公司派我去雇主家当保姆，公司发工资').other_issues, undefined);
  assert.strictEqual(k('我请的保姆把我家东西弄坏了').other_issues, undefined);
  assert.ok(require('../rules/rules.js').ROUTES.domestic);
});

test('P31/P38 第 193 轮：通知下月解除不倒退年份、手被机器压伤、欠工钱', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.ok(k('我在厂里干活的时候手被机器压伤了').other_issues.includes('work_injury'));
  assert.strictEqual(k('老板欠我三个月工钱').wages_owed, 'yes');
});

test('P31 第 194 轮：「老板/雇主说不用我了」按口头辞退', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.strictEqual(k('老板说不用我了').separation, 'company_terminated');
  assert.strictEqual(k('雇主说不用我了').termination_form, 'oral');
  assert.strictEqual(k('我怕老板说不用我了').separation, undefined);
});

test('P31/P38 第 195 轮：「没给签合同」「让我滚」「让我月底走人」「不发提成」', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.strictEqual(k('老板一直没给签合同').signed_contract, 'no');
  assert.strictEqual(k('昨天吵了一架老板让我滚').separation, 'company_terminated');
  assert.strictEqual(k('园长说我怀孕了不方便，让我月底走人').separation, 'company_terminated');
  assert.strictEqual(k('如果让我月底走人怎么办').separation, undefined);
  assert.strictEqual(k('公司上个月开始不发提成，我提出辞职了').wages_owed, 'yes');
});

test('P31 第 196 轮：「也没有书面通知」不算书面解除', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.strictEqual(k('第二个月主管说我不合格把我辞了，也没有书面通知').termination_form, 'oral');
  assert.strictEqual(k('没给理由，发了书面解除通知书').termination_form, 'written');
});

test('P31/P32/P38/P49 第 197 轮：日薪、时薪折月薪；计件按平均；不给结账；每天十小时的时薪工不按兼职；被辞了', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.strictEqual(k('日薪三百，一个月干二十六天左右，工地上干了一年半，老板不给结账').monthly_wage, 7800);
  assert.strictEqual(k('日薪三百，一个月干二十六天左右，工地上干了一年半，老板不给结账').wages_owed, 'yes');
  const h = k('时薪二十五，每天干十个小时，每月二十六天，在超市做理货，干了两年，被辞了');
  assert.strictEqual(h.monthly_wage, 6500); assert.strictEqual(h.other_issues, undefined); assert.strictEqual(h.separation, 'company_terminated');
  assert.strictEqual(k('工资是计件的，好的时候一个月七八千，差的时候四千多，平均六千吧').monthly_wage, 6000);
  assert.deepStrictEqual(k('我在奶茶店做小时工，时薪20，老板说不用来了').other_issues, ['part_time']);
  assert.strictEqual(k('每天200块，一个月干26天').monthly_wage, 5200);
  assert.strictEqual(k('时薪25，每天10小时，每月26天').monthly_wage, 6500);
});

test('P51 第 198 轮：押金、保证金、扣身份证提示（劳动合同法第 9、84 条）', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.deepStrictEqual(k('入职的时候公司扣了我两千押金，说干满一年退，公司不退押金').other_issues, ['deposit']);
  assert.deepStrictEqual(k('公司扣了我的身份证').other_issues, ['deposit']);
  assert.strictEqual(k('房东不退押金').other_issues, undefined);
  assert.strictEqual(k('公司没收押金').other_issues, undefined);
  assert.ok(require('../rules/rules.js').ROUTES.deposit);
});

test('P31 第 199 轮：「干了十个月辞职」「裸辞了」认自己辞职，假设语气不认', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.strictEqual(k('我干了十个月辞职，公司不退押金').separation, 'resigned');
  assert.strictEqual(k('我裸辞了').separation, 'resigned');
  assert.strictEqual(k('如果我干了一年辞职能拿什么').separation, undefined);
  assert.strictEqual(k('我干了三年，HR让我辞职').separation, undefined);
});

test('P31/P32/P37 第 201 轮：签了自愿放弃社保仍算没交社保；每月300社保补贴不是月薪', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  const f = k('入职时让我签了自愿放弃社保声明，每月给300社保补贴，月薪五千');
  assert.strictEqual(f.monthly_wage, 5000); assert.deepStrictEqual(f.other_issues, ['social_insurance']);
  assert.strictEqual(k('每月300餐补').monthly_wage, undefined);
  assert.strictEqual(k('月薪6000，每月交通补贴200').monthly_wage, 6000);
});

test('P25/P31 第 202 轮：「公司…与我解除劳动合同」、昨天/前天、偷公司东西', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  const f = k('本人2018年进入某汽车零部件厂，月工资约6800元，今年11月30日公司以严重违反规章制度为由与我解除劳动合同');
  assert.strictEqual(f.separation, 'company_terminated'); assert.strictEqual(f.end_date, '2026-11-30'); assert.strictEqual(f.termination_reason, 'misconduct');
  assert.strictEqual(k('昨天领导微信说我不用来了').end_date, '2026-12-08');
  assert.strictEqual(k('前天被开了').end_date, '2026-12-07');
  assert.strictEqual(k('老板说我偷公司东西把我开了').termination_reason, 'misconduct');
});

test('P30 第 203 轮：「补偿按N给，但只按基本工资四千算」记下公司用的基数', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  const f = k('月薪一万一，公司说补偿按N给，但只按基本工资四千算');
  assert.strictEqual(f.company_offer_n_plus, 0); assert.strictEqual(f.company_offer_base, 4000);
  assert.strictEqual(k('公司说给N+1').company_offer_base, undefined);
});

test('P31/P38 第 204 轮：「上半年提成一共拿了三万多」不是月薪也不是欠薪；「我还没被辞」是还在职', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  const f = k('我在合肥一家装修公司做设计师，2023年5月入职，底薪3000加提成，上半年提成一共拿了三万多，公司从9月开始拖着不发提成，我11月走的');
  assert.strictEqual(f.monthly_wage, undefined); assert.strictEqual(f.wages_owed_amount, undefined); assert.strictEqual(f.wages_owed, 'yes');
  assert.strictEqual(k('底薪4500，提成每月两千左右，一共六千五').monthly_wage, 6500);
  assert.strictEqual(k('PIP没过就要辞退我，我还没被辞，现在该怎么办').separation, 'still_employed');
});

test('P31/P38 第 205 轮：「让我下个月走」认辞退；「还有一个月没给」认欠薪', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.strictEqual(k('今年合同还没到期公司就说不续了让我下个月走').separation, 'company_terminated');
  assert.strictEqual(k('如果让我下个月走呢').separation, undefined);
  assert.strictEqual(k('说好每月三千，结果只给了两千，还有一个月没给').wages_owed, 'yes');
});

test('P31/P38 第 206 轮：「最后三个月的钱一直没给」认欠薪；「我提了辞职」认自己辞职', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.strictEqual(k('一天四百，一个月大概干二十五天，最后三个月的钱一直没给').wages_owed, 'yes');
  assert.strictEqual(k('一天四百，一个月大概干二十五天，最后三个月的钱一直没给').monthly_wage, 10000);
  assert.strictEqual(k('上周我提了辞职').separation, 'resigned');
});

test('P31/P38 第 207 轮：「今年8月我怀孕了」不是离职日；「新老板不要我们」；「工资还欠一个半月，大概九千」', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.strictEqual(k('贵阳，2022年6月入职，月薪5000，今年8月我怀孕了，公司把我调到仓库搬货，我说干不了，公司就说我不服从安排把我开了').end_date, undefined);
  const f = k('网点老板说网点转让了，新老板不要我们，工资还欠一个半月，大概九千');
  assert.strictEqual(f.separation, 'company_terminated'); assert.strictEqual(f.wages_owed_amount, 9000);
  assert.strictEqual(k('2022年6月入职，2025年3月被辞退').end_date, '2025-03-01');
});

test('P28/P31 第 208 轮：开头讲家人、后面用「她」的按代问；「听说自己辞职拿不到补偿」不是已辞职', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.strictEqual(k('我妈在一家工厂做清洁工，干了十年，工厂说她年纪大了不要她了，月薪两千六').separation, 'company_terminated');
  assert.strictEqual(k('我老婆在家带孩子，我被辞退了').separation, 'company_terminated');
  assert.strictEqual(k('最近三个月工资都只发了一半，我想走，但听说自己辞职拿不到补偿').separation, undefined);
  assert.strictEqual(k('我辞职了，公司不给结工资').separation, 'resigned');
});

test('P31/P32 第 209 轮：「业绩不行」认不胜任；「底薪加佣金大概五千」；「没有岗位了让我回家」认辞退', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.strictEqual(k('经理口头通知我明天不用来了，说我业绩不行').termination_reason, 'incompetence');
  assert.strictEqual(k('每个月底薪加佣金大概五千').monthly_wage, 5000);
  assert.strictEqual(k('劳务公司说没有岗位了让我回家').separation, 'company_terminated');
  assert.strictEqual(k('公司说没有岗位了让我回家等通知').separation, undefined);
});

test('P52 第 210 轮：包工头、挂靠、转包的辞退赔偿和二倍工资标有争议，欠薪不受影响', () => {
  const F = require('../engine/facts.js');
  const E = require('../engine/engine.js');
  const f = F.keywordExtract('我在大连做电工，2025年4月1日开始干，日薪四百，一个月干二十五天，最后三个月的钱一直没给，一共三万，老板是包工头，上个月20号不让我干了，没签合同', '2026-12-09');
  assert.deepStrictEqual(f.other_issues, ['subcontract']);
  const a = E.analyze({ ...f, termination_reason: 'none' }, { min_wage: 2210 }, {}, '2026-12-09');
  const tier = id => (a.claims.find(c => c.id === id) || {}).tier;
  assert.strictEqual(tier('illegal_termination'), '有争议');
  assert.strictEqual(tier('double_wage'), '有争议');
  assert.notStrictEqual(tier('unpaid_wages'), '有争议');
});

test('P29/P30 第 211 轮：「矿上/厂里/经理…给…让签字/让我走」也算公司开价', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.strictEqual(k('矿上说要关停，给我们每人五万块买断工龄，让签字').company_offer, 50000);
  assert.strictEqual(k('厂里给了我两万块让我走').company_offer, 20000);
});

test('P31 第 212 轮：「说试用期过了再签合同，结果一直拖着没签」「公司从来不跟员工签合同」认没签', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.strictEqual(k('入职的时候说试用期过了再签合同，结果一直拖着没签，干了一年三个月').signed_contract, 'no');
  assert.strictEqual(k('我们公司从来不跟员工签合同，我干了两年').signed_contract, 'no');
  assert.strictEqual(k('说好签合同，后来签了').signed_contract, undefined);
});

test('P31 第 213 轮：「下个月离职」是还在职；「让我下个月走」仍是辞退', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.strictEqual(k('年假一天都没让休，月薪九千，下个月离职').separation, 'still_employed');
  assert.strictEqual(k('公司让我下个月走').separation, 'company_terminated');
});

test('P31 第 214 轮：「说我顶撞领导」「跟客人吵架」是公司给的违纪理由', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.strictEqual(k('老板说我顶撞领导，把我开了').termination_reason, 'misconduct');
  assert.strictEqual(k('说我跟客人吵架了，把我辞退了').termination_reason, 'misconduct');
});

test('P31/P38 第 215 轮：「老板经常无故扣钱」认少发工资；「按规定自动离职」认公司解除', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.strictEqual(k('老板经常无故扣钱，迟到一分钟扣50，上个月扣了800').wages_owed, 'yes');
  assert.strictEqual(k('公司说我三个月没开单，按规定自动离职，我不服').separation, 'company_terminated');
  assert.strictEqual(k('迟到扣钱合法吗').wages_owed, undefined);
});

test('P28/P31/P32/P38 第 216 轮：语音风格长句——让我们都回家、就是我老公他…、押金一千不是工资、扣了我半个月工资', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.strictEqual(k('我在佛山一家家具厂干了四年多每个月五千多老板上个礼拜说厂子不行了让我们都回家没给补偿合同也没签过社保也没交').separation, 'company_terminated');
  const f = k('就是我老公他在工地上干活包工头欠了他差不多两万块钱快一年了一直不给');
  assert.strictEqual(f.wages_owed, 'yes'); assert.strictEqual(f.wages_owed_amount, 20000);
  const g = k('那个我是做美甲的在店里干了一年多老板说我手艺不行不要我了还扣了我半个月工资押金一千也不退');
  assert.strictEqual(g.monthly_wage, undefined); assert.strictEqual(g.wages_owed, 'yes');
  assert.strictEqual(k('公司让我回家休息几天').separation, undefined);
});

test('P28/P30/P31/P38 第 217 轮：语音风格——「我想问一下…说给我N加一」、没让她签合同、工资也没结、还没正式开', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.strictEqual(k('你好我想问一下我在公司上了三年班然后公司突然说要裁员我被裁了说给我N加一但是我觉得少了我月薪一万二在杭州').company_offer_n_plus, 1);
  assert.strictEqual(k('我想要公司给N+1').company_offer_n_plus, undefined);
  const f = k('我女儿在奶茶店打工她才十七岁老板没让她签合同现在不让她干了工资也没结');
  assert.strictEqual(f.signed_contract, 'no'); assert.strictEqual(f.wages_owed, 'yes'); assert.strictEqual(f.separation, 'company_terminated');
  assert.strictEqual(k('我不干他们就说我不服从管理要开除我还没正式开').separation, 'still_employed');
});

test('P31/P38 第 218 轮：被平台封号认辞退；扣底薪认少发；「公司说试用期考核没过要辞退我」是还没辞', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.strictEqual(k('在美团众包上跑了两年，前几天被平台封号了说我超时太多').separation, 'company_terminated');
  assert.strictEqual(k('没完成就扣底薪，上个月底薪3000被扣到只剩800').wages_owed, 'yes');
  assert.strictEqual(k('公司说试用期考核没过要辞退我，现在已经是第八个月了').separation, 'still_employed');
  assert.strictEqual(k('公司说我旷工要开除我，昨天就把我开了').separation, 'company_terminated');
});

test('P32 第 219 轮：「旺季一万多淡季三四千」没说平均，不记月薪', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.strictEqual(k('计件工资，旺季一万多淡季三四千，干了六年').monthly_wage, undefined);
  assert.strictEqual(k('工资是计件的，好的时候一个月七八千，差的时候四千多，平均六千吧').monthly_wage, 6000);
});

test('P29/P38 第 220 轮：「欠了我们二十几个人三个月工资，我一个人是一万八」；「签协商解除协议，说给我两个月工资」', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  const f = k('老板跑路了，公司账上没钱，欠了我们二十几个人三个月工资，我一个人是一万八，在温州');
  assert.strictEqual(f.wages_owed, 'yes'); assert.strictEqual(f.wages_owed_amount, 18000);
  assert.strictEqual(k('公司让我签一份协商解除协议，说给我两个月工资，我还没签').company_offer_months, 2);
  assert.strictEqual(k('公司说给我两个月工资的奖金').company_offer_months, undefined);
});

test('P38 第 221 轮：「让我们轮流放假，放假期间一分钱不给」认欠薪；「一分钱补偿都不给」不算', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.strictEqual(k('厂里效益不好，让我们轮流放假，放假期间一分钱不给，已经放了两个月').wages_owed, 'yes');
  assert.strictEqual(k('公司一分钱补偿都不给').wages_owed, undefined);
});

test('P31/P33 第 222 轮：欠薪总数不当底薪加提成的合计；「从来不给开工资条」不算有工资条', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  const f = k('2023年9月入职，底薪四千加提成，机构今年7月突然关门了，老板失联，还欠我7月和8月工资，一共一万五左右');
  assert.strictEqual(f.monthly_wage, undefined); assert.strictEqual(f.wages_owed_amount, 15000);
  assert.strictEqual(k('公司从来不给开工资条，都是老板微信转账，现在把我辞退了').labor_proof, undefined);
  assert.strictEqual(k('底薪4500，提成每月两千左右，一共六千五').monthly_wage, 6500);
});

test('P31 第 223 轮：「合同到现在也没签」认没签', () => {
  const F = require('../engine/facts.js');
  assert.strictEqual(F.keywordExtract('补偿一分没有，合同到现在也没签', '2026-12-09').signed_contract, 'no');
});

test('P31/P32/P30 第 224 轮：这个月底走、提成区间、只说入职年份、不给结钱', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  const a = k('2021年3月入职，月薪七千，经理说公司订单少了让我这个月底走，说给一个月工资，我没签字');
  assert.strictEqual(a.separation, 'company_terminated'); assert.strictEqual(a.company_offer_months, 1);
  assert.strictEqual(k('公司说我经常请假，要跟我协商解除，给我两个月工资，我不想走').company_offer_months, 2);
  assert.strictEqual(k('底薪三千 提成大概每个月四五千').monthly_wage, 7000);
  assert.strictEqual(k('底薪三千，加上提成大概七千').monthly_wage, 7000);
  assert.strictEqual(k('基本工资2200，加上绩效和补贴一共五千三').monthly_wage, 5300);
  assert.strictEqual(k('2017年进厂，月薪六千五，干了八年').start_date, undefined);
  assert.strictEqual(k('站长不给我结最后一个月的钱').wages_owed, 'yes');
  assert.strictEqual(k('厂里突然说搬去越南，让我们自己找出路').separation, 'company_terminated');
});

test('P31/P32 第 225 轮：说我试用期不合格、就叫我走了、降工资不是月薪、重签合同不是没签、不签就辞退是威胁', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.strictEqual(k('上周HR发邮件说我试用期不合格，可是我早就转正了').separation, 'company_terminated');
  const b = k('一个月七千 干了快两年 老板说生意不好 降工资到五千 我不同意 他就叫我走了');
  assert.strictEqual(b.monthly_wage, 7000); assert.strictEqual(b.separation, 'company_terminated');
  const c = k('2020年6月入职，月薪六千五，新公司让我重新签合同，工龄从头算，我不签就辞退我');
  assert.strictEqual(c.separation, 'still_employed'); assert.strictEqual(c.signed_contract, undefined);
  assert.strictEqual(k('公司让我调岗，我不同意就把我开了').separation, 'company_terminated');
});

test('P25/P31/P30 第 226 轮：公司以我…为由解除不是辞职、被公司裁员、遣散每人给、按1万算、说好只给', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.strictEqual(k('公司以我泄露商业秘密为由解除合同，我根本没有').separation, 'company_terminated');
  assert.strictEqual(k('我以公司未缴社保为由解除劳动合同').separation, 'resigned');
  assert.strictEqual(k('我被公司裁员了').separation, 'company_terminated');
  assert.strictEqual(k('十月份开始就没发过工资了').wages_owed, 'yes');
  assert.strictEqual(k('厂里说要倒闭了遣散我们，一人给五千').company_offer, 5000);
  assert.strictEqual(k('我被公司裁员了，公司给了N，月薪1.5万，公司按1万算的').company_offer_base, 10000);
  const e = k('说好一个月三千，结果老板只给了两千，说我经常迟到');
  assert.strictEqual(e.company_offer, undefined); assert.strictEqual(e.wages_owed, 'yes');
});

test('P31 第 227 轮：追问时答「工厂倒闭遣散了」「说我试用期不合格」', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.strictEqual(k('工厂倒闭遣散了').separation, 'company_terminated');
  assert.strictEqual(k('说我试用期不合格').separation, 'company_terminated');
  assert.strictEqual(k('听说要遣散了').separation, undefined);
});

test('P31/P29/P45/P28 第 228 轮：整段没标点的口述', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  const a = k('我在惠州一家电子厂上班两年了每个月五千多前天组长说我不服从安排让我去财务结账走人合同签了社保也交了');
  assert.strictEqual(a.separation, 'company_terminated'); assert.strictEqual(a.end_date, '2026-12-07'); assert.strictEqual(a.start_date, '2024-12-07');
  assert.strictEqual(k('如果不服从安排就让我去财务结账走人').separation, undefined);
  const b = k('酒店转让了，新老板不要老员工，给了一个月工资');
  assert.strictEqual(b.separation, 'company_terminated'); assert.strictEqual(b.company_offer_months, 1);
  assert.ok(k('我老爸在建筑工地干活六十二岁了包工头欠他两个月工资一万多').other_issues.includes('over_age'));
  assert.ok(!(k('我爸六十五岁了，我在公司被辞退了').other_issues || []).includes('over_age'));
});

test('P31/P32 第 229 轮：万把块、开始停产的日子不是入职、合同结果到现在也没签、那就算你自己离职', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.strictEqual(k('工资万把块，干了三年').monthly_wage, 10000);
  const b = k('一个月四千来块，干了快六年了，去年十一月份开始厂里就半停产，每个月只发一千八的生活费，今年九月份干脆让我们都别来了');
  assert.strictEqual(b.end_date, '2026-09-01'); assert.strictEqual(b.start_date, '2020-09-01'); assert.strictEqual(b.monthly_wage, 4000);
  assert.strictEqual(k('合同一直说要签结果到现在也没签，前两天公司把我辞了').signed_contract, 'no');
  assert.strictEqual(k('公司搬到南京了，我去不了，公司说那就算你自己离职').separation, 'company_terminated');
});

test('P31/P30/P38/P40 第 231 轮：一家叫…有限公司、每月九千上个月20号、没写主语的补偿、签了离职协议、想以欠薪为由辞职', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.strictEqual(k('我在上海浦东一家叫上海明远信息技术有限公司的公司上班').company_name, '上海明远信息技术有限公司');
  assert.strictEqual(k('干了三年两个月，每月九千，上个月20号老板说店要关了，让我们都回家，欠了两个月工资一万八').wages_owed_per_month, undefined);
  const c = k('月薪一万一，公司让我签了一份离职协议，说给我三万块补偿，签完了钱一直没给');
  assert.strictEqual(c.company_offer, 30000); assert.strictEqual(c.separation, 'mutual');
  assert.strictEqual(k('月薪一万五，上周辞退我，给了一万五补偿让我签字，我没签').company_offer, 15000);
  assert.strictEqual(k('我想要给我五万补偿').company_offer, undefined);
  assert.strictEqual(k('我想以拖欠工资为由辞职，能拿到补偿吗').separation, undefined);
  assert.strictEqual(k('我以拖欠工资为由辞职了').separation, 'resigned');
});

test('P37 第 232 轮：N 怎么算、调岗降薪、工伤生病期间、辞职信四条现成回答', () => {
  const A = require('../engine/assist.js');
  const src = require('fs').readFileSync(require('path').join(__dirname, '../engine/assist.js'), 'utf8');
  for (const id of ['FAQ-ncalc', 'FAQ-change', 'FAQ-injury', 'FAQ-resignletter']) assert.ok(src.includes(`id: '${id}'`), id);
  assert.ok(/第 47 条/.test(src.slice(src.indexOf("id: 'FAQ-ncalc'"), src.indexOf("id: 'FAQ-change'"))));
  assert.ok(A);
});

test('P31/P32/P38 第 233 轮：不要来了、上个礼拜三、工资加加班合计、每年十二万、不给我发工资、辞职是提前写了申请、拖着没结', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  const a = k('上个礼拜三拉长说我顶撞他 让我第二天不要来了 我在厂里做了三年零两个月 每个月工资加加班差不多六千');
  assert.strictEqual(a.separation, 'company_terminated'); assert.strictEqual(a.end_date, '2026-12-02'); assert.strictEqual(a.monthly_wage, 6000);
  assert.strictEqual(k('底薪3500加提成，每年大概能拿十二万').monthly_wage, 10000);
  const b = k('公司不给我发最后一个月工资，月薪四千二，辞职是提前一个月写了申请的');
  assert.strictEqual(b.wages_owed, 'yes'); assert.strictEqual(b.separation, 'resigned');
  assert.strictEqual(k('一天五百，老板一直拖着没结，一共欠了四万多').wages_owed, 'yes');
});

test('P31/P30 第 234 轮：给我们发了解除通知、否则解除合同是威胁、不能用了、厂里说不要了、关厂给了每人一万', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.strictEqual(k('厂里说订单转去越南了，给我们发了解除通知，按N给').separation, 'company_terminated');
  const b = k('2024年1月入职，月薪3万，今年11月公司通知我绩效不达标，要求我进入绩效改进计划，否则解除合同');
  assert.strictEqual(b.separation, 'still_employed'); assert.strictEqual(b.end_date, undefined);
  assert.strictEqual(k('我妈在小区当保洁，干了六年，物业说她超过五十五岁了不能用了').separation, 'company_terminated');
  assert.strictEqual(k('一个小时20块，干了半年，厂里说不要了，中介也不管').separation, 'company_terminated');
  assert.strictEqual(k('老板年纪大了说不做了把厂关了，就给了每人一万块').company_offer, 10000);
});

test('P31/P32 第 235 轮：欠薪月份列表不当入职日、书面提出解除算辞职和离职日、把我们都辞了、降到的底薪不加进工资', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  const a = k('公司拖欠我2026年8月、9月、10月三个月的工资，每月7500元，合计22500元，我于11月5日以书面形式提出解除劳动合同');
  assert.strictEqual(a.start_date, undefined); assert.strictEqual(a.end_date, '2026-11-05'); assert.strictEqual(a.separation, 'resigned');
  assert.strictEqual(k('2023年5月入职，9月工资没发').start_date, '2023-05-01');
  assert.strictEqual(k('老板说用不了这么多人，把我们十几个人都辞了').separation, 'company_terminated');
  assert.strictEqual(k('月薪是底薪两千五加提成，提成大概每月三千到五千，公司要求我签降薪协议，底薪降到一千八，我拒绝了').monthly_wage, 5500);
});

test('P31/P49/P30 第 236 轮：一天八个小时的兼职按全日制、不需要兼职了、要我赔不是开价、扣着工资、提前回家、岗位取消给N+1今天就走', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  const a = k('我在咖啡店做店员，兼职的，一周上五天，一天八个小时，时薪二十五，干了一年，店长说不需要兼职了');
  assert.strictEqual(a.separation, 'company_terminated'); assert.ok(!(a.other_issues || []).includes('part_time'));
  const b = k('月薪七千五，公司说我开车撞了货要我赔一万，我没同意就把我开了，还扣着两个月工资');
  assert.strictEqual(b.company_offer, undefined); assert.strictEqual(b.wages_owed, 'yes');
  assert.strictEqual(k('厂里说我快到退休年龄了让我提前回家').separation, 'company_terminated');
  assert.strictEqual(k('月薪八千，人事说公司架构调整我的岗位取消了，给我N+1，今天就走').separation, 'company_terminated');
  assert.strictEqual(k('现在公司说要裁员给N').separation, undefined);
});

test('P31/P32/P30/P38 第 237 轮：月薪加提成平均相加、一年大概五万、签协议走人给九个月、三个月工资两万七没发', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.strictEqual(k('干了两年，月薪三千五加提成平均一千，品牌公司说没地方安排让我走').monthly_wage, 4500);
  assert.strictEqual(k('旺季拿带团费，淡季没工资，一年大概五万，干了三年').monthly_wage, 4167);
  assert.strictEqual(k('计件，平均每月六千').monthly_wage, 6000);
  assert.strictEqual(k('月薪七千，新领导说不需要会计了，让我签协议走人，给了九个月工资').company_offer_months, 9);
  assert.strictEqual(k('月薪九千，老板跑路了，三个月工资两万七没发').wages_owed_amount, 27000);
});

test('P31/P38 第 238 轮：钉钉账号停了、工资也不发了、入职3个月、转岗到外包不算外包用工', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.strictEqual(k('上个月公司口头说要裁我，这个月公司直接把我的钉钉账号停了，工资也没发').separation, 'company_terminated');
  const b = k('入职3个月，月薪4500，组长叫我明天不用来了，这个月工资也不发了');
  assert.strictEqual(b.wages_owed, 'yes'); assert.strictEqual(b.start_date, '2026-09-09');
  assert.ok(!(k('公司给我两个选择，要么转岗到外包，要么拿N+1走人').other_issues || []).includes('platform_work'));
  assert.ok(k('我是银行外包的客服').other_issues.includes('platform_work'));
});

test('P38 第 239 轮：「老板把我开了，还欠我钱」认欠薪', () => {
  const F = require('../engine/facts.js');
  assert.strictEqual(F.keywordExtract('老板把我开了，还欠我钱', '2026-12-09').wages_owed, 'yes');
});

test('P31/P38 第 240 轮：以我酒驾为由开除算违纪理由、欠了我们三个月工资我的是一万五', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.strictEqual(k('公司以我酒驾为由开除了我，可那天我根本没开车').termination_reason, 'misconduct');
  assert.strictEqual(k('老板突然失联了，欠了我们老师三个月工资，我的是一万五').wages_owed_amount, 15000);
});

test('P38 第 241 轮：按月说欠薪——汉字月份和金额、「7月欠8000，8月欠6000」', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.strictEqual(k('公司欠我工资，十月份八千十一月份四千').wages_owed_amount, 12000);
  assert.strictEqual(k('7月欠8000，8月欠6000').wages_owed_amount, 14000);
  assert.strictEqual(k('欠我7月8000，8月6000').wages_owed_amount, 14000);
  assert.strictEqual(k('7月工资欠了8000，8月欠了6000').wages_owed_amount, 14000);
});

test('P31/P38 第 242 轮：让我月底前离开、不去就当我主动辞职、包工头欠我两万八', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  const a = k('经理找我谈话说公司要缩减开支，让我月底前离开，给了一个月工资的补偿');
  assert.strictEqual(a.separation, 'company_terminated'); assert.strictEqual(a.company_offer_months, 1);
  assert.strictEqual(k('公司说要搬到萧山，公司说不去就当我主动辞职').separation, 'company_terminated');
  assert.strictEqual(k('包工头欠我两万八跑了').wages_owed_amount, 28000);
  assert.strictEqual(k('朋友欠我两万块借款').wages_owed, undefined);
});

test('P25/P31/P38/P30 第 243 轮：人事发邮件说因为我旷工解除合同、补签了算补签、已经欠了五万多、一人给一个月工资签了字才给', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  const a = k('月薪六千五，上周五人事发了一封邮件说因为我连续旷工三天解除合同，其实那三天我有病假条');
  assert.strictEqual(a.separation, 'company_terminated'); assert.strictEqual(a.end_date, '2026-12-04');
  assert.strictEqual(k('没签合同，2025年9月入职，公司11月让我补签合同，我签了').signed_contract, 'later');
  const c = k('每月只发八千，说剩下的年底补，到现在也没补，已经欠了五万多');
  assert.strictEqual(c.wages_owed, 'yes'); assert.strictEqual(c.wages_owed_amount, 50000);
  assert.strictEqual(k('每月六千左右，厂里说要关了，一人给一个月工资，签了字才给').company_offer_months, 1);
});

test('P31/P38 第 244 轮：底薪加课时费逗号后平均七千、提成两万多没给、欠了两个月的钱', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  const a = k('我在厦门做健身教练，每个月底薪两千加课时费，平均七千，健身房倒闭了老板跑了，欠了两个月的钱');
  assert.strictEqual(a.monthly_wage, 7000); assert.strictEqual(a.wages_owed, 'yes');
  assert.strictEqual(k('提成为主，底薪三千，平均每个月能拿九千左右，老板说公司不做了，提成两万多没给').wages_owed_amount, 20000);
  assert.strictEqual(k('月薪底薪2500加提成，平均五六千').monthly_wage, 5000);
});

test('P31 第 245 轮：拖欠半年受不了自己走了认辞职、一个月后说不用回来了认辞退、没底薪旺季淡季按一年算', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.strictEqual(k('月薪四千五，公司拖欠了半年工资，我实在受不了自己走了，想要回工资').separation, 'resigned');
  assert.strictEqual(k('老板说店里生意不好，让我放假一个月，结果一个月后说不用回来了').separation, 'company_terminated');
  assert.strictEqual(k('没底薪，靠带团提成，旺季一个月一万多，淡季没收入，一年下来大概八万').monthly_wage, 6667);
});

test('P30/P31 第 246 轮：HR 约谈让我签 N+1 走、公司裁员给了 N、开头写在职、权限被关、新老板不要我', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  const a = k('被hr约谈了 让我签n+1走 我月薪1w2 干了3年半 还没签');
  assert.strictEqual(a.company_offer_n_plus, 1); assert.strictEqual(a.separation, undefined);
  const b = k('公司裁员 给了n 但是没算年终奖');
  assert.strictEqual(b.separation, 'company_terminated'); assert.strictEqual(b.termination_reason, 'layoff');
  assert.strictEqual(k('在职 公司三个月没发工资了 每月八千').separation, 'still_employed');
  assert.strictEqual(k('我在职期间公司没交社保').separation, undefined);
  assert.strictEqual(k('公司说我绩效C要PIP 我拒绝签 第二天就把我系统权限关了').separation, 'company_terminated');
  assert.strictEqual(k('加盟商把站点转让了 新老板不要我').separation, 'company_terminated');
});

test('P30/P38 第 247 轮：按工龄一年补一个月记 N、不去的给 N+3、工资也说不发了、提成十二万一直没结', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.strictEqual(k('每个月工资六千左右，厂里说要转型，叫我们签协议，每人按工龄一年补一个月，我们觉得太少').company_offer_n_plus, 0);
  assert.strictEqual(k('月薪一万八，公司说我们部门整体迁到大连，不去的给N+3').company_offer_n_plus, 3);
  assert.strictEqual(k('每个月三千二，店长嫌我手脚慢叫我明天不用来了，这个月工资也说不发了').wages_owed, 'yes');
  const d = k('底薪四千，提成按套算，去年卖了二十套提成十二万一直没结，我今年8月离职了');
  assert.strictEqual(d.wages_owed, 'yes'); assert.strictEqual(d.wages_owed_amount, 120000);
});

test('P25/P30/P31 第 248 轮：28号发邮件通知解除算离职日、说按N+1赔、公司说我自动离职算公司解除', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  const a = k('月薪三万，2022年3月入职，公司11月28号发邮件通知我因组织架构调整解除劳动合同，说按N+1赔');
  assert.strictEqual(a.end_date, '2026-11-28'); assert.strictEqual(a.company_offer_n_plus, 1);
  assert.strictEqual(k('每月15号发工资，公司把我开了').end_date, undefined);
  assert.strictEqual(k('公司让我从司机调去做保洁，工资降到三千，我不干，公司说我自动离职').separation, 'company_terminated');
});

test('P31/P45 第 249 轮：替家人问时单独一句「六十三岁」算超龄、年纪大了不用了认辞退', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  const a = k('我爸在工地看大门，六十三岁，干了两年，一个月三千，老板说年纪大了不用了');
  assert.deepStrictEqual(a.other_issues, ['over_age']); assert.strictEqual(a.separation, 'company_terminated');
  assert.strictEqual(k('我在工地看大门，五十岁，干了两年').other_issues, undefined);
  assert.strictEqual(k('我爸六十五岁了，我被辞退').other_issues, undefined);
});

test('P31 第 250 轮：书面体「未与本人签订书面劳动合同」认没签、撤销了整个部门给了N认辞退、新老板不用我们', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.strictEqual(k('本人于2024年4月10日入职某科技公司，月工资9500元，公司未与本人签订书面劳动合同').signed_contract, 'no');
  assert.strictEqual(k('月薪八千，2021年1月入职，公司业务调整撤销了我们整个部门，给了N').separation, 'company_terminated');
  assert.strictEqual(k('老板把网吧转让了，新老板不用我们').separation, 'company_terminated');
  assert.strictEqual(k('新老板不用我们交社保了').separation, undefined);
});

test('P25/P31 第 251 轮：拖了两个月工资后发通知解除认公司解除、列进裁员名单给了N+3、让我两周内交接完离开', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  const a = k('月薪一万四，2024年1月入职，公司拖了我两个月工资后发通知说因经营困难解除合同');
  assert.strictEqual(a.separation, 'company_terminated'); assert.strictEqual(a.wages_owed, 'yes');
  const b = k('年薪四十万，公司全球裁员把我列进名单，给了N+3');
  assert.strictEqual(b.separation, 'company_terminated'); assert.strictEqual(b.company_offer_n_plus, 3);
  assert.strictEqual(k('律所说我不适合这个岗位，让我两周内交接完离开').separation, 'company_terminated');
});

test('P31 第 252 轮：新老板说原来的员工一律不要、让我回家休息不再排班认辞退', () => {
  const F = require('../engine/facts.js');
  const k = t => F.keywordExtract(t, '2026-12-09');
  assert.strictEqual(k('酒店被卖了，新老板说原来的员工一律不要').separation, 'company_terminated');
  assert.strictEqual(k('老板说我年纪大了手脚慢，让我回家休息，不再排班').separation, 'company_terminated');
  assert.strictEqual(k('下个月不再排班吗').separation, undefined);
});
