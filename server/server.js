// 劳动仲裁助手后端：只做存取，不做法律判断，不算钱（算钱在前端的 engine/，纯代码）。
// 接口：
//   POST   /api/cases                 新建案件（必须带隐私同意版本）→ { id, token }
//   GET    /api/cases/:id             取回案件、事件流、身份信息（换设备继续）
//   POST   /api/cases/:id/events      追加事件，并更新案件当前状态
//   PUT    /api/cases/:id/pii         保存身份信息（加密）
//   PUT    /api/cases/:id/consent     改「是否用于改进产品」
//   DELETE /api/cases/:id             一键删除：案件、事件流、身份信息全部删掉
//   POST   /api/model                 模型代理（见 model.js），H5 不接触模型密钥
//   POST   /api/asr                   录音转写（见 asr.js），一次一段 3 分钟的 WAV，录音不落盘
// 案件接口除新建外都要带 Authorization: Bearer <token>。
const http = require('node:http');
const L = require('./lib.js');
const M = require('./model.js');
const A = require('./asr.js');

const MAX_BODY = 256 * 1024;
const MAX_EVENTS = 200;
const MAX_MODEL_BODY = 8 * 1024 * 1024;   // 4 张压缩后的照片

function createServer({ pool, key, allowedOrigin = '', model = M.modelConfig({}), asr = A.asrConfig({}), fetchImpl = fetch }) {
  const allow = M.rateLimiter(model.perHour);
  const allowAsr = M.rateLimiter(asr.perHour);
  const send = (res, code, body) => {
    res.writeHead(code, { 'content-type': 'application/json; charset=utf-8' });
    res.end(body === undefined ? '' : JSON.stringify(body));
  };

  const readJson = (req, max = MAX_BODY) => new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > max) { reject(Object.assign(new Error('too large'), { code: 413 })); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch (e) { reject(Object.assign(e, { code: 400 })); } });
    req.on('error', reject);
  });

  async function authed(req, id) {
    const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    if (!token) return false;
    const r = await pool.query('select token_hash from cases where id = $1', [id]);
    return r.rowCount === 1 && L.tokenMatches(token, r.rows[0].token_hash);
  }

  const snapshot = s => {
    if (!s || typeof s !== 'object') return null;
    return {
      city: s.city ? String(s.city).slice(0, 40) : null,
      claims: Array.isArray(s.claims) ? s.claims.map(c => String(c).slice(0, 40)).slice(0, 20) : null,
      stage: s.stage ? String(s.stage).slice(0, 20) : null,
      facts: s.facts && typeof s.facts === 'object' ? L.maskDeep(s.facts) : null,
    };
  };

  async function handle(req, res) {
    if (allowedOrigin) {
      res.setHeader('access-control-allow-origin', allowedOrigin);
      res.setHeader('access-control-allow-headers', 'authorization, content-type');
      res.setHeader('access-control-allow-methods', 'GET, POST, PUT, DELETE');
    }
    if (req.method === 'OPTIONS') return send(res, 204);

    const url = new URL(req.url, 'http://x');
    const m = url.pathname.match(/^\/api\/cases(?:\/(LA-[0-9A-F]{10}))?(?:\/(events|pii|consent))?$/);
    if (url.pathname === '/api/health') return send(res, 200, { ok: true });
    if (url.pathname === '/api/model') {
      if (req.method !== 'POST') return send(res, 405, { error: 'method' });
      if (!model.apiKey) return send(res, 503, { error: '服务器没有配置模型密钥' });
      // 部署在 Nginx 后面时，真实 IP 由 Nginx 写进 X-Real-IP
      const ip = req.headers['x-real-ip'] || req.socket.remoteAddress;
      if (!allow(ip)) return send(res, 429, { error: '调用太频繁，请稍后再试' });
      const built = M.buildRequest(model, await readJson(req, MAX_MODEL_BODY));
      if (built.error) return send(res, 400, { error: built.error });
      try {
        return send(res, 200, { text: await M.callModel(model, built.req, fetchImpl), model: built.model });
      } catch (e) {
        console.error('model', built.model, e.message);   // 只记错误，不记提示词内容
        return send(res, 502, { error: '模型暂时不可用' });
      }
    }
    if (url.pathname === '/api/asr') {
      if (req.method !== 'POST') return send(res, 405, { error: 'method' });
      if (!asr.apiKey || !asr.baseUrl || !asr.model) return send(res, 503, { error: '服务器没有配置语音识别' });
      const ip = req.headers['x-real-ip'] || req.socket.remoteAddress;
      if (!allowAsr(ip)) return send(res, 429, { error: '转写太频繁，请稍后再试' });
      const got = A.checkAudio(await readJson(req, A.MAX_DATA_URL + 1024));
      if (got.error) return send(res, 400, { error: got.error });
      try {
        return send(res, 200, { text: await A.transcribe(asr, got.audio, fetchImpl), model: asr.model });
      } catch (e) {
        console.error('asr', asr.model, e.message);   // 只记错误，不记录音和文字
        return send(res, 502, { error: '语音识别暂时不可用' });
      }
    }
    if (!m) return send(res, 404, { error: 'not found' });
    const [, id, sub] = m;

    if (!id) {
      if (req.method !== 'POST' || sub) return send(res, 405, { error: 'method' });
      const b = await readJson(req);
      const consent = b.consent || {};
      if (!consent.version) return send(res, 400, { error: '缺少隐私同意版本，不能保存' });
      const caseId = L.newId(), token = L.newToken();
      await pool.query('insert into cases (id, token_hash, consent_version, consent_improve) values ($1, $2, $3, $4)',
        [caseId, L.hashToken(token), String(consent.version).slice(0, 40), consent.improve === true]);
      return send(res, 201, { id: caseId, token });
    }

    if (!(await authed(req, id))) return send(res, 401, { error: 'unauthorized' });

    if (!sub && req.method === 'GET') {
      const c = (await pool.query('select id, created_at, updated_at, city, claims, stage, facts, consent_version, consent_improve, status from cases where id = $1', [id])).rows[0];
      const events = (await pool.query('select id, at, type, actor, stage, rule_version, model, prompt_version, payload from case_events where case_id = $1 order by id', [id])).rows;
      const p = (await pool.query('select data from case_pii where case_id = $1', [id])).rows[0];
      return send(res, 200, { case: c, events, pii: p ? L.decrypt(key, p.data) : null });
    }

    if (!sub && req.method === 'DELETE') {
      await pool.query('delete from cases where id = $1', [id]); // 级联删除事件流和身份信息
      return send(res, 204);
    }

    if (sub === 'events' && req.method === 'POST') {
      const b = await readJson(req);
      const list = Array.isArray(b.events) ? b.events : [];
      if (list.length > MAX_EVENTS) return send(res, 413, { error: 'too many events' });
      const rows = list.map(L.cleanEvent);
      if (rows.some(r => !r)) return send(res, 400, { error: '事件格式不对' });
      const snap = snapshot(b.snapshot);
      const client = await pool.connect();
      try {
        await client.query('begin');
        for (const r of rows) {
          await client.query('insert into case_events (case_id, type, actor, stage, rule_version, model, prompt_version, payload) values ($1,$2,$3,$4,$5,$6,$7,$8)',
            [id, r.type, r.actor, r.stage, r.rule_version, r.model, r.prompt_version, r.payload]);
        }
        if (snap) {
          await client.query(`update cases set updated_at = now(),
              city = coalesce($2, city), claims = coalesce($3, claims), stage = coalesce($4, stage), facts = coalesce($5, facts)
            where id = $1`, [id, snap.city, snap.claims, snap.stage, snap.facts]);
        } else {
          await client.query('update cases set updated_at = now() where id = $1', [id]);
        }
        await client.query('commit');
      } catch (e) { await client.query('rollback'); throw e; } finally { client.release(); }
      return send(res, 200, { added: rows.length });
    }

    if (sub === 'pii' && req.method === 'PUT') {
      const b = await readJson(req);
      if (!b.data || typeof b.data !== 'object') return send(res, 400, { error: 'data' });
      await pool.query(`insert into case_pii (case_id, data) values ($1, $2)
        on conflict (case_id) do update set data = excluded.data, updated_at = now()`, [id, L.encrypt(key, b.data)]);
      return send(res, 204);
    }

    if (sub === 'consent' && req.method === 'PUT') {
      const b = await readJson(req);
      await pool.query('update cases set consent_improve = $2, updated_at = now() where id = $1', [id, b.improve === true]);
      return send(res, 204);
    }

    return send(res, 405, { error: 'method' });
  }

  return http.createServer((req, res) => {
    handle(req, res).catch(e => {
      if (e.code === 400 || e.code === 413) return send(res, e.code, { error: 'bad request' });
      console.error('server', e.code || '', e.message);   // 变量 T11：只记错误类型和说明，不打出整个错误对象（数据库报错的 detail 里可能带用户填的值）
      send(res, 500, { error: 'server error' });
    });
  });
}

module.exports = { createServer };

if (require.main === module) {
  const { Pool } = require('pg');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const key = L.loadKey(process.env.DATA_KEY);
  const port = +process.env.PORT || 8080;
  const model = M.modelConfig(process.env);
  if (!model.apiKey) console.warn('未设置 MODEL_API_KEY：/api/model 不可用，H5 会退回关键词提取');
  const asr = A.asrConfig(process.env);
  if (!asr.apiKey || !asr.model) console.warn('没有配置语音识别：/api/asr 不可用，H5 里录音只能粘贴文字稿');
  createServer({ pool, key, model, asr, allowedOrigin: process.env.ALLOWED_ORIGIN || '' })
    .listen(port, '127.0.0.1', () => console.log(`labor-server on 127.0.0.1:${port}`));
}
