// 变量开关（2026-12 自主迭代）。本轮每个改动是一个「变量」，有自己的 id，默认开。
// 关掉一个变量 = 页面回到没有这个改动时的样子；否决后删掉对应模块和这里的一行即可无痕撤回。
// 登记表（是什么、为什么、涉及文件、怎么撤回）见仓库根目录 VARIABLES.md。
// 临时试关：网址后加 ?off=D1,P2 ；或在左侧菜单「变量开关」里勾选（存在本机 localStorage）。
(function (root) {
  const LIST = {
    D1: '最低工资：全国 31 省分档 + 各市市区所在档 + 7 省 11–12 月新标准',
    D2: '地级市：322 个城市的管辖分工和网上申请情况写进「怎么交」',
    D3: '四川全省提交路线：同成都，网上登记后到任一仲裁机构扫码确认',
    D4: '数据缺口提示：没核实的数据直接告诉用户去哪查',
    P1: '首页先算一算：打开就能先看「大概能拿多少」，不用先讲完整经过',
    P2: '分享卡片：算完可以生成一张不含个人信息的结果图转发',
    P3: '「怎么交」页精简：只显示本城市的一条路线，其他方式收起',
    P4: '答案先行：分析页顶部一句话结论 + 三个数字，细节默认收起',
    P5: '进度条：顶部显示 7 步走到哪一步、下一步做什么',
    T1: '国内可用：Vue、JSZip 不再走境外 CDN，改用仓库内文件',
    T2: '模型降级链：后端百炼 → 页面内模型 → 关键词，一处切换',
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
