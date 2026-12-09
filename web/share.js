// 变量 P2：结果分享图。算完后生成一张不含任何个人信息的图（城市、各项请求名称和金额、分档、规则版本），
// 用户自己决定发不发：小红书/朋友圈的「我算出来公司要赔我多少」是这个品类最常见的传播内容，图上带产品名就是获客入口。
// 只读取代码算出的金额，不读姓名、公司、电话、身份证；关掉 P2 或删掉本文件，分析页就不出现「生成分享图」按钮。
(function (root) {
  const W = 750, PAD = 56;
  const yuan = n => Math.round(n).toLocaleString('zh-CN');

  function lines(ctx, text, maxW) {
    const out = []; let cur = '';
    for (const ch of String(text)) { if (ctx.measureText(cur + ch).width > maxW) { out.push(cur); cur = ch; } else cur += ch; }
    if (cur) out.push(cur);
    return out;
  }

  // data: { city, total, split: [[档, 金额]], items: [[名称, 金额或说明]], version, url }
  function draw(data) {
    const items = data.items || [];
    const H = 520 + items.length * 64 + 220;
    const c = root.document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d');
    const font = (px, w) => `${w || 400} ${px}px "PingFang SC","Noto Sans CJK SC","Microsoft YaHei",sans-serif`;
    g.fillStyle = '#f4f2ee'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#ffffff'; g.fillRect(28, 28, W - 56, H - 56);
    let y = 110;
    g.fillStyle = '#1f5c4f'; g.font = font(30, 600); g.fillText('我按法定公式算了一下', PAD, y);
    y += 56; g.fillStyle = '#555'; g.font = font(26); g.fillText(`${data.city || ''} · 劳动仲裁可主张金额`, PAD, y);
    y += 110; g.fillStyle = '#1b1b1b'; g.font = font(88, 700); g.fillText(yuan(data.total), PAD, y);
    const tw = g.measureText(yuan(data.total)).width; g.font = font(34, 500); g.fillText(' 元', PAD + tw, y);
    y += 56; g.fillStyle = '#777'; g.font = font(24);
    g.fillText((data.split || []).map(([k, v]) => `${k} ${yuan(v)}`).join('  ·  '), PAD, y);
    y += 40; g.strokeStyle = '#e5e1da'; g.beginPath(); g.moveTo(PAD, y); g.lineTo(W - PAD, y); g.stroke();
    y += 30;
    for (const [name, amt] of items) {
      y += 44; g.fillStyle = '#333'; g.font = font(28); g.fillText(name, PAD, y);
      const t = typeof amt === 'number' ? yuan(amt) + ' 元' : String(amt);
      g.font = font(28, 600); g.fillText(t, W - PAD - g.measureText(t).width, y);
      y += 20;
    }
    y += 60; g.fillStyle = '#999'; g.font = font(22);
    for (const l of lines(g, '金额由程序按法律规定的公式计算，是可主张的数，不等于最终拿到的。图里没有任何个人信息。', W - PAD * 2)) { g.fillText(l, PAD, y); y += 34; }
    y += 20; g.fillStyle = '#1f5c4f'; g.font = font(26, 600); g.fillText('劳动仲裁助手（测试版）', PAD, y);
    if (data.url) { g.fillStyle = '#777'; g.font = font(20); g.fillText(data.url, PAD, y + 36); }
    g.fillStyle = '#bbb'; g.font = font(18); g.textAlign = 'right'; g.fillText('规则版本 ' + (data.version || ''), W - PAD, H - 50); g.textAlign = 'left';
    return c;
  }

  function toBlob(canvas) { return new Promise(r => canvas.toBlob(r, 'image/png')); }

  const api = { draw, toBlob };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.LA = Object.assign(root.LA || {}, { share: api });
})(this);
