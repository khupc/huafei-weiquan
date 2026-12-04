// 事实清单与追问顺序（P1）。
// 选下一个问题由这里的规则决定；模型只负责从自由描述里抽取事实（见 web/llm.js）。
// 清单本身待律师校准（L-19）。
(function (root) {
  const R = typeof module !== 'undefined' && module.exports ? require('../rules/rules.js') : root.LA.rules;
  const SLOTS = {
    city: {
      label: '工作城市', type: 'city',
      ask: '你在哪个城市上班？',
      alt: '换个问法：公司在哪个城市，或者你平时在哪个城市上班？写到地级市就行，比如苏州、东莞。',
    },
    separation: {
      label: '离职方式', type: 'choice',
      ask: '公司是怎么让你走的？还是你现在仍在职？',
      alt: '换个问法：最后一天上班，是谁先提出不干了？公司说的，还是你自己说的？',
      options: [
        { label: '公司辞退/开除', value: 'company_terminated' },
        { label: '我自己辞职', value: 'resigned' },
        { label: '双方协商离职', value: 'mutual' },
        { label: '合同到期不续', value: 'contract_expired' },
        { label: '还在职', value: 'still_employed' },
      ],
    },
    start_date: {
      label: '入职日期', type: 'date',
      ask: '你是哪天开始在这家公司上班的？记不清具体哪天，写到月份也行。',
      alt: '换个问法：第一个月工资是哪个月发的？往前推一个月大概就是入职时间。',
    },
    end_date: {
      label: '离职日期', type: 'date', when: f => f.separation && f.separation !== 'still_employed',
      ask: '最后一天上班，或者被通知离开，是哪天？',
      alt: '换个问法：最后一次在工作群里说话或打卡，大概是哪天？',
    },
    monthly_wage: {
      label: '月工资（元）', type: 'number',
      ask: '离职前 12 个月，平均每月应发工资大概多少？奖金、提成、补贴都算进去，按扣社保个税之前的数。',
      alt: '换个问法：每月到你卡上或微信里大概多少钱？我们先按这个算，之后可以改。',
    },
    signed_contract: {
      label: '是否签书面劳动合同', type: 'choice',
      ask: '你和公司签过书面劳动合同吗？',
      alt: '换个问法：入职时有没有在一份写着工作岗位、工资、合同期限的纸上签过名？',
      options: [
        { label: '签了', value: 'yes' },
        { label: '一直没签', value: 'no' },
        { label: '入职很久后才补签', value: 'later' },
      ],
    },
    contract_signed_date: {
      label: '补签合同日期', type: 'date', when: f => f.signed_contract === 'later',
      ask: '后来补签合同是哪天？',
      alt: '大概是入职几个月后补签的？写个大概月份就行。',
    },
    termination_form: {
      label: '辞退方式', type: 'choice', when: f => f.separation === 'company_terminated',
      ask: '公司是用什么方式通知你走的？',
      alt: '换个问法：你手上有没有能看出「公司让你走」的东西，比如通知、聊天记录或录音？',
      options: [
        { label: '书面通知', value: 'written' },
        { label: '微信/短信消息', value: 'chat' },
        { label: '当面口头说', value: 'oral' },
      ],
    },
    termination_reason: {
      label: '公司给的理由', type: 'choice', when: f => f.separation === 'company_terminated',
      ask: '公司让你走的时候，说了什么理由吗？',
      alt: '换个问法：公司有没有说你犯了什么错、干不好，或者是公司裁员？',
      options: [
        { label: '没说理由', value: 'none' },
        { label: '说我违纪', value: 'misconduct' },
        { label: '说我不胜任', value: 'incompetence' },
        { label: '说是裁员/经营困难', value: 'layoff' },
        { label: '其他理由', value: 'other' },
      ],
    },
    mutual_initiator: {
      label: '协商离职是谁先提的', type: 'choice', when: f => f.separation === 'mutual',
      ask: '协商离职是谁先提出来的？',
      alt: '换个问法：是公司先找你谈让你走，还是你先说想走？',
      options: [
        { label: '公司先提的', value: 'company' },
        { label: '我先提的', value: 'employee' },
      ],
    },
    notice_30days: {
      label: '是否提前 30 天书面通知', type: 'choice', when: f => f.separation === 'company_terminated' && f.termination_reason === 'incompetence',
      ask: '公司是提前 30 天书面通知你要解除的吗？',
      alt: '换个问法：从公司书面告诉你要解除，到你最后一天上班，隔了有没有一个月？',
      options: [
        { label: '没有提前通知', value: 'no' },
        { label: '提前 30 天书面通知了', value: 'yes' },
      ],
    },
    signed_exit_doc: {
      label: '是否签过离职文件', type: 'choice', when: f => f.separation === 'company_terminated',
      ask: '离开时你有没有签过任何文件，比如离职协议、离职申请、交接单？',
      alt: '换个问法：最后几天公司有没有让你在什么纸上签字？',
      options: [
        { label: '没签过', value: 'no' },
        { label: '签了离职协议/申请', value: 'yes' },
      ],
    },
    hr_role: {
      label: '职务是否涉及人事或管理', type: 'choice', when: f => f.signed_contract === 'no' || f.signed_contract === 'later',
      ask: '你的工作是不是负责人事，或者是公司管理层？（比如负责给员工签合同）',
      alt: '换个问法：给新员工办入职、签合同是不是你的活？',
      options: [
        { label: '不是', value: 'no' },
        { label: '是', value: 'yes' },
      ],
    },
    refused_to_sign: {
      label: '公司是否书面通知签合同', type: 'choice', when: f => f.signed_contract === 'no' || f.signed_contract === 'later',
      ask: '公司有没有书面通知过你签合同，而你没签？',
      alt: '换个问法：公司有没有发过合同让你签，你当时没签？',
      options: [
        { label: '没有，公司从没提', value: 'no' },
        { label: '有，我没签', value: 'yes' },
      ],
    },
    labor_proof: {
      label: '能证明劳动关系的材料', type: 'choice',
      ask: '没签合同的话，你手上有什么能证明在这家公司上班？挑最有力的一样说就行。',
      alt: '换个问法：工资是谁转给你的？有没有工牌、打卡记录、工作群？',
      options: [
        { label: '有社保缴费记录', value: 'social' },
        { label: '有公司账户发的工资流水', value: 'payroll' },
        { label: '有工牌、工作证或考勤记录', value: 'badge' },
        { label: '只有工作群聊天', value: 'chat' },
        { label: '都没有', value: 'none' },
      ],
    },
    wages_owed: {
      label: '是否拖欠工资', type: 'choice',
      ask: '公司有没有欠你还没发的工资？',
      alt: '换个问法：最近几个月的工资都按时足额到账了吗？',
      options: [
        { label: '有欠', value: 'yes' },
        { label: '没有欠', value: 'no' },
      ],
    },
    wages_owed_amount: {
      label: '欠付工资合计（元）', type: 'number', when: f => f.wages_owed === 'yes',
      ask: '欠了几个月、每月少发多少？我来算合计。直接说总数也行。',
      alt: '比如「8月、9月没发」「7月欠8000，8月欠6000」「一共欠2万」都可以。',
    },
    // 用户按月说欠薪时记下的原始数据，合计由 derive() 用代码算，不在问答里单独问
    wages_owed_months: { label: '欠薪月数', type: 'number' },
    wages_owed_per_month: { label: '每月欠付（元）', type: 'number' },
    company_name: {
      label: '公司全称', type: 'text',
      ask: '公司全称是什么？可以对照营业执照、工资转账备注或社保记录。',
      alt: '不知道全称也没关系，先写你知道的名字，申请书那一步可以再查。',
    },
    // 公司开的价（离职协议/补偿方案）：不追问，用户说了就记下，测算页和法定金额并排对比
    company_offer: { label: '公司给的补偿方案（元）', type: 'number' },
  };

  const ORDER = ['city', 'separation', 'start_date', 'end_date', 'monthly_wage', 'signed_contract', 'contract_signed_date',
    'mutual_initiator', 'termination_form', 'termination_reason', 'notice_30days', 'signed_exit_doc', 'hr_role', 'refused_to_sign', 'labor_proof', 'wages_owed', 'wages_owed_amount', 'company_name'];

  // 不在问答里问、在测算页填的参数
  const PARAM_SLOTS = {
    monthly_overtime: { label: '月工资里每月加班费（选填）', type: 'number' },
    company_city: { label: '公司注册地城市', type: 'text' },
    district: { label: '工作地所在区县', type: 'text' },
    city_level: { label: '是否归市级仲裁委', type: 'text' },
    filing_date: { label: '预计申请仲裁日（算时效用，默认今天）', type: 'date' },
  };

  function isFilled(v) { return v !== undefined && v !== null && v !== ''; }

  function matches(cond, facts) {
    return !!cond && Object.entries(cond).some(([k, vals]) => vals.includes(facts[k]));
  }

  // 各请求模块、前置条件和通用事实合并去重后，现在还需要哪些事实；每个事实记下是哪些模块要的
  function neededSlots(facts) {
    const need = new Map();
    const add = (key, by) => { if (!need.has(key)) need.set(key, []); if (by) need.get(key).push(by); };
    R.CORE_FACTS.forEach(k => add(k));
    for (const def of Object.values(R.CLAIMS)) {
      if (!def.supported || !def.needs || matches(def.ruled_out_when, facts)) continue;
      def.needs.forEach(k => add(k, def.title));
    }
    for (const p of Object.values(R.PREREQUISITES)) {
      if (matches(p.applies_unless, facts)) continue;
      p.needs.forEach(k => add(k, p.title));
    }
    return ORDER.filter(k => need.has(k) && (!SLOTS[k].when || SLOTS[k].when(facts))).map(k => ({ key: k, usedBy: need.get(k) }));
  }

  // 只用来排查争议点的是非题（大多数人都答「没有」），合成一道多选题一次问完，少问几轮
  const RISK_GROUP = {
    signed_exit_doc: '离开时签过离职协议或离职申请',
    hr_role: '我负责人事，或者是公司管理层',
    refused_to_sign: '公司书面通知过签合同，我没签',
  };
  // 下一个要问的事实。uncertain 记录用户已答「不确定」的次数：1 次换问法，2 次跳过。
  function nextSlot(facts, uncertain = {}) {
    const open = neededSlots(facts).filter(({ key }) => !isFilled(facts[key]) && (uncertain[key] || 0) < 2);
    if (!open.length) return null;
    const { key, usedBy } = open[0];
    if (RISK_GROUP[key]) {
      const group = open.filter(s => RISK_GROUP[s.key]);
      if (group.length > 1) {
        const keys = group.map(s => s.key);
        return { key: 'risk_check', keys, type: 'multi', label: '可能的争议点',
          ask: '下面这些情况有没有？有的点一下，可以多选；都没有就直接点「都没有」。',
          alt: '换个问法：下面哪一条和你的情况一样？都不一样就点「都没有」。',
          options: keys.map(k => ({ label: RISK_GROUP[k], value: k })),
          usedBy: [...new Set(group.flatMap(s => s.usedBy))], useAlt: keys.some(k => (uncertain[k] || 0) === 1) };
      }
    }
    return { key, ...SLOTS[key], usedBy: [...new Set(usedBy)], useAlt: (uncertain[key] || 0) === 1 };
  }

  function progress(facts) {
    const active = neededSlots(facts);
    return { done: active.filter(s => isFilled(facts[s.key])).length, total: active.length };
  }

  // ---- 没有模型时的关键词抽取（兜底） ----
  function pad(n) { return String(n).padStart(2, '0'); }
  function iso(y, m, d) { return `${y}-${pad(m)}-${pad(d || 1)}`; }
  function addMonths(isoDate, months) {
    const d = new Date(isoDate + 'T00:00:00Z');
    d.setUTCMonth(d.getUTCMonth() + months);
    return d.toISOString().slice(0, 10);
  }
  function cnNum(s) {
    if (/^\d+$/.test(s)) return +s;
    const map = { 零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10, 半: 0.5 };
    if (s === '十') return 10;
    if (s.length === 2 && s[0] === '十') return 10 + map[s[1]];
    if (s.length === 2 && s[1] === '十') return map[s[0]] * 10;
    if (s.length === 3 && s[1] === '十') return map[s[0]] * 10 + map[s[2]];
    return map[s] != null ? map[s] : NaN;
  }

  // 口语金额：「8000」「2万4」「2.4万」「两万四」「七千五」「8k」→ 元
  const AMT = '(?:\\d+(?:\\.\\d+)?(?:万|千|k|K)?[一二两三四五六七八九\\d]?|[一二两三四五六七八九十]+(?:万|千)[一二两三四五六七八九]?)';
  function money(s) {
    s = String(s).replace(/[元块,，]/g, '');
    const d = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
    const num = x => /^\d/.test(x) ? parseFloat(x) : x === '十' ? 10 : x.length === 2 && x[0] === '十' ? 10 + d[x[1]] : x.length === 2 && x[1] === '十' ? d[x[0]] * 10 : d[x];
    const m = s.match(/^(\d+(?:\.\d+)?|[一二两三四五六七八九十]+)(万|千|k|K)?([一二两三四五六七八九\d])?/);
    if (!m) return NaN;
    const unit = m[2] === '万' ? 10000 : m[2] ? 1000 : 1;
    const tail = m[3] && m[2] ? (/\d/.test(m[3]) ? +m[3] : d[m[3]]) * unit / 10 : 0;
    return num(m[1]) * unit + tail;
  }

  function keywordExtract(text, today) {
    let t = text.replace(/\s+/g, '');
    const out = {};
    const issues = [];
    const N = '(\\d+|[一二两三四五六七八九十半]+)';

    // 月工资：只看没提到欠薪的分句，避免把「欠我工资2万4」当成月薪
    const payClauses = t.split(/[。，,；;！!？?]/).filter(c => !/欠|拖|没发|没给|少发/.test(c)).join('，');
    const wage = payClauses.match(new RegExp('(?:月薪|工资|月工资|每月|一个月)[^\\d一二两三四五六七八九]{0,4}' + AMT));
    if (wage) out.monthly_wage = money(wage[0].replace(/^(?:月薪|工资|月工资|每月|一个月)[^\d一二两三四五六七八九]{0,4}/, ''));

    // 公司开价：「公司/老板/HR…给/出/开…5万」且同一句里提到补偿、赔偿、协议或方案
    for (const clause of t.split(/[。，,；;！!？?]/)) {
      if (!/补偿|赔偿|协议|方案/.test(clause) || /我(想|要)/.test(clause)) continue;
      const m = clause.match(/(?:公司|老板|HR|hr|人事|领导)[^\d]{0,10}?(?:给|出|开|赔|补)[^\d]{0,8}?(\d+(?:\.\d+)?)(万|千)?/);
      if (m) { out.company_offer = parseFloat(m[1]) * (m[2] === '万' ? 10000 : m[2] === '千' ? 1000 : 1); break; }
    }

    if (/辞退|开除|炒了|别来了|不用来了|解雇|被裁|让我走|劝退|被辞职|赶走|不要我了/.test(t)) out.separation = 'company_terminated';
    else if (/我辞职|自己辞职|主动离职|提了离职|被迫辞职|辞职了|辞了职|为由辞职|提出辞职/.test(t)) out.separation = 'resigned';
    else if (/协商离职|协商一致/.test(t)) out.separation = 'mutual';
    else if (/还在职|仍在职|现在还在/.test(t)) out.separation = 'still_employed';

    if (out.separation === 'company_terminated') {
      if (/口头|当面|电话/.test(t)) out.termination_form = 'oral';
      else if (/微信|短信|消息/.test(t) && /通知|说/.test(t)) out.termination_form = 'chat';
      else if (/书面|通知书|解除通知/.test(t)) out.termination_form = 'written';
      if (/没.{0,4}理由|无理由|没说为什么|没说为啥|没说原因|也没说为/.test(t)) out.termination_reason = 'none';
      else if (/违纪|违反.*制度/.test(t)) out.termination_reason = 'misconduct';
      else if (/不胜任|业绩不达标/.test(t)) out.termination_reason = 'incompetence';
      else if (/裁员|经营困难/.test(t)) out.termination_reason = 'layoff';
    }

    if (/没签.{0,3}合同|没有.{0,2}合同|未签.{0,3}合同|没订.{0,3}合同|合同[^，。]{0,3}没签/.test(t)) out.signed_contract = 'no';
    else if (/补签/.test(t)) out.signed_contract = 'later';
    else if (/签了.{0,3}合同|签过.{0,3}合同|有劳动合同/.test(t)) out.signed_contract = 'yes';

    if (/欠.{0,8}(?:工资|钱|\d|[一二两三四五六七八九十]+[万千])|拖欠|欠薪|工资[^，。]{0,4}没(?:发|给)|没(?:发|给)[^，。]{0,3}工资|月[的份]?(?:工资)?(?:都|还)?没发/.test(t)) {
      out.wages_owed = 'yes';
      const cn = { 一: 1, 两: 2, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
      // 先找挨着「欠」「没发」的月数，避免把「工资 7000 一个月」当成欠了一个月
      const months = t.match(/(?:欠|拖|没发)[^，。\d]{0,4}(\d+|[一两二三四五六七八九十])\s*个月/) || t.match(/(\d+|[一两二三四五六七八九十])\s*个月[^，。]{0,4}(?:工资)?(?:没发|没给|欠)/) || t.match(/(\d+|[一两二三四五六七八九十])\s*个月/);
      if (months && /欠|没发|拖/.test(t)) out.wages_owed_months = cn[months[1]] || +months[1];
      const per = t.match(new RegExp('每(?:个)?月[^\\d一二两三四五六七八九]{0,6}' + AMT));
      if (per && out.wages_owed_months) out.wages_owed_per_month = money(per[0].replace(/^每(?:个)?月[^\d一二两三四五六七八九]{0,6}/, ''));
      // 逐月说的欠薪：「7月工资欠了8000，8月欠了6000」→ 明细，合计由 derive 加
      const owedClauses = t.split(/[。，,；;！!？?]/).filter(c => /欠|拖|没发|没给/.test(c)).map(c => c.replace(/\d{4}年/g, ''));
      const detail = [];
      for (const c of owedClauses) {
        const m = c.match(new RegExp('(\\d{1,2})月(?:份)?[^，\\d一二两三四五六七八九]{0,6}?(' + AMT + ')(?!\\s*个?月)'));
        if (m && +m[1] >= 1 && +m[1] <= 12 && money(m[2]) >= 100) detail.push({ month: m[1], amount: money(m[2]) });
      }
      if (detail.length) { out.wages_owed_detail = detail; delete out.wages_owed_months; delete out.wages_owed_per_month; }
      // 点名哪几个月没发：「9月和10月的没发」「8月到10月工资没发」→ 月数，金额由 derive 按月工资算
      if (!out.wages_owed_months && !detail.length) {
        for (const c of owedClauses) {
          const range = c.match(/(\d{1,2})月(?:份)?(?:到|至|-|~)(\d{1,2})月/);
          if (range) { const n = (+range[2] - +range[1] + 12) % 12 + 1; if (n <= 12) out.wages_owed_months = n; break; }
          const ms = [...c.matchAll(/(?<![年\d])(\d{1,2})月(?!\d)/g)].map(m => +m[1]).filter(m => m >= 1 && m <= 12);
          if (ms.length) { out.wages_owed_months = new Set(ms).size; break; }
        }
      }
      // 欠薪总数：欠薪分句里不跟「个月」、前面不是「每月」的金额
      for (const c of detail.length ? [] : owedClauses) {
        const m = c.replace(/每(?:个)?月[^，]*/, '').replace(/\d{1,2}月(?:份)?/g, '').match(new RegExp(AMT + '(?!\\s*个?月)(?:元|块)?'));
        if (m && /\d|[千万]/.test(m[0])) { const v = money(m[0]); if (v >= 100) { out.wages_owed_amount = v; break; } }
      }
    }

    // 日期
    // 入职日期：紧挨着「入职、开始上班」的日期，没有就取第一个；补签日期：紧挨着「补签」的；离职日期：剩下的最后一个
    // 「去年3月」「今年2月」换成具体年份再找日期
    const yNow = +(today || new Date().toISOString()).slice(0, 4);
    t = t.replace(/(前年|去年|今年)(\d{1,2})月/g, (m, w, mo) => `${yNow - { 前年: 2, 去年: 1, 今年: 0 }[w]}年${mo}月`);
    const found = [...t.matchAll(/(\d{4})[年\-./](\d{1,2})(?:[月\-./](\d{1,2})日?)?/g)].map(m => ({ date: iso(+m[1], +m[2], m[3] ? +m[3] : 1), after: t.slice(m.index + m[0].length, m.index + m[0].length + 10) }));
    const startHit = found.find(x => /^[^，。]{0,4}(入职|开始|进厂|进公司|上班|来的)/.test(x.after));
    const signHit = found.find(x => /^[^，。]{0,6}补签/.test(x.after));
    const startD = startHit || (found.length ? found[0] : null);
    if (startD && (startHit || /入职/.test(t) || found.length >= 2)) out.start_date = startD.date;
    if (signHit && signHit !== startD) out.contract_signed_date = signHit.date;
    const rest = found.filter(x => x !== startD && x !== signHit && !/^[^，。]{0,2}(工资|的工资)/.test(x.after));
    if (startD && rest.length) out.end_date = rest[rest.length - 1].date;

    const ref = today || new Date().toISOString().slice(0, 10);
    if (!out.end_date && out.separation && out.separation !== 'still_employed') {
      if (/上个月|上月/.test(t)) out.end_date = addMonths(ref, -1).slice(0, 8) + '01';
      else if (/今天|昨天|这周|本周|刚刚/.test(t)) out.end_date = ref;
    }
    const dur = t.match(new RegExp(`(?:做了|干了|工作了|上了)${N}年(?:${N}个?月)?`)) || t.match(new RegExp(`(?:做了|干了|工作了)${N}个月`));
    if (dur && !out.start_date) {
      const isYear = dur[0].includes('年');
      const months = isYear ? Math.round(cnNum(dur[1]) * 12 + (dur[2] ? cnNum(dur[2]) : 0)) : cnNum(dur[1]);
      const end = out.end_date || ref;
      if (!isNaN(months)) out.start_date = addMonths(end, -months);
    }

    const ot = t.match(/(?:其中|里面|含|包括)[^\d，。]{0,6}(\d+(?:\.\d+)?)[^，。\d]{0,4}加班费/) || t.match(/加班费(?:每月|一个月|大概|有|是)*(\d+(?:\.\d+)?)/);
    if (ot && out.monthly_wage && +ot[1] < out.monthly_wage) out.monthly_overtime = +ot[1];
    if (/加班/.test(t) && !out.monthly_overtime) issues.push('overtime');
    if (/年假/.test(t)) issues.push('annual_leave');
    // 社保：说没交才算一个问题；说交了的，是证明劳动关系的材料
    if (/(没|没有|未|不|少|断)(给我)?(交|缴|买)(过)?(社保|五险)|(社保|五险)[^，。]{0,4}(没|没有|未|不)(交|缴|买)|没有?(社保|五险)/.test(t)) issues.push('social_insurance');
    else if (/(有|交了|缴了|交过|买了)(社保|五险)|(有|给|帮)(我)?(交|缴|买)(了)?(社保|五险)|(社保|五险)[^，。]{0,3}(有交|交了|有缴|一直交)/.test(t)) out.labor_proof = 'social';
    if (/受伤|工伤|摔伤|砸伤|骨折|职业病/.test(t)) issues.push('work_injury');
    if (/外卖|骑手|网约车|跑腿|平台派单|平台接单|外包/.test(t)) issues.push('platform_work');
    if (/劳务派遣|派遣/.test(t)) issues.push('dispatch');
    if (/挂靠|包工头|转包|分包/.test(t)) issues.push('subcontract');
    if (issues.length) out.other_issues = issues;

    const company = t.match(/([一-龥]{2,30}(?:有限责任公司|股份有限公司|有限公司|集团))/);
    if (company) out.company_name = company[1];
    return out;
  }

  // 由已知事实推出的值（纯代码）：按月说的欠薪算出合计。返回要补进去的字段
  function derive(f) {
    const out = {};
    if (Array.isArray(f.wages_owed_detail) && f.wages_owed_detail.length && !f.wages_owed_amount) {
      const sum = f.wages_owed_detail.reduce((s, m) => s + (+m.amount > 0 ? +m.amount : 0), 0);
      if (sum > 0) out.wages_owed_amount = Math.round(sum * 100) / 100;
    }
    if (+f.wages_owed_months > 0 && !f.wages_owed_amount && !out.wages_owed_amount) {
      const per = +f.wages_owed_per_month > 0 ? +f.wages_owed_per_month : +f.monthly_wage > 0 ? +f.monthly_wage : 0;
      if (per) out.wages_owed_amount = Math.round(+f.wages_owed_months * per * 100) / 100;
    }
    if ((out.wages_owed_amount || f.wages_owed_amount || +f.wages_owed_months > 0) && f.wages_owed !== 'yes') out.wages_owed = 'yes';
    return out;
  }
  // derive 算出的欠薪合计是怎么来的，给用户核对用
  function owedHow(f) {
    const y = n => (+n).toLocaleString('zh-CN', { maximumFractionDigits: 2 });
    const d = Array.isArray(f.wages_owed_detail) ? f.wages_owed_detail.filter(m => +m.amount > 0) : [];
    if (d.length) {
      const sum = d.reduce((s, m) => s + +m.amount, 0);
      return d.map(m => `${String(m.month || '').replace(/^\d{4}-0?/, '').replace(/^0/, '')}${m.month ? '月 ' : ''}${y(m.amount)}`).join(' + ') + ` = ${y(sum)} 元`;
    }
    if (+f.wages_owed_months > 0) {
      const own = +f.wages_owed_per_month > 0, per = own ? +f.wages_owed_per_month : +f.monthly_wage;
      if (per > 0) return `${f.wages_owed_months} 个月 × 每月 ${y(per)} 元 = ${y(Math.round(f.wages_owed_months * per * 100) / 100)} 元` + (own ? '' : '（按月工资全额没发算）');
    }
    return null;
  }

  const SLOT_SCHEMA = `city: 工作所在城市，写地级市名（如 苏州、深圳），不带「市」
separation: company_terminated|resigned|mutual|contract_expired|still_employed
start_date / end_date / contract_signed_date: YYYY-MM-DD（只知道月份就写该月 01 日）
monthly_wage / wages_owed_amount: 数字（元）；wages_owed_amount 只在用户直接说了欠薪总数时输出
wages_owed_months / wages_owed_per_month: 用户按月说欠薪时（如「欠了 3 个月，每月 9000」）分别输出月数和每月金额，不要自己相乘；只说了哪几个月没发（如「9月10月没发」）就输出月数
monthly_overtime: 数字（元），用户说月工资里每月有多少是加班费时输出
wages_owed_detail: 用户逐月说了欠多少时输出数组 [{"month":"YYYY-MM","amount":数字}]，不要自己加总
signed_contract: yes|no|later（later=入职很久后补签）
termination_form: written|chat|oral
termination_reason: none|misconduct|incompetence|layoff|other
wages_owed: yes|no
signed_exit_doc: yes|no（离开时是否签过离职协议/申请等文件）
hr_role: yes|no（职务是否负责人事或属于管理层）
refused_to_sign: yes|no（公司是否书面通知签合同而本人没签）
company_name: 字符串
labor_proof: social|payroll|badge|chat|none（没签合同时，能证明劳动关系的最有力材料：社保记录 / 单位账户发的工资流水 / 工牌工作证或考勤 / 只有工作群聊天 / 都没有）
applicant_name / applicant_gender(男|女) / applicant_phone / applicant_id_no / applicant_address: 劳动者本人的姓名、性别、电话、身份证号、住址（用户说了才输出）
company_address / legal_rep: 公司地址、法定代表人姓名（用户说了才输出）
company_offer: 公司提出给劳动者的补偿或赔偿总金额（数字，元）；只在用户说了公司开的价时输出，用户自己想要的金额不算
user_claims: 数组，用户自己已经得出的主张（比如问过别的 AI 或律师），每项 {"claim": illegal_termination（违法解除赔偿金/2N）|economic_compensation（经济补偿/N）|notice_pay（代通知金/N+1 里的 1）|double_wage（未签合同二倍工资）|unpaid_wages（拖欠工资）|reinstatement（恢复劳动关系）, "amount": 用户自己说的金额数字或 null}；用户没提自己的主张就不输出
other_issues: 数组，可含 overtime|annual_leave|social_insurance|work_injury（受伤、工伤、职业病）|platform_work（外卖骑手、网约车等平台接单，或外包）|dispatch（劳务派遣）|subcontract（挂靠、包工头、违法转包分包）`;

  // 抽取提示词（页面和测试题集跑分共用，改这里两边一起变）
  function extractPrompt(text, facts, today, currentSlot, evidenceOptions) {
    return `你是劳动争议咨询助手，只做一件事：从劳动者的话里抽取事实，输出 JSON。
今天是 ${today}。相对时间（上个月、去年）换算成具体日期。
只输出用户明确说了或能直接推出的字段，没提到的不要输出，不要猜。不要给法律结论，不要算金额。
${currentSlot ? `刚才问用户的问题是：「${currentSlot.ask}」（对应字段 ${currentSlot.keys ? currentSlot.keys.join('、') + '；用户说都没有就全部输出 no' : currentSlot.key}）。\n` : ''}已知事实：${JSON.stringify(facts || {})}
字段与取值：
${SLOT_SCHEMA}
${evidenceOptions ? `另外输出 evidence：用户说自己手上有的证据，只能从这个清单里选：${evidenceOptions.join('、')}\n输出格式：{"facts": {...}, "evidence": [...]}` : '输出格式：{"facts": {...}}'}

用户说：${text}`;
  }

  const api = { RISK_GROUP, SLOT_SCHEMA, extractPrompt, derive, owedHow, SLOTS, PARAM_SLOTS, ORDER, neededSlots, nextSlot, progress, keywordExtract, addMonths, isFilled };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.LA = Object.assign(root.LA || {}, { facts: api });
})(this);
