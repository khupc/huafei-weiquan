// 保存到云端：信息链变化 → 事件
const test = require('node:test');
const assert = require('node:assert');
const S = require('../web/sync.js');

test('按来源判断是谁做的：用户确认、用户改、代码推算、AI 提取', () => {
  assert.deepStrictEqual(S.kindOf('你确认的'), { type: 'user_confirm', actor: 'user' });
  assert.deepStrictEqual(S.kindOf('你改的'), { type: 'user_edit', actor: 'user' });
  assert.deepStrictEqual(S.kindOf('你选的'), { type: 'user_edit', actor: 'user' });
  assert.deepStrictEqual(S.kindOf('按身份证号推算'), { type: 'code_calc', actor: 'code' });
  assert.deepStrictEqual(S.kindOf('来自劳动合同照片'), { type: 'ai_extract', actor: 'ai' });
  assert.deepStrictEqual(S.kindOf(''), { type: 'ai_extract', actor: 'ai' });
});

test('只发变化的字段，带原值和新值；公司名不进事件流', () => {
  const sent = { facts: { city: '苏州', monthly_wage: 8000 }, calc: null, submission: {} };
  const cur = {
    stage: 'P2',
    facts: { city: '苏州', monthly_wage: 9000, start_date: '2021-03-01', company_name: '某某公司' },
    sources: { monthly_wage: '你改的', start_date: '你在对话里说的', company_name: '营业执照' },
    submission: { submitted: '', receiptNo: '' }, calc: null,
  };
  const ev = S.diff(sent, cur);
  assert.deepStrictEqual(ev, [
    { type: 'user_edit', actor: 'user', stage: 'P2', payload: { field: 'monthly_wage', from: 8000, to: 9000, source: '你改的' } },
    { type: 'ai_extract', actor: 'ai', stage: 'P2', payload: { field: 'start_date', from: null, to: '2021-03-01', source: '你在对话里说的' } },
  ]);
});

test('金额结果或规则版本变了才记一条计算事件；程序节点有值才记', () => {
  const calc = { ruleVersion: '2026.11.23', total: 72000, claims: [{ id: 'illegal_termination', tier: '基本稳', amount: 72000, formula: '…' }] };
  const base = { stage: 'P3', facts: {}, sources: {}, submission: {}, calc, ruleVersion: calc.ruleVersion };
  assert.strictEqual(S.diff({ facts: {}, calc: null }, base).filter(e => e.type === 'code_calc').length, 1);
  assert.strictEqual(S.diff({ facts: {}, calc }, base).length, 0);
  const bumped = { ...base, calc: { ...calc, ruleVersion: '2026.12.01' }, ruleVersion: '2026.12.01' };
  assert.strictEqual(S.diff({ facts: {}, calc }, bumped)[0].rule_version, '2026.12.01');
  const ev = S.diff({ facts: {}, calc, submission: { submitted: '' } }, { ...base, submission: { submitted: '2026-12-10', receiptNo: '' } });
  assert.deepStrictEqual(ev, [{ type: 'procedure', actor: 'user', stage: 'P3', payload: { field: 'submitted', to: '2026-12-10' } }]);
});

test('AI 提取的事件记下当时用的模型名；用户修改不记', () => {
  const ev = S.diff({ facts: {} }, { stage: 'P1', model: 'qwen-flash', facts: { city: '苏州', monthly_wage: 9000 }, sources: { city: '对话', monthly_wage: '你改的' } });
  assert.strictEqual(ev[0].model, 'qwen-flash');
  assert.strictEqual(ev[1].model, undefined);
});

test('从模型回答里取 JSON：代码块、前后多余文字都能处理', () => {
  const { parseJson } = require('../web/model.js');
  assert.deepStrictEqual(parseJson('{"a":1}'), { a: 1 });
  assert.deepStrictEqual(parseJson('```json\n{"a":1}\n```'), { a: 1 });
  assert.deepStrictEqual(parseJson('好的，结果如下：{"a":[1,2]} 以上'), { a: [1, 2] });
  assert.throws(() => parseJson('没有'));
});

test('结果回填：裁决结果变了记一条 outcome 事件，没变不重复记', () => {
  const outcome = { kind: 'award', final: false, stage: 'wait_effective', items: [{ id: 'illegal_termination', claimed: 63000, awarded: 31500, result: 'partial' }], not_accepted_evidence: ['通话录音'], company_args: '' };
  const cur = { stage: 'P10', facts: {}, sources: {}, submission: {}, calc: null, ruleVersion: '2026.12.04', outcome };
  const ev = S.diff({ facts: {}, calc: null, submission: {} }, cur);
  assert.deepStrictEqual(ev, [{ type: 'outcome', actor: 'user', stage: 'P10', rule_version: '2026.12.04', payload: outcome }]);
  assert.strictEqual(S.diff({ facts: {}, calc: null, submission: {}, outcome }, cur).length, 0);
});
