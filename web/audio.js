// 录音转写（前端部分）：浏览器把录音解码、转成 16kHz 单声道，切成 3 分钟一段 WAV，逐段发给后端 /api/asr。
// 统一转成 WAV，后端换哪家语音识别都收得下；录音只在内存里处理，不保存。
(function (root) {
  const RATE = 16000;
  const CHUNK_SEC = 180;          // 3 分钟一段：编码后约 7.7MB，低于百炼单次 10MB、5 分钟的上限
  const MAX_SEC = 2 * 3600;       // 单个录音最长 2 小时，防止额度被一次用光

  // Float32 PCM → 16 位 WAV 字节
  function encodeWav(samples, rate) {
    const n = samples.length, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
    const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    str(36, 'data'); v.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) { const s = Math.max(-1, Math.min(1, samples[i])); v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true); }
    return new Uint8Array(buf);
  }
  // 按段切：[[开始, 结束), ...]
  function chunkRanges(total, size) {
    const out = [];
    for (let s = 0; s < total; s += size) out.push([s, Math.min(total, s + size)]);
    return out;
  }
  function toBase64(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return typeof btoa === 'function' ? btoa(s) : Buffer.from(s, 'latin1').toString('base64');
  }
  const isAudio = f => /^audio\//.test(f.type || '') || /\.(mp3|m4a|aac|wav|ogg|opus|webm|amr|flac|wma|mp4)$/i.test(f.name || '');

  // 解码并重采样到 16kHz 单声道。微信语音（amr / silk）浏览器解不了，会抛 decode
  async function decode(file) {
    const Ctx = root.AudioContext || root.webkitAudioContext;
    const ctx = new Ctx();
    let audio;
    try { audio = await ctx.decodeAudioData(await file.arrayBuffer()); }
    catch (e) { throw Object.assign(new Error('decode'), { code: 'decode' }); }
    finally { if (ctx.close) ctx.close(); }
    const len = Math.ceil(audio.duration * RATE);
    const off = new OfflineAudioContext(1, len, RATE);
    const src = off.createBufferSource(); src.buffer = audio; src.connect(off.destination); src.start();
    return (await off.startRendering()).getChannelData(0);
  }

  // onProgress(已转段数, 总段数)。返回 { text, seconds, model }
  async function transcribe(base, file, onProgress) {
    const pcm = await decode(file);
    const seconds = Math.round(pcm.length / RATE);
    if (seconds > MAX_SEC) throw Object.assign(new Error('too long'), { code: 'too_long' });
    const ranges = chunkRanges(pcm.length, RATE * CHUNK_SEC), texts = [];
    let model = '';
    for (let i = 0; i < ranges.length; i++) {
      const audio = 'data:audio/wav;base64,' + toBase64(encodeWav(pcm.subarray(ranges[i][0], ranges[i][1]), RATE));
      const r = await fetch(base + '/asr', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ audio }) });
      if (!r.ok) throw Object.assign(new Error('asr ' + r.status), { code: r.status === 503 ? 'no_asr' : r.status === 429 ? 'rate' : 'asr' });
      const d = await r.json();
      texts.push(d.text || ''); model = d.model || model;
      if (onProgress) onProgress(i + 1, ranges.length);
    }
    return { text: texts.filter(Boolean).join('\n'), seconds, model };
  }

  // 变量 T14：自己服务器上的语音输入。按一下开始录、再按一下停，录音交给后端 /api/asr 转成文字填进输入框；
  // 接口和预览环境的听写一样（start / stop / onPartial / onFinal / onState），页面不用改。一次最长 60 秒，录音不保存
  function createDictation(base) {
    const h = { partial() {}, final() {}, state() {}, error() {} };
    let rec = null, stream = null, chunks = [], timer = null;
    return {
      onPartial(f) { h.partial = f; }, onFinal(f) { h.final = f; }, onState(f) { h.state = f; }, onError(f) { h.error = f; },
      async start() {
        try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
        catch (e) { throw Object.assign(new Error('mic'), { code: 'not_granted' }); }
        chunks = []; rec = new MediaRecorder(stream);
        rec.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
        rec.onstop = async () => {
          clearTimeout(timer); stream.getTracks().forEach(t => t.stop());
          h.state({ state: 'processing' }); h.partial({ text: '正在转文字…' });
          let text = '';
          try { const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' }); text = (await transcribe(base, new File([blob], 'voice', { type: blob.type }))).text || ''; }
          catch (e) { h.error(e); }
          h.final({ text }); h.state({ state: 'idle' });
        };
        rec.start(); h.state({ state: 'listening' });
        timer = setTimeout(() => { if (rec.state !== 'inactive') rec.stop(); }, 60000);
      },
      async stop() { if (rec && rec.state !== 'inactive') rec.stop(); },
    };
  }

  const api = { RATE, CHUNK_SEC, encodeWav, chunkRanges, toBase64, isAudio, transcribe, createDictation };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.LA = Object.assign(root.LA || {}, { audio: api });
})(this);
