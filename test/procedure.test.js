// 行动链：能不能申请、份数、提交后时间线
const test = require('node:test');
const assert = require('node:assert');
const P = require('../engine/procedure.js');

test('工作日：跳过周末', () => {
  assert.strictEqual(P.addWorkdays('2026-11-20', 5), '2026-11-27');   // 周五 + 5 个工作日
  assert.strictEqual(P.shiftWorkdays('2026-11-30', -3), '2026-11-25'); // 周一往前 3 个工作日
});

test('能不能申请：时效临近列为风险，提示先提交', () => {
  const r = P.eligibility({ facts: { signed_contract: 'yes', separation: 'company_terminated' }, routes: [], limitation: { deadline: '2026-12-20', expired: false }, today: '2026-11-22', arbitration: '苏州市劳动人事争议仲裁委员会' });
  assert.strictEqual(r.level, 'risk');
  assert.match(r.items.find(i => i.label === '时效').note, /先提交保住时效/);
});

test('能不能申请：工伤分流，没有劳动关系材料列为风险', () => {
  assert.strictEqual(P.eligibility({ facts: {}, routes: [{ id: 'work_injury' }] }).level, 'route');
  const r = P.eligibility({ facts: { signed_contract: 'no', labor_proof: 'none' }, routes: [], limitation: { deadline: '2027-10-01', expired: false }, today: '2026-11-22' });
  assert.strictEqual(r.items.find(i => i.label === '劳动关系').status, 'risk');
});

test('份数：默认被申请人数 + 2，自留 1', () => {
  assert.deepStrictEqual(P.copies(null, 1), { submit: 3, keep: 1, note: '依据呼伦贝尔样本，待核' });
  assert.strictEqual(P.copies(null, 2).submit, 4);
  assert.strictEqual(P.materials({ copies: P.copies(null, 1), hasAgent: true }).find(m => m.id === 'power_of_attorney').count, 2);
});

test('时间线：受理 5 个工作日、裁决 45 日、终局与非终局的起诉期限', () => {
  const t = P.timeline({ submitted: '2026-11-23', accepted: '2026-11-27', hearing: '2026-12-21', awardReceived: '2027-01-15', finalAward: true });
  const by = k => t.find(e => e.key === k);
  assert.strictEqual(by('award').date, '2027-01-11');
  assert.strictEqual(by('postpone').date, '2026-12-16');
  assert.strictEqual(by('sue').date, '2027-01-30');
  assert.strictEqual(by('revoke').date, '2027-02-14');
  const t2 = P.timeline({ submitted: '2026-11-23' });
  assert.strictEqual(t2.find(e => e.key === 'accept').date, '2026-11-30');
  assert.match(P.ics(t, '案件'), /DTSTART;VALUE=DATE:20270111/);
});

test('北京区级仲裁窗口：已核 11 区有地址电话，未核的为空', () => {
  const G = require('../rules/regions.js');
  const f = G.standardsFor('北京', '2026-10-01').application_format;
  assert.strictEqual(f.districts['朝阳'].phone, '010-87983310');
  assert.strictEqual(f.districts['大兴'], null);
  assert.strictEqual(Object.values(f.districts).filter(Boolean).length, 11);
  assert.strictEqual(f.online.name, '北京市劳动人事争议调解仲裁网上服务平台');
});

test('上海：市仲裁院分流题，16 区通讯录待核，交 2 份留 1 份；北京同', () => {
  const G = require('../rules/regions.js');
  const sh = G.standardsFor('上海', '2026-10-01').application_format;
  assert.strictEqual(sh.triage.yes.name, '上海市劳动人事争议仲裁院');
  assert.strictEqual(Object.keys(sh.districts).length, 16);
  assert.match(sh.online_note, /不接受网上仲裁申请/);
  assert.strictEqual(sh.triage.yes.phone, '021-31012746');
  assert.ok(Object.values(sh.districts).every(d => d && d.pending && d.phone));
  assert.strictEqual(P.copies(sh.copy_rule, 1).submit, 2);
  const bj = G.standardsFor('北京', '2026-10-01').application_format;
  assert.strictEqual(P.copies(bj.copy_rule, 1).submit, 2);
});

test('广东：全省先行调解；广州分流只对 7 个区、邮寄是正式路线；深圳 4 区问注册资本、各区待核', () => {
  const G = require('../rules/regions.js');
  assert.match(G.standardsFor('佛山', '2026-10-01').application_format.pre_mediation, /可以拒绝/);
  const gz = G.standardsFor('广州', '2026-10-01').application_format;
  assert.ok(!gz.triage.districts.includes('黄埔'));
  assert.strictEqual(gz.districts['天河'].phone, '020-87580766');
  assert.strictEqual(Object.keys(gz.districts).length, 11);
  assert.ok(gz.mail_formal);
  const sz = G.standardsFor('深圳', '2026-10-01');
  assert.deepStrictEqual(sz.application_format.triage.districts, ['福田', '罗湖', '南山', '盐田']);
  assert.strictEqual(sz.application_format.hotline, '0755-12333');
  assert.ok(Object.values(sz.application_format.districts).every(d => d === null));
  assert.match(sz.local_notes.double_wage, /第66条/);
  assert.strictEqual(P.copies(gz.copy_rule, 1).submit, 2);
});

// ---------- 结果与执行 ----------
const items = [
  { id: 'illegal_termination', title: '违法解除劳动合同赔偿金', claimed: 63000, awarded: 31500 },
  { id: 'double_wage', title: '未签劳动合同二倍工资差额', claimed: 99000, awarded: 99000 },
  { id: 'unpaid_wages', title: '拖欠工资', claimed: 9000, awarded: 0 },
];
test('每项结果由金额比对得出：全额 / 部分 / 驳回 / 未填', () => {
  assert.strictEqual(P.itemResult(63000, 63000), 'full');
  assert.strictEqual(P.itemResult(63000, 31500), 'partial');
  assert.strictEqual(P.itemResult(9000, 0), 'rejected');
  assert.strictEqual(P.itemResult(9000, ''), null);
  assert.strictEqual(P.itemResult(null, 500), 'full');
});
test('非终局裁决：收到后 15 日内可起诉，第 16 日生效；之前是等待生效', () => {
  const r = P.outcome({ kind: 'award', received: '2027-03-01', finalAward: false, items }, '2027-03-05');
  assert.strictEqual(r.awarded, 130500);
  assert.strictEqual(r.claimed, 171000);
  assert.strictEqual(r.sueBy, '2027-03-16');
  assert.strictEqual(r.effective, '2027-03-17');
  assert.strictEqual(r.stage, 'wait_effective');
  assert.ok(r.steps.some(s => /驳回|少判/.test(s)));
});
test('生效后：付款期限内等待，过期未付转强制执行，执行期限两年', () => {
  const o = { kind: 'award', received: '2027-03-01', finalAward: false, payDays: 10, items, paid: 30500 };
  assert.strictEqual(P.outcome(o, '2027-03-20').stage, 'wait_pay');
  const r = P.outcome(o, '2027-04-01');
  assert.strictEqual(r.payBy, '2027-03-27');
  assert.strictEqual(r.stage, 'enforce');
  assert.strictEqual(r.unpaid, 100000);
  assert.strictEqual(r.enforceBy, '2029-03-27');
});
test('调解书签收即生效；全部付清即结案；已起诉转法院', () => {
  const m = { kind: 'mediation', received: '2027-02-10', items: [{ title: '经济补偿', claimed: 40000, awarded: 30000 }] };
  assert.strictEqual(P.outcome(m, '2027-02-10').effective, '2027-02-10');
  assert.strictEqual(P.outcome({ ...m, paid: 30000 }, '2027-02-20').stage, 'done');
  assert.strictEqual(P.outcome({ ...m, sued: true }, '2027-02-20').stage, 'sued');
  assert.strictEqual(P.outcome({ kind: 'award', received: '', items }, '2027-02-20').stage, 'none');
});
test('终局裁决：收到即按生效算；强制执行材料不要求生效证明', () => {
  const r = P.outcome({ kind: 'award', received: '2027-03-01', finalAward: true, items }, '2027-03-02');
  assert.strictEqual(r.effective, '2027-03-01');
  assert.strictEqual(r.stage, 'enforce');
  assert.ok(!P.enforceMaterials({ kind: 'award', finalAward: true }).some(m => /生效证明/.test(m)));
  assert.ok(P.enforceMaterials({ kind: 'award', finalAward: false }).some(m => /生效证明/.test(m)));
});
test('庭审顺序：有证据时按清单列出要带的原件', () => {
  const s = P.hearingSteps({ evidence: ['劳动合同', '工资银行流水'] });
  assert.strictEqual(s[0].title, '核对身份、宣布纪律');
  assert.match(s.find(x => x.title === '举证、质证').tip, /劳动合同、工资银行流水/);
});
test('裁决书照片：模型抄的项目按名称对到请求上，对不上的单列，不合法的丢掉', () => {
  const r = P.readAward({ kind: 'award', date: '2027-03-01', final: false, case_no: '苏劳人仲案字〔2027〕第 123 号', pay_days: '10',
    items: [{ title: '违法解除劳动合同赔偿金', amount: '31,500' }, { title: '二倍工资差额', amount: 0 }, { title: '加班费', amount: 2000 }, { title: '', amount: 5 }, { title: '工资', amount: 'abc' }] },
    [{ id: 'illegal_termination' }, { id: 'double_wage' }]);
  assert.deepStrictEqual(r.awarded, { illegal_termination: 31500, double_wage: 0 });
  assert.deepStrictEqual(r.extra, [{ title: '加班费', awarded: 2000 }]);
  assert.strictEqual(r.payDays, 10);
  assert.strictEqual(r.final, false);
  assert.strictEqual(P.readAward({ foo: 1 }, []), null);
});
test('裁决书照片：没请求过的「二倍工资」不会误对到「拖欠工资」', () => {
  const r = P.readAward({ items: [{ title: '二倍工资差额', amount: 1000 }] }, [{ id: 'unpaid_wages' }]);
  assert.deepStrictEqual(r.awarded, {});
  assert.deepStrictEqual(r.extra, [{ title: '二倍工资差额', awarded: 1000 }]);
});

test('断点续办：没提交时按离职日算离时效截止的天数；已提交时取最近的期限', () => {
  const c = { page: 'P3', chat: [{ role: 'user', text: '被辞退了' }], facts: { separation: 'company_terminated' } };
  const r = P.resume(c, { today: '2026-12-04', limitation: { deadline: '2027-03-01', expired: false } });
  assert.strictEqual(r.page, 'P3');
  assert.match(r.next, /算出金额/);
  assert.strictEqual(r.daysLeft, 87);
  assert.strictEqual(P.resume({ chat: [{ role: 'ai', text: '你好' }] }, {}), null);
  const s = P.resume({ page: 'P9', chat: [{ role: 'user', text: 'x' }], submission: { submitted: '2026-12-01', accepted: '2026-12-03', hearing: '2026-12-20' } }, { today: '2026-12-04' });
  assert.strictEqual(s.kind, 'timeline');
  assert.strictEqual(s.deadline, '2026-12-16');   // 申请延期开庭的最后一天（12-20 是周日，往前数 3 个工作日）
});

test('求助摘要：金额只用传进来的代码结果；参数没确认时不出金额；不含身份信息', () => {
  const x = { today: '2026-12-04', city: '北京', company: '某某科技有限公司', facts: [['入职日期', '2023-01-01'], ['身份证', '未填']],
    claims: [{ title: '违法解除赔偿金', tier: '需补证', amount: '40,000.00', formula: '2 × 2 × 10000', toSolid: ['解除通知'], disputes: [] }], total: '40,000.00', evidence: ['劳动合同'], eligibility: [] };
  const text = JSON.stringify(P.helpSummary(x));
  assert.match(text, /40,000\.00 元/);
  assert.match(text, /12348/);
  assert.doesNotMatch(text, /身份证/);
  const pending = JSON.stringify(P.helpSummary({ ...x, pending: true }));
  assert.doesNotMatch(pending, /40,000/);
});

test('网上预受理、预申请路线：正式提交前多出审核和寄出、到窗口节点', () => {
  const m = P.timeline({ preApplied: '2026-12-01' }, 'online_then_mail');
  assert.deepStrictEqual(m.map(e => e.key), ['pre', 'review']);
  assert.strictEqual(m[1].date, '2026-12-08');
  assert.ok(m[1].due);
  const m2 = P.timeline({ preApplied: '2026-12-01', reviewPassed: '2026-12-03' }, 'online_then_mail');
  assert.deepStrictEqual(m2.map(e => e.key), ['pre', 'review', 'mail']);
  assert.strictEqual(m2[2].date, '2026-12-10');
  const w = P.timeline({ preApplied: '2026-12-01', reviewPassed: '2026-12-03', sentOrChecked: '2026-12-04', submitted: '2026-12-04' }, 'online_then_window');
  assert.deepStrictEqual(w.slice(0, 4).map(e => e.key), ['pre', 'review', 'window', 'submitted']);
  // 窗口路线不出预受理节点
  assert.strictEqual(P.timeline({ preApplied: '2026-12-01' }, 'window').length, 0);
});

test('深圳：市仲裁委案件网上递交不用纸质材料；区级案件 5 个自然日内寄证据，20 天没收到失效', () => {
  const G = require('../rules/regions.js');
  const fmt = G.standardsFor('深圳', '2026-10-01').application_format;
  assert.strictEqual(G.routeOf(fmt).type, 'online_mail');
  assert.strictEqual(G.routeOf(fmt, true).type, 'online');
  assert.match(G.routeOf(fmt, true).note, /不用再另交纸质/);
  assert.strictEqual(G.routeOf(G.standardsFor('广州', '2026-10-01').application_format, true).type, 'online_then_mail');
  const ev = P.timeline({ preApplied: '2026-12-01' }, 'online_mail');
  assert.deepStrictEqual(ev.map(e => [e.key, e.date]), [['pre', '2026-12-01'], ['mail', '2026-12-06']]);
  assert.match(ev[1].note, /2026-12-21/);
});
