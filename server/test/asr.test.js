// 录音转写：配置切换、音频校验、两种上游接口
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const A = require('../asr.js');
const { createServer } = require('../server.js');

const WAV = 'data:audio/wav;base64,' + Buffer.from('RIFF....WAVEfmt ').toString('base64');

test('配置：默认百炼 qwen3-asr-flash，密钥沿用 MODEL_API_KEY；改成 openai 要自己给地址和模型', () => {
  const d = A.asrConfig({ MODEL_API_KEY: 'sk-bl' });
  assert.strictEqual(d.provider, 'dashscope');
  assert.strictEqual(d.model, 'qwen3-asr-flash');
  assert.strictEqual(d.apiKey, 'sk-bl');
  assert.match(d.baseUrl, /dashscope\.aliyuncs\.com\/compatible-mode\/v1$/);
  const o = A.asrConfig({ ASR_PROVIDER: 'openai', ASR_BASE_URL: 'https://api.siliconflow.cn/v1/', ASR_API_KEY: 'sk-sf', ASR_MODEL: 'FunAudioLLM/SenseVoiceSmall', MODEL_API_KEY: 'sk-bl' });
  assert.deepStrictEqual([o.baseUrl, o.apiKey, o.model], ['https://api.siliconflow.cn/v1', 'sk-sf', 'FunAudioLLM/SenseVoiceSmall']);
  assert.strictEqual(A.asrConfig({ ASR_PROVIDER: 'openai', MODEL_API_KEY: 'sk-bl' }).apiKey, '');   // 不会把百炼密钥发给别家
});

test('音频校验：只收 WAV 的 data URL，超过 10MB 拒绝', () => {
  assert.ok(A.checkAudio({ audio: WAV }).audio);
  assert.ok(A.checkAudio({ audio: 'data:audio/mpeg;base64,AAAA' }).error);
  assert.ok(A.checkAudio({ audio: 'data:audio/wav;base64,' + 'A'.repeat(A.MAX_DATA_URL) }).error);
  assert.ok(A.checkAudio({}).error);
});

async function withUpstream(handler, fn) {
  const seen = [];
  const up = http.createServer((req, res) => {
    const chunks = []; req.on('data', c => chunks.push(c)); req.on('end', () => {
      seen.push({ url: req.url, auth: req.headers.authorization, type: req.headers['content-type'], body: Buffer.concat(chunks).toString('latin1') });
      handler(req, res);
    });
  });
  await new Promise(r => up.listen(0, '127.0.0.1', r));
  try { await fn(`http://127.0.0.1:${up.address().port}/v1`, seen); } finally { up.close(); }
}
async function postAsr(asr, body) {
  const srv = createServer({ pool: null, key: null, asr });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  try {
    const r = await fetch(`http://127.0.0.1:${srv.address().port}/api/asr`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return { status: r.status, json: await r.json() };
  } finally { srv.close(); }
}

test('接口：百炼走 chat/completions + input_audio；没配密钥 503；坏音频 400', async () => {
  await withUpstream((req, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ choices: [{ message: { content: ' 经理说你明天不用来了 ' } }] })); }, async (base, seen) => {
    const asr = A.asrConfig({ ASR_BASE_URL: base, MODEL_API_KEY: 'sk-bl' });
    const r = await postAsr(asr, { audio: WAV });
    assert.deepStrictEqual(r, { status: 200, json: { text: '经理说你明天不用来了', model: 'qwen3-asr-flash' } });
    assert.strictEqual(seen[0].url, '/v1/chat/completions');
    assert.strictEqual(seen[0].auth, 'Bearer sk-bl');
    const body = JSON.parse(seen[0].body);
    assert.strictEqual(body.messages[0].content[0].input_audio.data, WAV);
    assert.strictEqual(body.asr_options.enable_itn, true);
    assert.strictEqual((await postAsr(asr, { audio: 'data:audio/mpeg;base64,AA' })).status, 400);
    assert.strictEqual((await postAsr(A.asrConfig({}), { audio: WAV })).status, 503);
  });
});

test('接口：openai 式服务走 multipart 上传 /audio/transcriptions；上游出错 502', async () => {
  let fail = false;
  await withUpstream((req, res) => { if (fail) { res.writeHead(500); return res.end(); } res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ text: '工资拖了三个月' })); }, async (base, seen) => {
    const asr = A.asrConfig({ ASR_PROVIDER: 'openai', ASR_BASE_URL: base, ASR_API_KEY: 'sk-x', ASR_MODEL: 'glm-asr' });
    const r = await postAsr(asr, { audio: WAV });
    assert.deepStrictEqual(r.json, { text: '工资拖了三个月', model: 'glm-asr' });
    assert.strictEqual(seen[0].url, '/v1/audio/transcriptions');
    assert.match(seen[0].type, /^multipart\/form-data/);
    assert.match(seen[0].body, /name="model"\r\n\r\nglm-asr/);
    assert.match(seen[0].body, /filename="audio.wav"/);
    fail = true;
    assert.strictEqual((await postAsr(asr, { audio: WAV })).status, 502);
  });
});
