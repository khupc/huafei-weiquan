// 模型代理：请求组装、限流、转发到 OpenAI 兼容接口（用本地假接口代替百炼）
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const M = require('../model.js');
const { createServer } = require('../server.js');

const PNG = 'data:image/png;base64,iVBORw0KGgo=';

test('配置：默认走百炼，模型名和地址都能用环境变量换掉', () => {
  const d = M.modelConfig({});
  assert.strictEqual(d.baseUrl, 'https://dashscope.aliyuncs.com/compatible-mode/v1');
  assert.deepStrictEqual(d.models, { quick: 'qwen-flash', default: 'qwen-plus', vision: 'qwen3-vl-plus' });
  const z = M.modelConfig({ MODEL_BASE_URL: 'https://open.bigmodel.cn/api/paas/v4/', MODEL_QUICK: 'glm-4-flash', MODEL_DEFAULT: 'glm-4-flash' });
  assert.strictEqual(z.baseUrl, 'https://open.bigmodel.cn/api/paas/v4');
  assert.strictEqual(z.models.quick, 'glm-4-flash');
});

test('组装请求：按档位选模型；要 JSON 时加系统提示；带图走看图模型', () => {
  const cfg = M.modelConfig({});
  const a = M.buildRequest(cfg, { prompt: '抽取事实', tier: 'quick', json: true });
  assert.strictEqual(a.model, 'qwen-flash');
  assert.deepStrictEqual(a.req.response_format, { type: 'json_object' });
  assert.strictEqual(a.req.messages[0].role, 'system');
  const b = M.buildRequest(cfg, { prompt: '写理由' });
  assert.strictEqual(b.model, 'qwen-plus');
  assert.strictEqual(b.req.messages.length, 1);
  const c = M.buildRequest(cfg, { prompt: '读合同', json: true, images: [PNG] });
  assert.strictEqual(c.model, 'qwen3-vl-plus');
  assert.strictEqual(c.req.messages[1].content[0].image_url.url, PNG);
  assert.strictEqual(c.req.response_format, undefined);
});

test('组装请求：拒绝空提示词、超长提示词、非图片的附件、超过 4 张图', () => {
  const cfg = M.modelConfig({});
  assert.ok(M.buildRequest(cfg, {}).error);
  assert.ok(M.buildRequest(cfg, { prompt: 'x'.repeat(30001) }).error);
  assert.ok(M.buildRequest(cfg, { prompt: 'x', images: ['https://evil.example/a.png'] }).error);
  assert.ok(M.buildRequest(cfg, { prompt: 'x', images: [PNG, PNG, PNG, PNG, PNG] }).error);
});

test('限流：同一 IP 超过每小时上限就拒绝，一小时后恢复', () => {
  let t = 0;
  const allow = M.rateLimiter(2, () => t);
  assert.ok(allow('a') && allow('a'));
  assert.ok(!allow('a'));
  assert.ok(allow('b'));
  t = 3600e3 + 1;
  assert.ok(allow('a'));
});

test('接口：转发到上游并带密钥；没配密钥返回 503；上游出错返回 502', async () => {
  const seen = [];
  let fail = false;
  const upstream = http.createServer((req, res) => {
    let b = ''; req.on('data', c => b += c); req.on('end', () => {
      seen.push({ url: req.url, auth: req.headers.authorization, body: JSON.parse(b) });
      if (fail) { res.writeHead(500); return res.end(); }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { content: '{"city":"苏州"}' } }] }));
    });
  });
  await new Promise(r => upstream.listen(0, '127.0.0.1', r));
  const model = M.modelConfig({ MODEL_BASE_URL: `http://127.0.0.1:${upstream.address().port}/v1`, MODEL_API_KEY: 'sk-test' });
  const srv = createServer({ pool: null, key: null, model });
  const noKey = createServer({ pool: null, key: null, model: M.modelConfig({}) });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  await new Promise(r => noKey.listen(0, '127.0.0.1', r));
  const post = (s, body) => fetch(`http://127.0.0.1:${s.address().port}/api/model`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  try {
    const r = await post(srv, { prompt: '我在苏州上班', tier: 'quick', json: true });
    assert.strictEqual(r.status, 200);
    assert.deepStrictEqual(await r.json(), { text: '{"city":"苏州"}', model: 'qwen-flash' });
    assert.strictEqual(seen[0].url, '/v1/chat/completions');
    assert.strictEqual(seen[0].auth, 'Bearer sk-test');
    assert.strictEqual(seen[0].body.model, 'qwen-flash');

    assert.strictEqual((await post(noKey, { prompt: 'x' })).status, 503);
    assert.strictEqual((await post(srv, { prompt: '' })).status, 400);
    fail = true;
    assert.strictEqual((await post(srv, { prompt: 'x' })).status, 502);
  } finally {
    srv.close(); noKey.close(); upstream.close();
  }
});
