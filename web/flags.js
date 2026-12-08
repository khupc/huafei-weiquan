// 变量开关（2026-12 自主迭代）。本轮每个改动是一个「变量」，有自己的 id，默认开。
// 关掉一个变量 = 页面回到没有这个改动时的样子；否决后删掉对应模块和这里的一行即可无痕撤回。
// 登记表（是什么、为什么、涉及文件、怎么撤回）见仓库根目录 VARIABLES.md。
// 临时试关：网址后加 ?off=D1,P2 ；或在左侧菜单「变量开关」里勾选（存在本机 localStorage）。
(function (root) {
  const LIST = {
    D1: '最低工资：全国 31 省分档 + 各市市区所在档 + 7 省 11–12 月新标准',
    D2: '地级市：212 个城市的管辖分工和网上申请情况写进「怎么交」',
    D3: '四川全省提交路线：同成都，网上登记后到任一仲裁机构扫码确认',
    D4: '数据缺口提示：查到能网上申请但流程没核实时说清楚；社平工资待补时告诉用户去哪查',
    D5: '上一版最低工资：解除日在今年调整前的，按当时有效的标准算（17 个省，人社部 2025-10-01 表）',
    P1: '对话中途就给粗估：说完经过马上看到大概金额和算式，不用等问完',
    P2: '分享图：算完生成一张不含个人信息的结果图，方便转发（获客入口）',
    P3: '「怎么交」精简：市、区分工规则默认收起，先给结论',
    P4: '答案先行：分析页顶部一句话结论 + 金额 + 下一步，判断依据和更多分析默认收起',
    P5: '常见顾虑：问一问里加「会影响以后找工作吗」',
    P6: '默认勾选不卡人：你没说过、又算不出金额的请求不默认勾（原来会默认勾上「拖欠工资」，再因缺金额挡住下一步）',
    P7: '手机细节：「问一问」从浮动按钮挪到顶栏，不再挡内容；顶部按钮不折行；没解锁的步骤点了会说还差什么',
    P8: '申请书表单变短：民族、户口性质和公司的信用代码、联系人等选填项默认收起',
    P9: '还在职被欠薪：分析页提醒先书面写明欠薪理由解除再走，别口头辞职或写个人原因（会丢经济补偿）',
    P10: '问答兜底：模型用不了时，从常见问题里找最接近的现成回答原样给出，而不是只说「用不了」',
    P11: '搜索和分享简介：页面头部加标题和一句话简介（百度、QQ、微博展示用；不受开关控制，删 3 行即撤回）',
    T1: '国内可用：Vue、JSZip 改用仓库内文件，不走境外 CDN（改 index.html 两行，不受开关控制）',
    T2: 'AI 生成内容标识：导出的 Word 末尾一行提示 + 文件元数据隐式标识',
    T3: '模型公示位：页面底部预留所用模型和登记编号',
    T4: '手机适配：按手机真实宽度显示（原来缺 viewport，微信和手机浏览器里字会缩得很小）',
    T5: '国内首屏：不加载 Google 字体（境内常被拦，会卡住首屏），标题用系统宋体',
    T9: '首屏更轻：打包和导出 Word 用的 JSZip 第一次导出时才加载（首屏少约 28KB）',
  };
  let off = [];
  try { off = JSON.parse(root.localStorage && root.localStorage.getItem('la_flags_off') || '[]'); } catch (e) { off = []; }
  try {
    const q = root.location && new URLSearchParams(root.location.search).get('off');
    if (q) off = off.concat(q.split(',').map(s => s.trim()));
  } catch (e) { /* node */ }
  const flags = {
    LIST,
    on: id => !off.includes(id),
    off: () => off.slice(),
    set(id, value) {
      const s = new Set(off); value ? s.delete(id) : s.add(id); off = [...s];
      try { root.localStorage.setItem('la_flags_off', JSON.stringify(off)); } catch (e) { /* ignore */ }
    },
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = flags;
  else root.LA = Object.assign(root.LA || {}, { flags });
})(this);
