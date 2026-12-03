// 需要一个测试库：TEST_DATABASE_URL=postgres://la:la@localhost/la_test npm test
// 没有设置时跳过接口测试，只跑纯函数测试。
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const L = require('../lib.js');

test('身份信息加密后能解开，密文里看不到原文', () => {
  const key = crypto.randomBytes(32);
  const buf = L.encrypt(key, { name: '张三', id_no: '320501199001011234' });
  assert.ok(!buf.toString('latin1').includes('320501'));
  assert.deepStrictEqual(L.decrypt(key, buf), { name: '张三', id_no: '320501199001011234' });
  assert.throws(() => L.decrypt(crypto.randomBytes(32), buf));
});

test('混进事件里的身份证号和手机号会被遮盖，日期和金额不动', () => {
  const out = L.maskDeep({ note: '我叫张三 13812345678 身份证 32050119900101123X', wage: 8000, start: '2021-03-01' });
  assert.strictEqual(out.note, '我叫张三 138****5678 身份证 320***********123X');
  assert.strictEqual(out.wage, 8000);
  assert.strictEqual(out.start, '2021-03-01');
});

test('事件校验：类型、角色必须合法；用户端不能写律师复盘', () => {
  assert.ok(L.cleanEvent({ type: 'user_edit', actor: 'user', payload: { field: 'monthly_wage', from: 8000, to: 9000 } }));
  assert.strictEqual(L.cleanEvent({ type: 'chat', actor: 'user', payload: {} }), null);
  assert.strictEqual(L.cleanEvent({ type: 'lawyer_review', actor: 'lawyer', payload: {} }), null);
  assert.strictEqual(L.cleanEvent({ type: 'user_edit', actor: 'user' }), null);
});

test('DATA_KEY 长度不对时拒绝启动', () => {
  assert.throws(() => L.loadKey('short'));
  assert.strictEqual(L.loadKey(crypto.randomBytes(32).toString('base64')).length, 32);
});

const DB = process.env.TEST_DATABASE_URL;
test('接口：建案、追加事件、存身份信息、取回、删除', { skip: !DB && '未设置 TEST_DATABASE_URL' }, async () => {
  const { Pool } = require('pg');
  const { migrate } = require('../migrate.js');
  const { createServer } = require('../server.js');
  await migrate(DB);
  const pool = new Pool({ connectionString: DB });
  const key = crypto.randomBytes(32);
  const srv = createServer({ pool, key });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}/api`;
  const call = (method, path, body, token) => fetch(base + path, {
    method, headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  try {
    // 没有同意版本不能建
    assert.strictEqual((await call('POST', '/cases', {})).status, 400);

    const created = await (await call('POST', '/cases', { consent: { version: 'consent-v1', improve: false } })).json();
    assert.match(created.id, /^LA-[0-9A-F]{10}$/);
    const { id, token } = created;

    // 没有凭证、凭证不对都读不到
    assert.strictEqual((await call('GET', '/cases/' + id)).status, 401);
    assert.strictEqual((await call('GET', '/cases/' + id, null, 'wrong')).status, 401);

    let r = await call('POST', `/cases/${id}/events`, {
      events: [
        { type: 'ai_extract', actor: 'ai', stage: 'P1', model: 'qwen-plus', prompt_version: 'extract-v1', payload: { field: 'monthly_wage', value: 8000, source: '对话' } },
        { type: 'user_edit', actor: 'user', stage: 'P2', payload: { field: 'monthly_wage', from: 8000, to: 9000, note: '电话 13812345678' } },
        { type: 'code_calc', actor: 'code', stage: 'P3', rule_version: '2026.11.23', payload: { claims: [{ id: 'illegal_termination', amount: 72000 }] } },
      ],
      snapshot: { city: '苏州', claims: ['illegal_termination'], stage: 'P3', facts: { monthly_wage: 9000 } },
    }, token);
    assert.strictEqual(r.status, 200);

    // 不合法的事件整批拒收
    r = await call('POST', `/cases/${id}/events`, { events: [{ type: 'lawyer_review', actor: 'lawyer', payload: {} }] }, token);
    assert.strictEqual(r.status, 400);

    assert.strictEqual((await call('PUT', `/cases/${id}/pii`, { data: { name: '张三', id_no: '320501199001011234' } }, token)).status, 204);
    const raw = (await pool.query('select data from case_pii where case_id = $1', [id])).rows[0].data;
    assert.ok(!raw.toString('latin1').includes('320501'), '数据库里身份证号是密文');

    const got = await (await call('GET', '/cases/' + id, null, token)).json();
    assert.strictEqual(got.case.city, '苏州');
    assert.strictEqual(got.case.stage, 'P3');
    assert.deepStrictEqual(got.case.facts, { monthly_wage: 9000 });
    assert.deepStrictEqual(got.events.map(e => e.type), ['ai_extract', 'user_edit', 'code_calc']);
    assert.strictEqual(got.events[1].payload.note, '电话 138****5678');
    assert.strictEqual(got.events[2].rule_version, '2026.11.23');
    assert.strictEqual(got.pii.id_no, '320501199001011234');

    // 事件流只增不改
    await assert.rejects(pool.query("update case_events set payload = '{}' where case_id = $1", [id]), /append-only/);

    assert.strictEqual((await call('PUT', `/cases/${id}/consent`, { improve: true }, token)).status, 204);
    assert.strictEqual((await pool.query('select consent_improve from cases where id = $1', [id])).rows[0].consent_improve, true);

    // 一键删除：三张表都清空
    assert.strictEqual((await call('DELETE', '/cases/' + id, null, token)).status, 204);
    for (const t of ['cases where id', 'case_events where case_id', 'case_pii where case_id']) {
      assert.strictEqual((await pool.query(`select 1 from ${t} = $1`, [id])).rowCount, 0);
    }
  } finally {
    srv.close();
    await pool.end();
  }
});
