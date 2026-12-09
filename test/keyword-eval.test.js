// 关键词兜底（没有模型时）对题集 narrative 的识别：认出的字段不能和标准事实不一致（2026-12-09 第 72 轮加）
// 另附一组容易误认的句子：这些话里不该认出被辞退、欠薪、月工资
const test = require('node:test');
const assert = require('node:assert');
const F = require('../engine/facts.js');
const cases = (c => c.cases || c)(require('../eval/cases.json'));

test('题集：关键词兜底认出的事实没有一处和标准答案不一致', () => {
  const wrong = [];
  let right = 0;
  for (const k of cases) {
    const o = F.keywordExtract(k.narrative, k.today);
    for (const [f, v] of Object.entries(o)) {
      if (!(f in k.facts)) continue;
      if (JSON.stringify(k.facts[f]) === JSON.stringify(v)) right++; else wrong.push(`${k.id} ${f}: ${JSON.stringify(v)} ≠ ${JSON.stringify(k.facts[f])}`);
    }
  }
  assert.deepStrictEqual(wrong, []);
  assert.ok(right >= 230, `认对 ${right} 处，低于 230`);
});

test('容易误认的句子不认出被辞退、欠薪、月工资', () => {
  const S = ['朋友被辞退了让我帮他问', '公司开会说要优化流程', '老板说年底发奖金', '工资每个月15号发', '公司说给大家涨工资两千', '我们部门领导被开除了', '我同事的工资还没发',
    '老板让我明天别来晚了', '我在找新工作，期望月薪1万', '去年公司辞退了一批人，我没事', '我老公被公司辞退了，我帮他问', '听说被辞退可以拿N+1', '我们组长让我别来了，开玩笑的', '如果公司辞退我能拿多少', '公司没有欠我工资',
    '公司从来不欠我们工资', '退休金每月2000', '我妈退休了在家', '店关门后我还要打扫', '工资每个月都按时结', '公司要裁员，我想要N+1', '我老婆怀孕了'];
  const bad = [];
  for (const s of S) {
    const o = F.keywordExtract(s, '2026-12-09');
    if (o.separation === 'company_terminated' || o.wages_owed === 'yes' || o.monthly_wage) bad.push(`${s} → ${JSON.stringify(o)}`);
  }
  assert.deepStrictEqual(bad, []);
});
