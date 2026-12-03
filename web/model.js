// 部署在自己服务器上时的模型接口：和页面原来用的 sample 接口用法一样（sample(prompt)、sample.json(prompt)、sample.limits()），
// 但请求发给后端 /api/model，由后端转发到百炼等模型，密钥不进页面。
(function (root) {
  const MEDIA = ['image/jpeg', 'image/png', 'image/webp'];

  // 从模型回答里取出 JSON：容忍 ```json 代码块和前后多余文字
  function parseJson(text) {
    const s = String(text || '').replace(/^\s*```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '');
    try { return JSON.parse(s); } catch (e) { /* 再试一次：截取第一个 { 或 [ 到最后一个 } 或 ] */ }
    const i = s.search(/[[{]/), j = Math.max(s.lastIndexOf('}'), s.lastIndexOf(']'));
    if (i < 0 || j <= i) throw new Error('模型没有返回 JSON');
    return JSON.parse(s.slice(i, j + 1));
  }

  // 手机照片动辄几 MB：缩到长边 1600 像素、JPEG 再上传
  async function shrink(file) {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.85);
  }

  function create(base) {
    const info = { last: '' };              // 最近一次用的模型名，记进事件流
    async function call(prompt, opts, json) {
      const o = opts || {};
      const images = o.images && o.images.length ? await Promise.all(o.images.map(shrink)) : [];
      const r = await fetch(base + '/model', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ prompt, json, images, tier: o.modelTier === 'quick' ? 'quick' : 'default' }),
      });
      if (!r.ok) throw new Error('模型接口 ' + r.status);
      const data = await r.json();
      info.last = data.model || '';
      return data.text;
    }
    const sample = async (prompt, opts) => ({ text: await call(prompt, opts, false) });
    sample.json = async (prompt, opts) => parseJson(await call(prompt, opts, true));
    sample.limits = async () => ({ images: { mediaTypes: MEDIA, maxCount: 4 } });
    sample.info = info;
    return sample;
  }

  const api = { parseJson, create };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.LA = Object.assign(root.LA || {}, { model: api });
})(this);
