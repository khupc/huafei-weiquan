// 模型代理：H5 把提示词发到 /api/model，这里转发给 OpenAI 兼容接口（默认阿里云百炼）。
// 换模型只改环境变量，不改代码：
//   MODEL_BASE_URL  接口地址，默认百炼 https://dashscope.aliyuncs.com/compatible-mode/v1
//                   智谱 https://open.bigmodel.cn/api/paas/v4 · 硅基流动 https://api.siliconflow.cn/v1
//   MODEL_API_KEY   密钥，只放服务器上
//   MODEL_QUICK     快速档（提取事实、问答），默认 qwen-flash
//   MODEL_DEFAULT   默认档（润色、开庭准备），默认 qwen-plus
//   MODEL_VISION    看图（证据照片），默认 qwen3-vl-plus（变量 T16：原默认 qwen-vl-plus 已不在百炼价格页，2026-12 核）
// 模型名以控制台里能用的为准。
function modelConfig(env) {
  return {
    baseUrl: (env.MODEL_BASE_URL || 'https://dashscope.aliyuncs.com/compatible-mode/v1').replace(/\/+$/, ''),
    apiKey: env.MODEL_API_KEY || '',
    models: {
      quick: env.MODEL_QUICK || 'qwen-flash',
      default: env.MODEL_DEFAULT || 'qwen-plus',
      vision: env.MODEL_VISION || 'qwen3-vl-plus',
    },
    perHour: +env.MODEL_RATE_PER_HOUR || 120,   // 每个 IP 每小时最多调用次数，防止额度被刷光
  };
}

const MAX_PROMPT = 30000;
const MAX_IMAGES = 4;
const IMAGE_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;

// 校验 H5 发来的请求，返回发给上游的请求体；不合格返回 { error }
function buildRequest(cfg, body) {
  const prompt = typeof body.prompt === 'string' ? body.prompt : '';
  if (!prompt || prompt.length > MAX_PROMPT) return { error: 'prompt' };
  const images = Array.isArray(body.images) ? body.images : [];
  if (images.length > MAX_IMAGES || images.some(i => typeof i !== 'string' || !IMAGE_RE.test(i))) return { error: 'images' };
  const tier = images.length ? 'vision' : (body.tier === 'quick' ? 'quick' : 'default');
  const model = cfg.models[tier];
  const content = images.length
    ? [...images.map(url => ({ type: 'image_url', image_url: { url } })), { type: 'text', text: prompt }]
    : prompt;
  const messages = [];
  if (body.json) messages.push({ role: 'system', content: '只输出一个 JSON 对象，不要输出其他文字。' });
  messages.push({ role: 'user', content });
  const req = { model, messages };
  if (body.json && !images.length) req.response_format = { type: 'json_object' };
  return { model, req };
}

// 简单的按 IP 限流（单机够用；多台服务器时改用 Redis）
function rateLimiter(perHour, now = () => Date.now()) {
  const hits = new Map();
  return ip => {
    const t = now(), list = (hits.get(ip) || []).filter(x => t - x < 3600e3);
    if (list.length >= perHour) { hits.set(ip, list); return false; }
    list.push(t); hits.set(ip, list);
    if (hits.size > 10000) for (const [k, v] of hits) if (!v.some(x => t - x < 3600e3)) hits.delete(k);
    return true;
  };
}

async function callModel(cfg, req, fetchImpl = fetch) {
  const r = await fetchImpl(cfg.baseUrl + '/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + cfg.apiKey },
    body: JSON.stringify(req),
    signal: AbortSignal.timeout(90e3),
  });
  if (!r.ok) throw Object.assign(new Error('upstream ' + r.status), { upstream: r.status });
  const data = await r.json();
  const text = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
  if (typeof text !== 'string') throw Object.assign(new Error('upstream shape'), { upstream: 502 });
  return text;
}

module.exports = { modelConfig, buildRequest, rateLimiter, callModel };
