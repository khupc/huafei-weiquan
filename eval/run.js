#!/usr/bin/env node
// 测试题集自动跑分。改规则、改提示词、换模型之后跑一遍，看分数有没有掉。
//
//   node eval/run.js                      只跑代码层（标准事实 → 请求、补偿类型、金额）
//   node eval/run.js --extractor keyword  再加抽取层：口述 → 事实（关键词版，不用联网）
//   node eval/run.js --extractor model    抽取层用大模型（OpenAI 兼容接口，见下方环境变量）
//   node eval/run.js --all                连留存题（holdout）一起跑；平时只跑日常题，留存题防止规则「背答案」
//   node eval/run.js --only C01,C02       只跑指定题
//   node eval/run.js --out eval/results/2026-12-04.json   结果另存一份，方便前后对比
//
// 模型环境变量（和 server/model.js 同一套 OpenAI 兼容调用，百炼、智谱、硅基流动、Hugging Face router 都能用）：
//   EVAL_MODEL_BASE_URL  例如 https://dashscope.aliyuncs.com/compatible-mode/v1
//   EVAL_MODEL_API_KEY   密钥只放在本机环境变量里，不要写进仓库
//   EVAL_MODEL           模型名，默认 qwen-flash
const fs = require('fs');
const path = require('path');
const E = require('../engine/engine.js');
const F = require('../engine/facts.js');
const G = require('../rules/regions.js');
const R = require('../rules/rules.js');
const { parseJson } = require('../web/model.js');

const args = process.argv.slice(2);
const opt = k => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const extractor = opt('--extractor') || 'none';
const only = (opt('--only') || '').split(',').filter(Boolean);
const bank = JSON.parse(fs.readFileSync(path.join(__dirname, 'cases.json'), 'utf8'));
const cases = bank.cases.filter(c => only.length ? only.includes(c.id) : (args.includes('--all') || c.group !== 'holdout'));

// ---------- 抽取器 ----------
const CITIES = G.PROVINCES.flatMap(p => p.cities);
function findCity(text) {
  const t = String(text || '');
  return CITIES.find(c => t.includes(c)) || CITIES.find(c => c.length > 2 && t.includes(c.replace(/(市|地区|自治州)$/, ''))) || null;
}
function normalize(obj, text) {
  const out = {};
  for (const [k, v] of Object.entries(obj || {})) {
    if (k === 'other_issues' && Array.isArray(v)) { const xs = v.filter(x => ['overtime', 'annual_leave', 'social_insurance', 'work_injury', 'platform_work', 'dispatch', 'subcontract'].includes(x)); if (xs.length) out[k] = xs; continue; }
    if (k === 'wages_owed_detail' && Array.isArray(v)) { out[k] = v; continue; }
    const s = F.SLOTS[k] || (k === 'monthly_overtime' && F.PARAM_SLOTS[k]);
    if (!s || v === null || v === '') continue;
    if (s.type === 'choice' && !s.options.some(o => o.value === v)) continue;
    if (s.type === 'number') { const n = +String(v).replace(/[,，元]/g, ''); if (n > 0) out[k] = n; continue; }
    if (s.type === 'date') { if (/^\d{4}-\d{2}-\d{2}$/.test(v)) out[k] = v; continue; }
    if (s.type === 'city') { const c = findCity(String(v)); if (c) out[k] = c; continue; }
    out[k] = v;
  }
  if (!out.city && text) { const c = findCity(text); if (c) out.city = c; }
  return { ...out, ...F.derive(out) };
}
async function extractModel(text, today) {
  const base = process.env.EVAL_MODEL_BASE_URL, key = process.env.EVAL_MODEL_API_KEY;
  if (!base || !key) throw new Error('没有配置 EVAL_MODEL_BASE_URL / EVAL_MODEL_API_KEY');
  const r = await fetch(base.replace(/\/$/, '') + '/chat/completions', {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
    body: JSON.stringify({ model: process.env.EVAL_MODEL || 'qwen-flash', temperature: 0, response_format: { type: 'json_object' },
      messages: [{ role: 'user', content: F.extractPrompt(text, {}, today) }] }),
  });
  if (!r.ok) throw new Error('模型接口 ' + r.status + ' ' + (await r.text()).slice(0, 200));
  const j = await r.json();
  return normalize((parseJson(j.choices[0].message.content) || {}).facts, text);
}
const EXTRACT = {
  keyword: async (text, today) => normalize(F.keywordExtract(text, today), text),
  model: extractModel,
};

// ---------- 打分 ----------
const near = (a, b) => a != null && b != null && Math.abs(+a - +b) < 1;
function stdFor(c, facts) {
  const base = facts.city && G.provinceOf(facts.city) ? G.standardsFor(facts.city, facts.end_date || c.today) : null;
  return c.std ? { ...(base || {}), ...c.std } : base;
}
// 对照标准答案，返回每个检查点的对错
function judge(c, facts) {
  const a = E.analyze(facts, stdFor(c, facts), {}, c.today);
  const got = a.claims.map(x => x.id).sort();
  const want = [...c.expect.claims].sort();
  const checks = [{ name: '请求', ok: JSON.stringify(got) === JSON.stringify(want), got: got.join(',') || '无', want: want.join(',') || '无' }];
  checks.push({ name: '补偿类型', ok: (a.severance.type || null) === c.expect.severance, got: a.severance.type || '无', want: c.expect.severance || '无' });
  for (const [id, amt] of Object.entries(c.expect.amounts)) {
    const cl = a.claims.find(x => x.id === id);
    const v = cl && cl.calc ? cl.calc.amount : null;
    checks.push({ name: '金额·' + R.CLAIMS[id].title, ok: near(v, amt), got: v == null ? '无' : v, want: amt });
  }
  if (c.expect.routes) {
    const r = a.routes.map(x => x.id).sort();
    checks.push({ name: '分流', ok: JSON.stringify(r) === JSON.stringify([...c.expect.routes].sort()), got: r.join(',') || '无', want: c.expect.routes.join(',') });
  }
  return checks;
}
function fieldScore(gold, got) {
  return Object.keys(gold).filter(k => k !== 'labor_proof').map(k => {
    const g = gold[k], v = got[k];
    const ok = Array.isArray(g) ? JSON.stringify([...g].sort()) === JSON.stringify([...(v || [])].sort()) : typeof g === 'number' ? near(g, v) : g === v;
    return { field: k, ok, missing: v === undefined, got: v === undefined ? '（没抽到）' : v, want: g };
  });
}

(async () => {
  const report = { bank: bank.version, rules: R.VERSION, extractor, model: extractor === 'model' ? process.env.EVAL_MODEL || 'qwen-flash' : null, at: new Date().toISOString(), cases: [] };
  for (const c of cases) {
    const row = { id: c.id, group: c.group, title: c.title, code: judge(c, c.facts) };
    if (extractor !== 'none') {
      try {
        const got = await EXTRACT[extractor](c.narrative, c.today);
        // 口述里没有、页面会追问的字段（如是否欠薪）不算抽取错误，端到端时用标准事实补上
        row.fields = fieldScore(c.facts, got);
        row.e2e = judge(c, { ...c.facts, ...got });
      } catch (e) { row.error = e.message; }
    }
    report.cases.push(row);
  }
  // 汇总
  const pct = (xs) => xs.length ? Math.round(xs.filter(x => x.ok).length / xs.length * 1000) / 10 : null;
  const all = k => report.cases.flatMap(r => r[k] || []);
  report.summary = {
    cases: report.cases.length,
    code: { score: pct(all('code')), casesAllRight: report.cases.filter(r => r.code.every(x => x.ok)).length },
    ...(extractor !== 'none' ? { fields: { accuracy: pct(all('fields').filter(x => !x.missing)), coverage: pct(all('fields').map(x => ({ ok: !x.missing }))) }, e2e: { score: pct(all('e2e')), casesAllRight: report.cases.filter(r => r.e2e && r.e2e.every(x => x.ok)).length } } : {}),
  };
  // 打印
  console.log(`题库 ${bank.version} · 规则 ${R.VERSION} · 抽取 ${extractor}${report.model ? '（' + report.model + '）' : ''} · ${cases.length} 道题`);
  for (const r of report.cases) {
    const bad = (r.code || []).filter(x => !x.ok);
    const badE = (r.e2e || []).filter(x => !x.ok);
    const badF = (r.fields || []).filter(x => !x.ok && !x.missing);
    const missF = (r.fields || []).filter(x => x.missing).map(x => x.field);
    const mark = bad.length ? '✗' : '✓';
    console.log(`${mark} ${r.id} ${r.title}${r.group === 'holdout' ? '（留存）' : ''}`);
    for (const x of bad) console.log(`    代码层 ${x.name}：得到 ${x.got}，应为 ${x.want}`);
    if (r.error) console.log(`    抽取失败：${r.error}`);
    for (const x of badF) console.log(`    抽取 ${x.field}：得到 ${JSON.stringify(x.got)}，应为 ${JSON.stringify(x.want)}`);
    if (missF.length) console.log(`    没抽到（会追问）：${missF.join('、')}`);
    for (const x of badE) console.log(`    端到端 ${x.name}：得到 ${x.got}，应为 ${x.want}`);
  }
  const s = report.summary;
  console.log(`\n代码层：${s.code.score}%（全对 ${s.code.casesAllRight}/${s.cases} 道）`);
  if (s.fields) console.log(`抽取层：抽到的字段 ${s.fields.accuracy}% 正确，应抽字段覆盖 ${s.fields.coverage}%（没抽到的页面会追问，不算错）`);
  if (s.e2e) console.log(`端到端：${s.e2e.score}%（全对 ${s.e2e.casesAllRight}/${s.cases} 道）`);
  const out = opt('--out');
  if (out) { fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, JSON.stringify(report, null, 2)); console.log('结果已写入 ' + out); }
  if (args.includes('--strict') && s.code.casesAllRight < s.cases) process.exit(1);
})();
