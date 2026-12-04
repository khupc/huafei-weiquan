// 录音转写：H5 把录音切成 3 分钟一段的 16kHz 单声道 WAV（web/audio.js），逐段发到 /api/asr，这里转发给语音识别服务。
// 转写和整理分开：先由语音识别出文字，再交给 /api/model 的文字模型整理，不依赖聊天模型自己会不会听音频。
// 换服务只改环境变量，不改代码：
//   ASR_PROVIDER   dashscope（默认，百炼 qwen3-asr-flash，走 OpenAI 兼容的 chat/completions + input_audio）
//                  openai（任何提供 OpenAI 式 /audio/transcriptions 上传接口的服务：智谱 glm-asr、硅基流动 SenseVoice、
//                  OpenAI、自己部署的 Whisper / SenseVoice 服务）
//   ASR_BASE_URL   接口地址。dashscope 默认同 MODEL_BASE_URL 或百炼；openai 必填
//   ASR_API_KEY    密钥。dashscope 不填就用 MODEL_API_KEY（同一个百炼账号）
//   ASR_MODEL      模型名。dashscope 默认 qwen3-asr-flash；openai 必填（如 glm-asr、FunAudioLLM/SenseVoiceSmall、whisper-1）
//   ASR_RATE_PER_HOUR  每个 IP 每小时最多转几段（每段 3 分钟），默认 40，即 2 小时录音
// 隐私：录音只在内存里转发，不写磁盘、不进数据库、不记日志；出错时只记模型名和错误码。
function asrConfig(env) {
  const provider = env.ASR_PROVIDER === 'openai' ? 'openai' : 'dashscope';
  const ds = provider === 'dashscope';
  return {
    provider,
    baseUrl: (env.ASR_BASE_URL || (ds ? env.MODEL_BASE_URL || 'https://dashscope.aliyuncs.com/compatible-mode/v1' : '')).replace(/\/+$/, ''),
    apiKey: env.ASR_API_KEY || (ds ? env.MODEL_API_KEY || '' : ''),
    model: env.ASR_MODEL || (ds ? 'qwen3-asr-flash' : ''),
    perHour: +env.ASR_RATE_PER_HOUR || 40,
  };
}

// qwen3-asr-flash 单次最多 10MB（Base64 编码后）、5 分钟；3 分钟 16kHz 16 位单声道 WAV 编码后约 7.7MB
const MAX_DATA_URL = 10 * 1024 * 1024;
const WAV_RE = /^data:audio\/wav;base64,[A-Za-z0-9+/]+=*$/;
function checkAudio(body) {
  const audio = body && typeof body.audio === 'string' ? body.audio : '';
  if (!audio || audio.length > MAX_DATA_URL || !WAV_RE.test(audio)) return { error: 'audio' };
  return { audio };
}

async function transcribe(cfg, dataUrl, fetchImpl = fetch) {
  const headers = { authorization: 'Bearer ' + cfg.apiKey };
  let r;
  if (cfg.provider === 'dashscope') {
    r = await fetchImpl(cfg.baseUrl + '/chat/completions', {
      method: 'POST', headers: { ...headers, 'content-type': 'application/json' },
      // enable_itn：数字、日期按阿拉伯数字输出（「三千五」→「3500」），方便后面抽取
      body: JSON.stringify({ model: cfg.model, messages: [{ role: 'user', content: [{ type: 'input_audio', input_audio: { data: dataUrl } }] }], stream: false, asr_options: { enable_itn: true } }),
      signal: AbortSignal.timeout(120e3),
    });
  } else {
    const form = new FormData();
    form.append('model', cfg.model);
    form.append('file', new Blob([Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64')], { type: 'audio/wav' }), 'audio.wav');
    r = await fetchImpl(cfg.baseUrl + '/audio/transcriptions', { method: 'POST', headers, body: form, signal: AbortSignal.timeout(120e3) });
  }
  if (!r.ok) throw Object.assign(new Error('upstream ' + r.status), { upstream: r.status });
  const data = await r.json();
  const text = cfg.provider === 'dashscope'
    ? data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content
    : data && data.text;
  if (typeof text !== 'string') throw Object.assign(new Error('upstream shape'), { upstream: 502 });
  return text.trim();
}

module.exports = { asrConfig, checkAudio, transcribe, MAX_DATA_URL };
