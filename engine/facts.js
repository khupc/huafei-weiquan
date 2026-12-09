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
      ask: '你现在和公司是什么情况？请选一项。',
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
      ask: '你哪天开始在这家公司上班？记不清具体日期，写到月份也可以。',
      alt: '换个问法：第一个月工资是哪个月发的？往前推一个月大概就是入职时间。',
    },
    end_date: {
      label: '离职日期', type: 'date', when: f => f.separation && f.separation !== 'still_employed',
      ask: '你最后一天上班是哪天？',
      alt: '换个问法：最后一次在工作群里说话或打卡，大概是哪天？',
    },
    monthly_wage: {
      label: '月工资（元）', type: 'number',
      ask: '离职前 12 个月，你平均每月的税前工资是多少元？奖金、提成、补贴都算在内。',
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
      ask: '公司用什么方式通知你离开？',
      alt: '换个问法：你手上有没有能看出「公司让你走」的东西，比如通知、聊天记录或录音？',
      options: [
        { label: '书面通知', value: 'written' },
        { label: '微信/短信消息', value: 'chat' },
        { label: '当面口头说', value: 'oral' },
      ],
    },
    termination_reason: {
      label: '公司给的理由', type: 'choice', when: f => f.separation === 'company_terminated',
      ask: '公司让你离开时，给的理由是什么？',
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
      ask: '公司有没有提前 30 天书面通知你解除合同？',
      alt: '换个问法：从公司书面告诉你要解除，到你最后一天上班，隔了有没有一个月？',
      options: [
        { label: '没有提前通知', value: 'no' },
        { label: '提前 30 天书面通知了', value: 'yes' },
      ],
    },
    signed_exit_doc: {
      label: '是否签过离职文件', type: 'choice', when: f => f.separation === 'company_terminated',
      ask: '离开时，你签过离职协议、离职申请或交接单吗？',
      alt: '换个问法：最后几天公司有没有让你在什么纸上签字？',
      options: [
        { label: '没签过', value: 'no' },
        { label: '签了离职协议/申请', value: 'yes' },
      ],
    },
    hr_role: {
      label: '职务是否涉及人事或管理', type: 'choice', when: f => f.signed_contract === 'no' || f.signed_contract === 'later',
      ask: '你的工作是负责人事，或者属于公司管理层吗？',
      alt: '换个问法：给新员工办入职、签合同是不是你的活？',
      options: [
        { label: '不是', value: 'no' },
        { label: '是', value: 'yes' },
      ],
    },
    refused_to_sign: {
      label: '公司是否书面通知签合同', type: 'choice', when: f => f.signed_contract === 'no' || f.signed_contract === 'later',
      ask: '公司是否书面通知过你签合同，而你没有签？',
      alt: '换个问法：公司有没有发过合同让你签，你当时没签？',
      options: [
        { label: '没有，公司从没提', value: 'no' },
        { label: '有，我没签', value: 'yes' },
      ],
    },
    labor_proof: {
      label: '能证明劳动关系的材料', type: 'choice',
      ask: '你手上有哪种材料能证明你在这家公司上班？请选最有力的一项。',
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
      ask: '公司一共欠你多少元工资？',
      alt: '换个问法：欠了几个月？每月大概少发多少？我们帮你乘一下。',
    },
    // 用户按月说欠薪时记下的原始数据，合计由 derive() 用代码算，不在问答里单独问
    wages_owed_months: { label: '欠薪月数', type: 'number' },
    wages_owed_per_month: { label: '每月欠付（元）', type: 'number' },
    company_name: {
      label: '公司全称', type: 'text',
      ask: '公司的全称是什么？可以看营业执照、工资转账备注或社保记录。',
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
  // 下一个要问的事实。uncertain 记录用户已答「不确定」的次数：页面上点「不确定」直接记 2 次，即跳过；1 次换问法只在没读懂回答时用。
  function nextSlot(facts, uncertain = {}) {
    const open = neededSlots(facts).filter(({ key }) => !isFilled(facts[key]) && (uncertain[key] || 0) < 2);
    if (!open.length) return null;
    const { key, usedBy } = open[0];
    if (RISK_GROUP[key]) {
      const group = open.filter(s => RISK_GROUP[s.key]);
      if (group.length > 1) {
        const keys = group.map(s => s.key);
        return { key: 'risk_check', keys, type: 'multi', label: '可能的争议点',
          ask: '下面几种情况，符合的请点选（可多选），再点「确定」。都不符合，直接点「都不符合」。',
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
  function addDays(isoDate, days) {
    const d = new Date(isoDate + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
  }
  // 「两万五千」「两万五」「三千五」「一万二千三百」→ 数字（同属 P38）
  function cnMoney(s) {
    const D = { 零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
    const small = x => { let total = 0, cur = 0, last = 0; for (const ch of x) { if (ch in D) cur = D[ch]; else if (ch === '十') { total += (cur || 1) * 10; cur = 0; last = 10; } else if (ch === '百') { total += cur * 100; cur = 0; last = 100; } else if (ch === '千') { total += cur * 1000; cur = 0; last = 1000; } } return total + (cur && last >= 100 ? cur * last / 10 : cur); };
    if (!s.includes('万')) return small(s);
    const [a, b] = s.split('万');
    return small(a) * 10000 + (b && b.length === 1 && b in D ? D[b] * 1000 : small(b || ''));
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

  function keywordExtract(text, today) {
    // 第 152 轮：汉字之间的空格、顿号当作分句（「老板说明天别来了 我怀孕了」原来连成一句，后半句被前面的「老板」挡掉）
    let t = (!(root.LA && root.LA.flags) || root.LA.flags.on('P31') ? String(text).replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).replace(/[！!]+/g, '。').replace(/(\d)((?:19|20)\d{2}年)/g, '$1，$2').replace(/([\u4e00-\u9fa5])\s+(?=[\u4e00-\u9fa5])/g, '$1，').replace(/(\d)\s+(?=\d)/g, '$1，').replace(/([了的职司厂班干活作退开走辞吧呢啊过签发休保费假由知书孕岗场店])\s+(?=\d)/g, '$1，').replace(/(?<!\d),|,(?!\d)/g, '，').replace(/([\dkKwW])\s+(?=[\u4e00-\u9fa5])(?!元|块|万|千|年(?!假)|月(?!薪)|日|号|个|岁|天|多|左右|周)/g, '$1，').replace(/、(?=[^、，。]{4,})/g, '，') : text).replace(/\s+/g, '');
    // 同属 P31（第 169 轮）：没标点时问句结尾当分句（「如果公司不给钱怎么办上周一被开了」原来「如果」把后面的辞退挡掉）
    if (!(root.LA && root.LA.flags) || root.LA.flags.on('P31')) t = t.replace(/(怎么办|吗|呢|多久|多少钱|什么材料|反过来告[我他她]|请律师)(?=[\u4e00-\u9fa5\d])/g, '$1，');
    // 同属 P28（第 163 轮）：替家人朋友问的（「帮我老公问一下，他被辞退了」），说的那个人就是劳动者：把「他/她」「我老公」换成「我」再认，不当第三人排除
    if (!(root.LA && root.LA.flags) || root.LA.flags.on('P28')) {
      const REL = '老公|老婆|老爸|老妈|丈夫|妻子|爱人|媳妇|对象|男朋友|女朋友|妈妈|妈|爸爸|爸|母亲|父亲|儿子|女儿|孩子|哥哥|哥|姐姐|姐|弟弟|弟|妹妹|妹|朋友|同事|亲戚|家人|表[哥姐弟妹]|堂[哥姐弟妹]|舅舅|叔叔|阿姨|姑姑|小姨';
      const px = t.match(new RegExp('(?:帮|替|代)(?:我的?|我家)?(' + REL + ')(?:[^，。？?]{0,4})(?:问|咨询|打听|看看|查查)'));
      // 第 208 轮：没说「帮…问」，开头直接讲家人（「我妈在一家工厂做清洁工…工厂说她年纪大了不要她了」），后面又用「她/他」指这个人、自己没出场的，也按代问
      const px2 = !px && t.match(new RegExp('^(?:就是|那个|嗯|你好|您好|请问)?[，,\\s]*(?:我的?|我家)(' + REL.replace('|朋友|同事|亲戚|家人', '') + ')[他她]?(?:今年[^，。]{0,4})?(?:在|是|给|干了|做了|上班)'));
      if (px2 && /[他她]/.test(t.slice(px2[0].length)) && !/(?<![他她帮替])我(?:被|也被|在[^，。]{0,6}(?:公司|厂|店|单位)|是[^，。]{0,4}员工|入职|的工资|月薪|辞职)/.test(t.slice(px2[0].length))) t = t.replace(new RegExp('(?<![他她])(?:我的?|我家)?' + px2[1] + '(?![们])', 'g'), '我').replace(/[他她](?=们)/g, '我').replace(/[他她]/g, '我');
      if (px) t = t.replace(px[0], '').replace(new RegExp('(?<![他她])(?:我的?|我家)?' + px[1] + '(?![们])', 'g'), '我').replace(/[他她](?=们)/g, '我').replace(/[他她]/g, '我').replace(/^[，,\s]*(?:一下|的)?[，,。]*/, '');
    }
    const origT = t;
    const p31 = !(root.LA && root.LA.flags) || root.LA.flags.on('P31');   // 变量 P31：常见口语说法（被开了、两年半、22年10月、进的公司）；合同到期不续不认，原因见 P16 注释
    const out = {};
    const issues = [];
    const N = '(\\d+|[一二两三四五六七八九十半]+)';

    const p32 = !(root.LA && root.LA.flags) || root.LA.flags.on('P32');   // 变量 P32：工资口径（税前优先、底薪加提成取合计、年薪、月入）
    // 同属 P32（第 151 轮）：全角数字「８０００」、千分位「8,000」、「8千5」先规整（原来都认不出或少算）
    if (p32) t = t.replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).replace(/\d{1,3}(?:,\d{3})+(?!\d)/g, m => m.replace(/,/g, '')).replace(/(^|[^\d.])(\d)(千|k|K)(\d)(?![\d万千])/g, (m, pre, a, u, b) => `${pre}${a}${b}00`);
    // 第 162 轮：「期望下份工作月薪两万」只去掉这一小段（没标点时原来整段话都被丢掉，月薪认不出）
    // 同属 P32（第 175 轮）：「工资3到4千」「3-4千」「3、4千」范围取小的那个（和「七八千」一样）
    if (p32) t = t.replace(/(\d)\s*(?:到|至|-|~|～|、)\s*\d(千|万|k|K|w|W)/g, '$1$2');
    const tw = p32 ? (p31 ? t.replace(/(?<![一二两三四五六七八九十\d])万把(?=块|元|钱|，|。|$)/g, '一万') : t).replace(/(期望|希望|想要|要求|打算找)[^，。]{0,10}?(月薪|工资|薪资|待遇)[^，。\d一二两三四五六七八九十]{0,3}(\d+(\.\d+)?[万千kKwW]?|[一二两三四五六七八九十]+[万千](?:[一二三四五六七八九](?![个点次]))?)/g, '，').split(/[，,；;。]/).filter(c => !/期望|希望|想要|要求|offer|面试|先发了?|只发了?\d|才发了?\d|还差/.test(c) && !(p31 && /(只|才)发了?[一二两三四五六七八九十]|待岗[^，。]{0,6}(发|给)/.test(c)) && !((!(root.LA && root.LA.flags) || root.LA.flags.on('P45')) && /退休金|养老金|退休工资/.test(c))).join('，') : t;   // 同属 P32：「期望月薪1万」不是现在的工资；同属 P45：「退休金每月2000」也不是
    const WK = p32 ? '月薪|工资|月工资|每月|每个月(?!加班|休|上|干|工作)|一个月|转正(?:后|以后)(?:工资)?|(?<![\\d一二三四五六七八九十])月入(?!职)|月收入' :   // 「5月入职」不是「月入」（第 140 轮组合测试发现）
      '月薪|工资|月工资|每月|一个月';
    const wageAll = [...tw.matchAll(new RegExp(`(?:${WK})[^\\d一二两三四五六七八九十万千${p32 ? '，。；' : ''}]{0,4}(\\d+(?:\\.\\d+)?)(万|千|k|K${p32 ? '|w|W' : ''})?${p32 ? '(\\d)?' : ''}`, 'g'))];
    // 同属 P32（第 140 轮组合测试）：「欠我两个月工资，2023年5月入职」的 2023 是年份、「工资，22年10月」的 22 也不是，跳过接着找；关掉 P32 时仍取第一个
    const wage = !p32 ? wageAll[0] : wageAll.find(m => !/天|日薪|押金|保证金|罚款/.test(m[0]) && !/^\s*(元|块)?(钱)?(的)?(社保|交通|餐|饭|房|话|高温|全勤|住房|通讯)(补贴|补助|补|费|奖)/.test(tw.slice(m.index + m[0].length)) && !/^\s*(年(?!假)|岁|个?月|天|号|日|点)/.test(tw.slice(m.index + m[0].length)) && !(parseFloat(m[1]) < 100 && !m[2]) && !/(不到|不足|没到|没有|低于)[^\d]{0,1}$/.test(tw.slice(m.index, m.index + m[0].length).replace(/\d+(\.\d+)?[万千kKwW]?\d?$/, '')) && !((!(root.LA && root.LA.flags) || root.LA.flags.on('P38')) && (/欠(?:了)?(?:我|我们)?(?:半个月?)?的?$/.test(tw.slice(0, m.index)) || /欠|拖了|没发|还差/.test(m[0])))) || null;   /* 第 173 轮：「还欠我半个月工资1500」「欠我工资5000」是欠薪数，不是月薪 */   /* 都不像月薪时交给下面的中文金额识别 */   // 中间隔着中文数字（「月薪一万二，2099年」）不往后找
    if (wage) {
      let v = parseFloat(wage[1]);
      if (wage[2] === '万' || /w/i.test(wage[2] || '')) v = v * 10000 + (wage[3] ? +wage[3] * 1000 : 0); else if (wage[2] === '千' || /k/i.test(wage[2] || '')) v *= 1000;   // 同属 P32：「1w2」「1.2w」
      // 同属 P32：「工资每个月15号发」的 15 是日子、「涨工资两千」是涨幅，都不是月工资
      if (!(p32 && (v < 100 && !wage[2] || /^[号日点]/.test(tw.slice(wage.index + wage[0].length)) || /涨|加薪|上调|调薪|降(?:到|成|为|薪|了|工资)|减薪/.test(tw.slice(Math.max(0, wage.index - 4), wage.index + wage[0].length))))) out.monthly_wage = v;
    } else {
      // 口语金额：「一个月七千五」「月薪八千」「工资一万二」；「七八千」这种范围取小的那个
      const cw = tw.match(new RegExp(`(?:${WK})[^一二两三四五六七八九十]{0,3}([一二两三四五六七八九])[一二两三四五六七八九]?(千|万)([一二两三四五六七八九])?`));
      if (cw && !(p32 && /押金|保证金|罚款|罚了/.test(cw[0])) && !(p32 && /涨|加薪|上调|调薪|降(?:到|成|为|薪|了|工资)|减薪/.test(tw.slice(Math.max(0, cw.index - 4), cw.index + cw[0].length))) && !(p32 && /(不到|不足|没到|没有|低于)[^一二两三四五六七八九十]{0,1}[一二两三四五六七八九]/.test(cw[0])) && !(p32 && (!(root.LA && root.LA.flags) || root.LA.flags.on('P38')) && /欠[^，。]{0,8}$/.test(tw.slice(0, cw.index)) && /^(?:工资|月薪|月工资)(?:是|有)?[一二两三四五六七八九]/.test(cw[0]))) { const n = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 }; const unit = cw[2] === '万' ? 10000 : 1000; out.monthly_wage = n[cw[1]] * unit + (cw[3] ? n[cw[3]] * unit / 10 : 0); }
    }
    if (p32) {
      const CN = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
      const num = m => m[3] ? (p31 && m[3] === '十' && /十[一二三四五六七八九][千万]/.test(m[0]) ? 10 + CN[m[0].match(/十([一二三四五六七八九])[千万]/)[1]] : CN[m[3]]) * (m[4] === '万' ? 10000 : 1000) + (m[5] ? CN[m[5]] * (m[4] === '万' ? 1000 : 100) : 0) : parseFloat(m[1]) * (/万|w/i.test(m[2] || '') ? 10000 : /千|k/i.test(m[2] || '') ? 1000 : 1);
      const pre = t.match(/税前[^\d，。]{0,4}(\d+(?:\.\d+)?)(万|千|k|K)?/);
      const sum = /底薪|基本工资/.test(t) && /提成|绩效|奖金|补贴|加班|佣金/.test(t) && t.match(/(?:加起来|合计|总共|一共|平均|大概|大约|差不多|到手)(?:(?!欠)[^\d，。一二两三四五六七八九十]){0,6}(?:(\d+(?:\.\d+)?)(万|千|k|K)?|([一二两三四五六七八九十])[一二三四五六七八九]?(千|万)([一二三四五六七八九])?)/);
      const yr = t.match(/年薪[^\d，。]{0,4}(\d+(?:\.\d+)?)(万|w|W)?/);
      // 「合同上写5000，实际每月发8000」：计算基数按实际发的（第 105 轮）
      const act = /合同/.test(t) && t.match(/实际(?:上)?[^\d，。]{0,6}?(\d+(?:\.\d+)?)(万|千|k|K)?/);
      const preCn = !pre && t.match(/税前[^\d，。一二两三四五六七八九十]{0,4}([一二两三四五六七八九十][一二两三四五六七八九十万千百零]*[万千])([一二两三四五六七八九])?/);   // 「税前大概两万」
      if (preCn && cnMoney(preCn[1] + (preCn[2] || '')) >= 1000) out.monthly_wage = cnMoney(preCn[1] + (preCn[2] || ''));
      else if (pre && num(pre) > 0) out.monthly_wage = num(pre);
      else if (act && num(act) >= 100) out.monthly_wage = num(act);
      else if (p31 && sum && /(每年|一年下来|年收入|一年能)[^，。\d]{0,4}$/.test(t.slice(Math.max(0, sum.index - 8), sum.index)) && !/欠|没发|没给/.test(t.slice(Math.max(0, sum.index - 8), sum.index + sum[0].length + 4))) { if (Math.round(num(sum) / 12) > (out.monthly_wage || 0)) out.monthly_wage = Math.round(num(sum) / 12); }   // 第 233 轮：「底薪3500加提成，每年大概能拿十二万」是一年的数
      else if (sum && num(sum) > (out.monthly_wage || 0) && !(p31 && /欠[^。]{0,14}$|(没发|没给)[^。]{0,6}$/.test(t.slice(Math.max(0, sum.index - 16), sum.index))) && !(p31 && /(上半年|下半年|全年|一年|半年|今年|去年|几个月|[\d二三四五六七八九十两]+个月)[^，。\d]{0,5}$/.test(t.slice(Math.max(0, sum.index - 9), sum.index))) && !(p31 && /(提成|绩效|奖金|补贴|佣金|加班费?)\s*$/.test(t.slice(Math.max(0, sum.index - 6), sum.index)) && !/加上?|算上|连|含|和/.test(t.slice(Math.max(0, sum.index - 12), sum.index)))) out.monthly_wage = num(sum);   // 第 224 轮：「提成大概每个月四五千」的大概说的是提成，不是总数；第 204 轮：「上半年提成一共拿了三万多」是半年的提成总数，不是月薪
      else if (!out.monthly_wage && yr && num(yr) >= 12000) out.monthly_wage = Math.round(num(yr) / 12);
      // 第 126 轮：「年薪十二万」按 12 个月平均；「基本工资2500，绩效2000，餐补500」各项相加；「每天200块，一个月干26天」日薪乘天数
      const yrCn = (!yr || num(yr) < 12000) && t.match(/年薪[^\d，。一二两三四五六七八九十]{0,4}([一二两三四五六七八九十][一二两三四五六七八九十百零]*万)([一二三四五六七八九](?![共下直个点次年]))?/);
      if (!out.monthly_wage && yrCn && cnMoney(yrCn[1] + (yrCn[2] || '')) >= 12000) out.monthly_wage = Math.round(cnMoney(yrCn[1] + (yrCn[2] || '')) / 12);
      const parts = !pre && !act && /底薪|基本工资/.test(t) && [...t.matchAll(/(底薪|基本工资|岗位工资|绩效(?:工资|奖金)?|提成|奖金|全勤奖?|餐补|饭补|交通补贴?|房补|住房补贴|话补|补贴)[^\d，。、；一二两三四五六七八九十]{0,6}(?:(\d{2,6})(?![\d万千kKwW元]*(?:天|小时|个月|年(?!假)))|([一二两三四五六七八九][一二三四五六七八九]?[千百](?:[一二三四五六七八九](?![个天年]))?))/g)].map(m => m[2] ? m : Object.assign([...m.slice(0, 2), String(cnMoney(m[3].replace(/^(.)[一二三四五六七八九](?=[千百])/, '$1')))], { index: m.index })).filter(m => p31 || !m[3] || !/^.[一二三四五六七八九][千百]/.test(m[3])).filter(m => !(p31 && /降|减|涨|调|扣/.test(m[0]))).filter(m => !/加上?$/.test(t.slice(Math.max(0, m.index - 2), m.index)));   // 「加上绩效一个月大概6000」后面的数是合计
      if (parts && parts.length >= 2 && (!sum || parts.some(m => +m[2] === num(sum)))) {   /* 「提成每月大概2000」里的「大概」不是总数 */ const tot = parts.reduce((a, m) => a + +m[2], 0); if (tot > (out.monthly_wage || 0)) out.monthly_wage = tot; }
      const day = !out.monthly_wage && t.match(/(?:每天|一天|日薪|一日)[^\d，。]{0,3}(\d{2,4})(?:块|元)?[^。]{0,10}?(?:一个月|每月|每个月|月)[^\d，。]{0,4}(\d{1,2})天/);
      if (day && +day[2] <= 31 && !(p31 && (+day[1] < 50 || /小时|钟头/.test(day[0])))) out.monthly_wage = +day[1] * +day[2];
      // 第 197 轮：计件、提成、旺淡季不固定的，用户说了「平均六千」就按平均
      const avgM = (/计件|提成|不固定|好的时候|多的时候|旺季|淡季/.test(t) || (p31 && /课时费|课时|计时/.test(t))) && t.match(/平均(?:下来|每月|每个月|一个月|月)?(?:是|有|在|能有|大概|差不多)?[^\d，。一二两三四五六七八九十]{0,2}(?:(\d+(?:\.\d+)?)(万|千|k|K)?|([一二两三四五六七八九十][一二两三四五六七八九十百千万零]*[千万])([一二三四五六七八九])?)/);
      if (avgM && !pre && !act && (!/底薪|基本工资/.test(t) || (p31 && /[，,]\s*$/.test(t.slice(Math.max(0, avgM.index - 2), avgM.index)) && !/^[一二两三四五六七八九]{2}/.test(avgM[3] || ''))) && !(p31 && /(月薪|工资)[^，。]{0,8}加(上)?(提成|奖金|绩效)[^，。]{0,2}$/.test(t.slice(Math.max(0, avgM.index - 14), avgM.index)))) { const v = avgM[1] ? parseFloat(avgM[1]) * (/万/.test(avgM[2] || '') ? 10000 : /千|k/i.test(avgM[2] || '') ? 1000 : 1) : cnMoney(avgM[3] + (avgM[4] || '')); if (v >= 500) out.monthly_wage = v; }
      else if (p31 && /旺季|好的时候|多的时候/.test(t) && /淡季|差的时候|少的时候/.test(t) && !/(?<!没有?)底薪|基本工资/.test(t)) delete out.monthly_wage;   // 第 219 轮：「旺季一万多淡季三四千」没说平均，不拿旺季的数当月薪，交给追问
      // 第 233 轮：「每个月工资加加班差不多六千」——工资连同加班费的合计
      // 第 237 轮：「月薪三千五加提成平均一千」两项相加；「一年大概五万」按一年算
      const nv2 = (m, o) => m[o] ? parseFloat(m[o]) * (/万/.test(m[o + 1] || '') ? 10000 : /千|k/i.test(m[o + 1] || '') ? 1000 : 1) : cnMoney(m[o + 2] + (m[o + 3] || ''));
      if (p31 && !pre && !act) { const ap = tw.match(/(?:月薪|工资)(?:是)?[^\d，。一二两三四五六七八九十]{0,2}(?:(\d+(?:\.\d+)?)\s*(万|千|k|K)?|([一二两三四五六七八九十][一二两三四五六七八九十百千万零]*[千万])([一二三四五六七八九])?)\s*(?:块|元)?加(?:上)?(?:提成|奖金|绩效)(?:平均|大概|每月|一个月)?[^\d，。一二两三四五六七八九十]{0,2}(?:(\d+(?:\.\d+)?)\s*(万|千|k|K)?|([一二两三四五六七八九十][一二两三四五六七八九十百千万零]*[千万])([一二三四五六七八九])?)/); if (ap) { const v = nv2(ap, 1) + nv2(ap, 5); if (v >= 500 && v > (out.monthly_wage || 0)) out.monthly_wage = v; } }
      if (p31 && !out.monthly_wage && !pre && !act) { const ay = tw.match(/(?:一年|每年|全年)(?:下来)?(?:大概|差不多|能|大约)?(?:拿|挣|赚|收入|有)?[^\d，。一二两三四五六七八九十]{0,2}(?:(\d+(?:\.\d+)?)\s*(万|千|k|K)?|([一二两三四五六七八九十][一二两三四五六七八九十百千万零]*[千万])([一二三四五六七八九])?)/); if (ay && !/欠|没发|没给/.test(tw.slice(ay.index, ay.index + ay[0].length + 4))) { const v = Math.round(nv2(ay, 1) / 12); if (v >= 500) out.monthly_wage = v; } }
      if (p31 && !out.monthly_wage) { const wa = tw.match(/工资(?:加上?|算上|连|带)(?:加班费?|提成|奖金|绩效|补贴)[^\d，。一二两三四五六七八九十]{0,4}(?:(\d+(?:\.\d+)?)\s*(万|千|k|K)?|([一二两三四五六七八九十][一二两三四五六七八九十百千万零]*[千万])([一二三四五六七八九])?)/); const v = wa && (wa[1] ? parseFloat(wa[1]) * (/万/.test(wa[2] || '') ? 10000 : /千|k/i.test(wa[2] || '') ? 1000 : 1) : cnMoney(wa[3] + (wa[4] || ''))); if (v >= 500) out.monthly_wage = v; }
      // 第 197 轮：「日薪三百，一个月干二十六天」中文数字也乘；「时薪二十五，每天干十个小时，每月二十六天」时薪×小时×天数（代码算，不让模型算）
      const NU = '(\\d{1,4}(?:\\.\\d)?|[一二两三四五六七八九十百]+)', NX = '[^\\d，。一二两三四五六七八九十百]', nv = x => /\d/.test(x) ? +x : cnMoney(x);
      const hrM = !out.monthly_wage && t.match(new RegExp(`(?:时薪|每小时|一小时|一个小时)(?:是|有)?${NX}{0,3}${NU}(?:块|元)?[^。]{0,8}?(?:每天|一天)${NX}{0,4}${NU}个?(?:多)?(?:小时|钟头)[^。]{0,10}?(?:一个月|每月|每个月|月)${NX}{0,4}${NU}天`));
      if (hrM && nv(hrM[1]) >= 5 && nv(hrM[2]) <= 16 && nv(hrM[3]) <= 31) out.monthly_wage = Math.round(nv(hrM[1]) * nv(hrM[2]) * nv(hrM[3]));
      const dayM = !out.monthly_wage && t.match(new RegExp(`(?:每天|一天|日薪|一日|日工资)(?:是|有)?${NX}{0,3}${NU}(?:块|元)?[^。]{0,12}?(?:一个月|每月|每个月|月)${NX}{0,4}${NU}天`));
      if (dayM && nv(dayM[1]) >= 50 && nv(dayM[2]) <= 31) out.monthly_wage = nv(dayM[1]) * nv(dayM[2]);
    }

    // 第 211 轮：「矿上/厂里/单位/经理…给我们每人五万块买断工龄」也是公司开价，开价这一段把这些说法当成「公司」
    const tO = p31 ? t.replace(/矿上|厂里|厂子|厂方|单位|店里|老板娘|园长|院长|校长|经理|主管|站长|店长|东家|领导层|集团/g, '公司') : t;
    // 公司开价：「公司/老板/HR…给/出/开…5万」且同一句里提到补偿、赔偿、协议或方案
    for (const clause of tO.split(/[。，,；;！!？?]/)) {
      // 同属 P29：没说「补偿」两个字，但在说让你走（「给我一个月工资让我走」「两万块让我签字」），也算开价；「一个月时间考虑」不算
      const loose = (!(root.LA && root.LA.flags) || root.LA.flags.on('P29')) && (/让我走|走人|签字|离职|辞退|别来|不用来|解除/.test(tO) || (p31 && /不要(我|我们|老员工|她|他)|遣散|裁员|被裁|把我(辞|开)|开除/.test(tO))) && /工资|薪|块|元|万|千/.test(clause) && !/时间|考虑|涨|欠|开工资|发工资|工资(是|有)?\d|月薪|每月|每个月/.test(clause);
      const nOffer = (!(root.LA && root.LA.flags) || root.LA.flags.on('P30')) && /(公司|老板|HR|hr|人事|领导)[^Nn\d]{0,20}[23]?[Nn](?![a-zA-Z])/.test(clause);   // 同属 P30：「公司说给N+1」本身就是补偿方案
      const willing = p31 && /(公司|老板|HR|hr|人事|领导)[^，。]{0,6}(只肯|最多|只愿意|只给|愿意给|答应给|就给)(?!我?发)/.test(clause) && !/发了?\d|发工资|发了一半/.test(clause);   // 同属 P31：「公司只肯给我一万」「老板说最多给两个月」本身就是开价
      if ((!/补偿|赔偿|协议|方案/.test(clause) && !(p31 && /开价|出价|报价|开了?个价|谈好的?价/.test(clause)) && !loose && !nOffer && !willing) || (p31 ? /我(想|要)(?!问|咨询|了解|知道|请教)/ : /我(想|要)/).test(clause) || (p31 && /(要|让|叫|逼)我[^，。]{0,2}(赔|交|出|付|补)/.test(clause))) continue;   // 第 236 轮：「要我赔一万」是让劳动者赔
      // 变量 P30：「公司说给 N+1」「2N」只记 N 后面加几、N 乘几，按工龄算月数交给调用方
      const np = (!(root.LA && root.LA.flags) || root.LA.flags.on('P30')) && clause.match(/(?:公司|老板|HR|hr|人事|领导)[^\dNn]{0,16}?(?:给|出|开|赔|补|按|是)[^\dNn]{0,4}?([23２]?)[Nn](?:\s*[+＋加]\s*(\d|一|二|两|三))?(?![a-zA-Z])/);
      if (np) { out.company_offer_n_plus = np[2] ? ({ 一: 1, 二: 2, 两: 2, 三: 3 }[np[2]] || +np[2]) : 0; if (np[1]) out.company_offer_n_times = +np[1].replace('２', '2'); break; }
      const m = clause.match(/(?:公司|老板|HR|hr|人事|领导)[^\d]{0,10}?(?:给|出|开|赔|补)[^\d]{0,8}?(\d+(?:\.\d+)?)(万|千)?/);
      if (m && !((!(root.LA && root.LA.flags) || root.LA.flags.on('P29')) && !(parseFloat(m[1]) > 0))) { out.company_offer = parseFloat(m[1]) * (m[2] === '万' ? 10000 : m[2] === '千' ? 1000 : 1); break; }   // P29：「给我0个月补偿」不记成开价 0 元
      // 变量 P29：「补偿两万五」「给一万补偿」这种中文数字的开价
      const cm = (!(root.LA && root.LA.flags) || root.LA.flags.on('P29')) && clause.match(/(?:公司|老板|HR|hr|人事|领导)[^\d]{0,10}?(?:给|出|开|赔|补|是)[^\d]{0,8}?([一二两三四五六七八九十])(万|千)([一二两三四五六七八九])?/);
      if (cm) { const n = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 }; const unit = cm[2] === '万' ? 10000 : 1000; out.company_offer = n[cm[1]] * unit + (cm[3] ? n[cm[3]] * unit / 10 : 0); break; }
      // 变量 P18：「公司说给两个月工资」这种按月数开的价，只记月数，金额由调用方用月工资乘出来
      const mm = clause.match(/(?:公司|老板|HR|hr|人事|领导)[^\d]{0,10}?(?:给|出|开|赔|补)[^\d个]{0,6}?(\d+(?:\.\d+)?|[一二两三四五六七八九十半])个(?:半)?月(?:的)?(?:工资|薪水|月薪)?/);
      if (mm) { const n = { 半: 0.5, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 }; out.company_offer_months = (n[mm[1]] || parseFloat(mm[1])) + (/个半月/.test(mm[0]) ? 0.5 : 0); break; }
    }

    // 同属 P30：「公司说岗位取消了，给N+1」——开价那半句没写主语，往前一句找公司
    if ((!(root.LA && root.LA.flags) || root.LA.flags.on('P30')) && out.company_offer == null && out.company_offer_months == null && out.company_offer_n_plus == null) {
      const xp = tO.match(/(?:公司|老板|HR|hr|人事|领导)[^。！!？?]{0,20}?[，,]\s*(?:说|就|只|愿意|说是)?(?:给|赔|补|按)[^\dNn，,。]{0,4}?([23２]?)[Nn](?:\s*[+＋加]\s*(\d|一|二|两|三))?(?![a-zA-Z])/);
      if (xp && !/我(想|要)/.test(xp[0])) { out.company_offer_n_plus = xp[2] ? ({ 一: 1, 二: 2, 两: 2, 三: 3 }[xp[2]] || +xp[2]) : 0; if (xp[1]) out.company_offer_n_times = +xp[1].replace('２', '2'); }
      const xy = !xp && p31 && tO.match(/(?:公司|协议)[^。]{0,30}?(?:按工龄)?(?:一年|每年|每满一年|干一年)(?:补|赔|给|算)(?:一个月|1个月)(?:工资)?/);   // 第 247 轮：「每人按工龄一年补一个月」就是 N
      if (xy && !/我(想|要)/.test(xy[0])) out.company_offer_n_plus = 0;
      const xq = !xp && !xy && p31 && tO.match(/(?:公司|老板|HR|hr|人事|领导)[^。！!？?]{0,40}?[，,]\s*(?:不去的|不愿意去的|不愿去的|不同意的|不签的|说|说是)(?:就|都)?(?:给|赔|补|按)[^\dNn，,。]{0,4}?([23２]?)[Nn](?:\s*[+＋加]\s*(\d|一|二|两|三))?(?![a-zA-Z])/);   // 第 247 轮：「部门迁到大连，不去的给N+3」
      if (xq) { out.company_offer_n_plus = xq[2] ? ({ 一: 1, 二: 2, 两: 2, 三: 3 }[xq[2]] || +xq[2]) : 0; if (xq[1]) out.company_offer_n_times = +xq[1].replace('２', '2'); }
      // 「公司说我不能胜任，给了一个月工资就让我走了」：同理按月数记
      const xm = !xp && tO.match(/(?:公司|老板|HR|hr|人事|领导)[^。！!？?]{0,20}?[，,]\s*(?:说|就|只|愿意)?(?:每人|一人|每个人)?(?:给了?|赔|补)[^\d个，,。]{0,4}?(\d+(?:\.\d+)?|[一二两三四五六七八九十半])个(半)?月(?:的)?(?:工资|薪水|月薪)(?:(?=[，,][^，,。]{0,4}(?:签了?字|签完字))|[^，,。]{0,6}(?:让我走|走人|签字|离职|补偿)|(?=[^。！!？?]*$)(?<=协商解除协议[^。]{0,30}|解除协议[^。]{0,30}|离职协议[^。]{0,30}|不要(?:老员工|我们|我)[^。]{0,12}|遣散[^。]{0,16}|裁员[^。]{0,16}|签(?:了)?协议[^。]{0,16})|(?<=(?:让我|叫我)[^，。]{0,4}走[^。]{0,12}|协商解除[^。]{0,16})(?=[，,][^，,。]{0,6}(?:签字|签|不想走|不同意|没同意|不接受)))/);   // 第 224 轮：「让我这个月底走，说给一个月工资，我没签字」「要跟我协商解除，给我两个月工资，我不想走」   // 第 220 轮：「公司让我签一份协商解除协议，说给我两个月工资」
      if (xm && !/我(想|要)/.test(xm[0])) { const n = { 半: 0.5, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 }; out.company_offer_months = (n[xm[1]] || parseFloat(xm[1])) + (xm[2] ? 0.5 : 0); }
    }
    // 同属 P30（第 191 轮）：「要么接受调岗降薪，要么拿N走人」
    // 同属 P30（第 203 轮）：「补偿按N给，但只按基本工资四千算」——公司用的基数单独记下，代码按这个基数算公司开价，并提示法定基数是离职前 12 个月平均工资（劳动合同法第 47 条）
    if ((!(root.LA && root.LA.flags) || root.LA.flags.on('P30')) && out.company_offer_n_plus != null) { const bm = tO.match(/按(?:照)?(?:基本工资|底薪|基础工资|合同工资|最低工资)[^\d，。一二两三四五六七八九十]{0,3}(?:(\d{3,6})|([一二两三四五六七八九][千万][一二三四五六七八九]?))/); const bv = bm && (bm[1] ? +bm[1] : cnMoney(bm[2])); if (bv >= 500) out.company_offer_base = bv; else if (p31) { const b2 = tO.match(/(?:公司|HR|hr|人事|老板)?按(?:照)?(?:月薪|工资|每月|一个月)?\s*(?:(\d+(?:\.\d+)?)\s*(万|千)?|([一二两三四五六七八九][千万][一二三四五六七八九]?))\s*(?:块|元)?(?:的)?(?:基数|标准|工资)?(?:来)?算/); const v2 = b2 && (b2[1] ? parseFloat(b2[1]) * (b2[2] === '万' ? 10000 : b2[2] === '千' ? 1000 : 1) : cnMoney(b2[3])); if (v2 >= 500) out.company_offer_base = v2; } }   // 第 226 轮：「公司给了N…公司按1万算的」
    if ((!(root.LA && root.LA.flags) || root.LA.flags.on('P30')) && p31 && out.company_offer_n_plus == null && out.company_offer == null && /公司|HR|hr|人事|约谈/.test(tO)) { const ns = tO.match(/(?:让|叫|要)我签[^\dNn，。]{0,2}([23２]?)[Nn](?:\s*[+＋加]\s*(\d|一|二|两|三))?(?![a-zA-Z])[^，。]{0,3}(?:走|离开|离职|的协议|协议)/); if (ns) { out.company_offer_n_plus = ns[2] ? ({ 一: 1, 二: 2, 两: 2, 三: 3 }[ns[2]] || +ns[2]) : 0; if (ns[1]) out.company_offer_n_times = +ns[1].replace('２', '2'); } }   // 第 246 轮：「HR约谈，让我签N+1走」
    if ((!(root.LA && root.LA.flags) || root.LA.flags.on('P30')) && out.company_offer_n_plus == null && out.company_offer == null) { const nz = tO.match(/拿[^\dNn，。]{0,2}([23２]?)[Nn](?:\s*[+＋加]\s*(\d|一|二|两|三))?(?![a-zA-Z])[^，。]{0,3}(走人|走|离开|离职)/); if (nz && !/我(想|要)/.test(tO.slice(Math.max(0, nz.index - 6), nz.index))) { out.company_offer_n_plus = nz[2] ? ({ 一: 1, 二: 2, 两: 2, 三: 3 }[nz[2]] || +nz[2]) : 0; if (nz[1]) out.company_offer_n_times = +nz[1].replace('２', '2'); } }
    // 同属 P30（第 184 轮）：「公司把我辞退了，赔了我两万块」——金额那半句没写主语，前一句是公司
    if ((!(root.LA && root.LA.flags) || root.LA.flags.on('P30')) && out.company_offer == null && out.company_offer_months == null && out.company_offer_n_plus == null) {
      const xa = tO.match(/(?:公司|老板|HR|hr|人事|领导)[^。！!？?]{0,20}?[，,]\s*(?:还|就|只|最后)?(?:(?:赔|补偿|补|给)了?我|(?<=遣散[^。]{0,12}|倒闭[^。]{0,12}|买断[^。]{0,12}|关了[^。]{0,12}|不做了[^。]{0,12}|关门[^。]{0,12})(?:每人|一人|每个人)(?:给|赔|补|发)了?|(?<=遣散[^。]{0,12}|倒闭[^。]{0,12}|买断[^。]{0,12}|关了[^。]{0,12}|不做了[^。]{0,12}|关门[^。]{0,12})(?:给|赔|补|发)了?(?:每人|一人|每个人))[^\d，,。一二两三四五六七八九十]{0,3}(?:(\d+(?:\.\d+)?)\s*(万|千)?\s*(?:块|元)|([一二两三四五六七八九十][一二两三四五六七八九十百千万零]*[万千])([一二三四五六七八九])?)/);
      if (xa && !/我(想|要)/.test(xa[0]) && (/(?:赔|补偿|补)了?我/.test(xa[0]) || /补偿|赔偿|协议|签字|走人/.test(tO) || (p31 && /遣散|买断|关了|不做了|关门/.test(tO)))) { const v = xa[1] ? parseFloat(xa[1]) * (xa[2] === '万' ? 10000 : xa[2] === '千' ? 1000 : 1) : cnMoney(xa[3] + (xa[4] || '')); if (v >= 100) out.company_offer = v; }
    }
    // 同属 P30（第 231 轮）：「上周辞退我，给了一万五补偿让我签字」「说给我三万块补偿」——那半句没写公司，但说的是补偿
    if ((!(root.LA && root.LA.flags) || root.LA.flags.on('P30')) && p31 && out.company_offer == null && out.company_offer_months == null && out.company_offer_n_plus == null) {
      const xb = tO.match(/(?:^|[，,])\s*(?:说|还|就|只|最后|才)?(?:要)?(?:给了?|赔了?|补了?)(?:我)?[^\d，,。一二两三四五六七八九十]{0,2}(?:(\d+(?:\.\d+)?)\s*(万|千)?|([一二两三四五六七八九十][一二两三四五六七八九十百千万零]*[万千])([一二三四五六七八九])?)\s*(?:块|元)?(?:钱)?(?:的)?(?:补偿|赔偿|经济补偿)/);
      if (xb && !/我(想|要)[^，。]{0,4}$/.test(tO.slice(Math.max(0, xb.index - 6), xb.index + 1))) { const v = xb[1] ? parseFloat(xb[1]) * (xb[2] === '万' ? 10000 : xb[2] === '千' ? 1000 : 1) : cnMoney(xb[3] + (xb[4] || '')); if (v >= 100) out.company_offer = v; }
    }
    // 第 226 轮：「说好一个月三千，结果老板只给了两千」是工资少发，不是公司开的补偿价
    if (p31 && out.company_offer != null && /(说好|讲好|谈好|约定|定好)[^。]{0,16}(只给了?|只发了?|才给了?|才发了?)/.test(t) && !/补偿|赔偿|遣散|买断/.test(t)) { delete out.company_offer; if (!out.wages_owed) out.wages_owed = 'yes'; }
    // 变量 P28：「怕被辞退」「如果公司辞退我」「同事被辞退」「没有辞退我」不算被辞退：只看前面没有否定、假设、第三人的那一处
    const TERM = p31 ? /被(?:公司)?(?:layoff|lay off|layoff掉)|(?:那|就)?你(?:就)?走(?:吧|人)|你可以走了|不让我(?:再)?(?:跑|干|上班|来|接单)了|不需要我了|不需要(?:兼职|我们|这么多人)了|(?<!(?:如果|要是|万一|假如|担心|怕|会不会)[^，。]{0,6})(?:让|叫)我(?:们)?(?:提前|直接)回家(?!等|休息|待)|把我们[^，。]{0,8}(?:都|全)?(?:辞|开|裁)(?:了|掉)|(?<!(?:如果|要是|万一|假如|担心|怕|会不会)[^，。]{0,6})(?:给|向)(?:我|我们)发了?[^，。]{0,4}解除(?:劳动合同)?通知|(?:厂里|公司|老板|单位|厂方|店里|物业)说不要了|(?<!(?:如果|要是|万一|假如|担心|怕|会不会)[^，。]{0,6})不能(?:再)?用(?:我)?了|(?<!(?:如果|要是|万一|假如|担心|怕|会不会)[^，。]{0,6})(?:就|那就)?(?:算|当|视为)(?:你|我)(?:是)?(?:自己|自动|主动)(?:离职|辞职)|(?<!(?:如果|要是|万一|假如|担心|怕|会不会)[^，。]{0,6})不要(?:老员工|原来的员工|原班人马)|(?<!(?:如果|要是|万一|假如|担心|怕|会不会)[^，。]{0,6})(?:让|叫)我[^，。]{1,8}走人|被(?:公司|单位|厂里|老板|集团)裁|(?<!(?:如果|要是|万一|假如|担心|怕|会不会)[^，。]{0,6})遣散(?:了)?(?:我|我们|员工|工人)|被遣散|(?<!(?:如果|要是|万一|假如|担心|怕|会不会|要)[^，。]{0,6})遣散了|(?<!(?:如果|要是|万一|假如|担心|怕|会不会)[^，。]{0,6})(?:就|直接|干脆|于是|然后)(?:叫|让)我走(?:了|人)|(?<!(?:如果|要是|万一|假如|担心|怕|会不会)[^，。]{0,6})(?:(?:公司|HR|hr|人事|老板|领导|经理|主管)[^，。]{0,8}|^)说我试用期(?:考核)?(?:不合格|没通过|不通过|没过)|(?<!(?:如果|要是|万一|假如|担心|怕|会不会)[^，。]{0,6})让(?:我|我们)(?:都|各自)?自己(?:去)?找(?:出路|活路|下家|工作)|(?:账号|号)[^，。]{0,3}(?:被)?封(?:了|掉)|(?:钉钉|企业微信|飞书|工作|系统|OA)(?:的)?账号[^，。]{0,3}(?:被)?(?:停|注销|删|禁用)(?:了|掉)|被(?:平台|站点|公司)?封号|(?<!(?:如果|要是|万一|假如|担心|怕|会不会)[^，。]{0,6})让我们(?:都|全|全部)?回家(?:了)?(?!等|休息|待|过年|过节|想|拿|取|看看|吃饭)|没有?(?:我的)?岗位了?[^，。]{0,4}让我回家(?!等|休息|待)|(?<!(?:如果|要是|万一|假如|担心|怕|会不会)[^，。]{0,6})不要我们了|新老板不要我们|被(?:公司|老板|厂里|单位)?辞(?:了|掉)|(?<!(?:如果|要是|万一|假如|担心|怕|会不会)[^，。]{0,6})(?:让|叫)我(?:立刻|马上|赶紧)?滚|(?<!(?:如果|要是|万一|假如|担心|怕|会不会)[^，。]{0,6})(?:让|叫)我(?:这个?|本)?(?:月底|月末|下个?月|明天|下周|这周|周末|年底)前?(?:就)?(?:走(?:人|(?!访|路|流程|一趟|个))|离开|离职)|(?<!(?:如果|要是|万一|假如|担心|怕|会不会)[^，。]{0,6})不用我了|按自动离职|按(?:规定|制度|公司规定)自动离职|视为自动离职|算我?自动离职|末位淘汰|把我淘汰|把我们[都全]?(?:裁|辞|开)了|辞退|开除|炒了|别来了|不用来了|说不用(再)?回来(上班)?了|(原来的|老|以前的|之前的)员工[^，。]{0,2}(一律|都|全部|统统|一个都)不要|(让|叫|要)我[^，。]{0,8}交接(完|好)?[^，。]{0,3}(离开|走人)|(年纪|岁数|年龄)大了[^，。]{0,4}不(用|要)(他|她|我)?了|(公司|单位|老板|厂里|经理|人事|HR|hr)说我(是|属于|算)?自动离职|(把我的?|我的)(系统|账号|电脑|门禁|OA|oa)?权限[^，。 ]{0,2}(关|停|收|取消|封)(了|掉)|新(来的)?老板不(要|用)(我|我们)(了)?(?![^，。 ]{0,2}(交|签|写|去|干|做|管))|不要(再)?来了|不用(跑|干|做|上班)了|解雇|被裁|让我(?:就|直接|马上|立刻|明天)?走(?!访|路|流程|一趟|个)|劝退|被辞职|赶走|不要我了|被开了(?!个|一个(?!月)|一张|张|玩笑|会|药|单|罚)|把我开了|把我辞了|炒鱿鱼|被解除|把我解除|(?<!到期)终止(了|我的)?劳动(关系|合同)|别去了|不用去了|不用来(?!晚)|我[^，。]{0,4}被[^，。]{0,4}优化|被(公司|单位|老板)优化|岗位被优化|把我优化|优化掉/ : /辞退|开除|炒了|别来了|不用来了|解雇|被裁|让我走|劝退|被辞职|赶走|不要我了/;
    const realTerm = s => !(root.LA && root.LA.flags) || root.LA.flags.on('P28')
      ? s.split(/[。，,；;！!？?]/).some(c => [...c.matchAll(new RegExp(TERM.source, 'g'))].slice(0, p31 ? 9 : 1).some(m => { const pre = c.slice(0, m.index); return !/(不说|没说|没有说|也不提|没提|并没有?)[^，。]{0,2}$/.test(pre) && !(p31 ? /(怕|担心|如果|要是|假如|万一|会不会|想(?!问|咨询|知道|了解|请教)|打算|准备(?!什么|哪些|材料|证据))[^，。]{0,12}$|(说|扬言|威胁|可能|会|就)要(把我)?$|(同事|朋友|别人|他们把|她被|他被)[^我，。]{0,4}$/ : /怕|担心|如果|要是|假如|万一|会不会|想|打算|准备|同事|朋友|别人|他们把|她被|他被/).test(pre) && !(p31 && (/(领导|主管|经理|老板|组长|室友|老公|老婆|家人|亲戚|同学)(也|都)?被[^，。我]{0,4}$/.test(pre) || /(听说|据说|网上说)[^，。]{0,8}$/.test(pre) || /^了?(一批|一些|很多|好多|几个|一部分|大批|不少)/.test(c.slice(m.index + m[0].length)) || /开玩笑|闹着玩/.test(s))) && !/(没有?|不|未|还没)被?$/.test(pre); }))   /* 第 162 轮：同一句里每一处都看；「朋友说可以去仲裁……上周被开了」这类没标点的长句，假设词、第三人只看紧挨着的几个字 */
      : TERM.test(s);
    if (realTerm(t) || (p31 && /(岗位|职位|部门)[^。]{0,4}(合并|取消|撤销|没了|裁掉)[^。]{0,8}(让|叫|要)我[^，。]{0,8}(办|做)?交接/.test(t)) || (p31 && /(让|叫|要)(我|她|他)[^。]{0,6}(回家|休息)[^。]{0,4}[，,]?\s*(不再|不)(给我|给她|给他)?排班/.test(t))) out.separation = 'company_terminated';   /* 第 187 轮：「岗位要合并，让我这周五之前办交接」 */
    else if ((/我辞职|自己辞职|主动离职|提了离职|提了辞职|递了辞职|被迫辞职|辞职了|辞了职|为由辞职|提出辞职/.test(p31 ? t.replace(/(听说|如果|要是|假如|万一|担心|怕|会不会|是不是|想要?|打算|准备)[^，。]{0,6}(我辞职|自己辞职|主动离职|被迫辞职|提出辞职)|(想要?|打算|准备|能不能|可不可以|可以)[^，。]{0,10}为由辞职(?!了)/g, '，') : t) || (p31 && /辞的职|我不干了|我[^，。]{0,10}(书面|以书面形式|书面形式)[^，。]{0,4}(提出|通知)?[^，。]{0,2}解除(劳动)?合同|我[^，。]{0,6}提出解除劳动合同|辞职是[^，。]{0,6}(提前|写了|交了|递了)|提前[^，。]{0,6}(写|交|递)了?(辞职)?申请|自己走的|(?<![让叫把要请你他她])(受不了|干不下去了?)[^，。]{0,4}自己走了|(?<![让叫把要请])我[^，。让叫把]{0,5}(就|干脆|只好|只能)(走了|不干了|辞了)|(?<!说)我[^，。]{0,2}自动离职|被迫(解除|离职)|(提|发)了?被迫|裸辞|(?<!(?:如果|要是|万一|假如|打算|准备|想)[^，。]{0,8})(干了|做了|上了)[^，。]{0,8}(就|后|以后)?辞职(?!信|报告|申请|的话)/.test(t))) && !(p31 && /(让|叫|逼|要|劝|要求|暗示)我[^，。]{0,4}(主动|自己)?(离职|辞职)/.test(t) && !/我[就也只]?(自己)?(写了|提了|交了|签了|就辞|最后还是辞|还是辞)/.test(t))) out.separation = 'resigned';   /* 第 182 轮：「HR让我主动离职」是公司劝退，不当成自己辞职（会少算补偿），交给追问 */
    else if (/协商离职|协商一致/.test(t)) out.separation = 'mutual';
    else if (/还在职|仍在职|现在还在/.test(t) || (p31 && /^\s*(我)?(现在|目前)?在职[，, ]/.test(t)) || (p31 && /(还没|没有?|并没)离职|还没走|还没(有)?被(辞|开|裁|解除)|(?<!上|(?:让|叫|要|逼)我(?:这个?|本)?|(?:如果|要是|万一|假如|担心|怕)[^，。]{0,6})(下个?月|下周|月底|年底|过完年)(就|打算|准备)?(要)?(离职|辞职|走)(?!了|的|人)|仍在岗|还在岗|目前在岗|我没走|我?还在(厂里|店里|单位|工地|岗位上)|(准备|打算|想|计划)[^，。]{0,6}离职/.test(t) && !/离职(了|后|以后)/.test(t)) || ((!(root.LA && root.LA.flags) || root.LA.flags.on('P28')) && /我?(还|仍然?|依然)在(上班|干|做|公司)/.test(t))) out.separation = 'still_employed';

    // 变量 P16：关键词版补识别协商解除、已签离职协议（正式环境由模型抽取，这里是模型用不了时的兜底）
    // 合同到期不续没加：rules.js 把这种情形排除了经济补偿，和劳动合同法第 46 条第 5 项不一致，留给律师定
    if (!(root.LA && root.LA.flags) || root.LA.flags.on('P16')) {
      if ((!out.separation || out.separation === 'company_terminated') && (/协商解除/.test(t) || (p31 && !out.separation && /签(了|过)[^，。]{0,4}(离职协议|解除协议|解除劳动合同协议)|(离职协议|解除协议)[^，。]{0,4}(签了|签过|已经签)/.test(t)))) {   // 第 231 轮：「公司让我签了一份离职协议」
        out.separation = 'mutual';
        if (/(公司|老板|HR|hr|人事|领导)[^，。]{0,8}(让我|要我|找我|提出)/.test(t)) out.mutual_initiator = 'company';
      }
      if (/(已经|已)签了?|签过了|签了字/.test(t) && /协议|离职申请|协商解除/.test(t) && !/还没签|没签/.test(t)) out.signed_exit_doc = 'yes';
    }

    if (p31 && out.separation === 'mutual' && !out.mutual_initiator && /我(自己)?先(跟|和|向)?(公司|老板|领导)?[^，。]{0,2}提/.test(t)) out.mutual_initiator = 'employee';   // 同属 P31
    else if (p31 && out.separation === 'mutual' && !out.mutual_initiator && /(公司|老板|HR|hr|人事|领导)[^。]{0,16}(让我|要我|找我|叫我)[^，。]{0,4}(签|协商)/.test(t) && !/我(想|要)/.test(t)) out.mutual_initiator = 'company';   // 同属 P31：「被HR叫去说公司架构调整，让我签协商解除协议」中间隔了逗号
    else if (p31 && out.separation === 'mutual' && !out.mutual_initiator && /(公司|老板|HR|hr|人事|领导)(主动)?(跟|和|找)我[^，。]{0,3}(协商|谈)/.test(t)) out.mutual_initiator = 'company';   // 第 183 轮：「公司跟我协商解除」
    if (p31 && out.separation === 'mutual' && !out.signed_exit_doc && /我[^，。没未]{0,2}签了[^，。]{0,4}(协议|字)/.test(t) && !/还没签|没签/.test(t)) out.signed_exit_doc = 'yes';   // 第 183 轮：协商解除时「我签了协议」

    // 变量 P25：关键词版补识别「公司书面通知解除」「以…为由解除合同」「没有提前 30 天」「通知过我签合同我没签」（模型用不了时的兜底）
    const p25 = !(root.LA && root.LA.flags) || root.LA.flags.on('P25');
    if (p25 && !out.separation && /(公司|单位|老板|领导|人事|HR|hr|经理|主管)[^。]{0,40}(解除|解聘|开除)|解除通知|发了?解除|通知解除/.test(t) && !((!(root.LA && root.LA.flags) || root.LA.flags.on('P31')) ? /(?<!通知|告诉|让|叫|跟|说|与|和|同|(?:公司|单位|老板|厂里|厂方|用人单位|对方|酒店|店里|学校|医院)[^，。]{0,6}以|因为|由于)我(?![^，。]{0,12}(后|之后|以后)(公司|单位)?(就)?(发|给)(了)?(我)?(书面)?通知)[^，。]{0,16}解除/ : /(?<!通知|告诉|让|叫|跟|说)我[^，。]{0,16}解除/).test(t) && !((!(root.LA && root.LA.flags) || root.LA.flags.on('P31')) && /(领导|主管|经理|老板|同事|朋友)[^，。]{0,2}被(开除|解聘|辞退|解除)/.test(t))) out.separation = 'company_terminated';
    if (p25 && !out.separation && /我[^。]{0,16}为由[^。]{0,4}解除/.test(t) && !(p31 && /(公司|单位|老板|厂里|厂方|用人单位|对方|酒店|店里|学校|医院)[^，。]{0,6}以我/.test(t))) out.separation = 'resigned';   // 第 226 轮：「公司以我泄露商业秘密为由解除合同」是公司解除
    // 变量 P33：其他常见说法（解除通知书、离职申请签没签、人事岗位、钉钉通知、工牌打卡这类材料）
    const p33 = !(root.LA && root.LA.flags) || root.LA.flags.on('P33');
    if (p33 && !out.separation && /(公司|单位|老板|领导|HR|hr|人事)[^。]{0,10}(发|给)[^。]{0,6}解除[^。]{0,6}通知/.test(t)) out.separation = 'company_terminated';
    if (p33 && !out.signed_exit_doc) {
      if (/(让|要|叫|逼)我?签[^，。]{0,6}(离职|解除|辞职|协商)[^，。]{0,4}(协议|申请|书|单)?[^。]{0,6}(我)?(没签|不签|没有签|拒绝)(?!劳动合同|合同)/.test(t) && !/让我?签了/.test(t)) out.signed_exit_doc = 'no';
      else if (/我?签了[^，。]{0,4}(离职申请|离职协议|解除协议|协商解除|离职单|辞职信)/.test(t)) out.signed_exit_doc = 'yes';
      // 第 124 轮：签了「双方没有争议」这类声明、自己写了辞职信（含被逼写的）也算签过离职文件；「还没签任何东西」算没签
      else if (/签了?[^。]{0,10}(声明|承诺书|确认书)[^。]{0,10}(没有?争议|无争议|不再追究|放弃)/.test(t) || /我?(被逼着?|被迫)?(写|交|递|打)了[^，。]{0,4}(辞职信|辞职报告|辞职申请|离职申请)/.test(t)) out.signed_exit_doc = 'yes';
      else if (/(还)?没(有)?签(过)?任何(东西|文件|字)|什么(都|也)没签/.test(t)) out.signed_exit_doc = 'no';
    }
    if (p33 && !out.separation && t.split(/[，。；;]/).some(c => /我(?:就|自己|主动)?(写|交|递)了[^，。]{0,4}(辞职信|辞职报告|辞职申请)/.test(c) && !/被逼|被迫|逼我|让我|叫我|要我/.test(c))) out.separation = 'resigned';   // 第 158 轮：只看说辞职信的那一句
    if (p31 && out.separation === 'company_terminated' && /还没(有)?(正式|真的)?(开|辞|开除|辞退|解除)(?!了)|还没(有)?正式(通知|发)|现在已经是第[^，。]{1,3}个月|现在(还|仍)在(上班|干|岗)|^(?![^。]*(把我|被)(辞|开|裁))[^。]*否则(就)?(要)?(解除|辞退|开除)(?![^，。]{0,3}了)|^(?![^。]*(把我|被)(辞|开|裁))[^。]*(不签|不同意|不接受|不去)[^，。]{0,2}就(要)?(辞退|开除|解除|开|炒)(我)?(?![^，。]{0,3}了)/.test(t) && !/(已经|昨天|上周|上个月|今天)[^，。]{0,6}(被)?(开|辞退|开除|解除)/.test(t)) out.separation = 'still_employed';   // 第 225 轮：「我不签就辞退我」是威胁，还没辞   // 第 217 轮：「说要开除我，还没正式开」
    if (p31 && !out.separation && out.company_offer_n_plus != null && /岗位(被)?(取消|撤销)了|(撤销|取消|裁撤)了[^，。]{0,6}(部门|岗位)|把我列(进|入|到)(了)?[^，。]{0,4}名单|(今天|明天|马上)就(走|离开)|^\s*(公司|厂里|单位)裁员[，, ]+(给了|赔了)/.test(t) && !/(说要|准备|打算|可能|会)[^，。]{0,4}(裁员|取消)/.test(t)) { out.separation = 'company_terminated'; if (/裁员/.test(t) && !out.termination_reason) out.termination_reason = 'layoff'; }   // 第 236 轮：「岗位取消了，给我N+1，今天就走」
    if (p33 && /我(就|也|只)?是(个|一个|一名)?(普通|一线|基层)(的)?(员工|职员|工人|文员|销售|店员)/.test(t)) out.hr_role = 'no';   // 第 145 轮
    if (p33 && /我(就|也|本身)?是(?!通过|被|由|从)[^，。]{0,6}(人事|HR|hr|人力)(?!公司|派|中介|外包)|我(负责|管)[^，。]{0,6}(签合同|劳动合同|人事|招聘)/.test(t)) out.hr_role = 'yes';
    if (out.separation === 'company_terminated') {
      if (p25 && /没有?提前\s*(30|三十)\s*天|没提前\s*(30|三十)\s*天/.test(t)) out.notice_30days = 'no';
      else if (p25 && /提前\s*(30|三十)\s*天[^，。]{0,6}(书面)?通知/.test(t)) out.notice_30days = 'yes';
      if (p31 ? /口头(?!约定|协议|答应|承诺|说好)|当面|电话|叫我?(到|去|进)[^，。]{0,3}办公室|找我谈话?/.test(t) : /口头|当面|电话/.test(t)) out.termination_form = 'oral';   /* 第 187 轮：「把我叫到办公室」是当面说的（后面「钉钉把我踢出群」不是通知方式） */   // 同属 P31（第 160 轮）：「口头约定没有书面合同」说的是合同，不是辞退方式
      else if ((p33 ? /微信|短信|消息|钉钉|企业微信|飞书|工作群|群里/ : /微信|短信|消息/).test(t) && /通知|说/.test(t)) out.termination_form = 'chat';
      else if ((p31 ? /书面|通知书|解除通知/.test(t.replace(/(没有?|没给|未|不给|也没|都没)(?:发|给|出)?(?:过)?(?:我)?(?:任何)?(?:的)?(书面|通知书|解除通知)/g, '，')) : /书面|通知书|解除通知/.test(t)) || (p31 && /邮件|公告|发函|告知函/.test(t))) out.termination_form = 'written';   // 第 196 轮：「也没有书面通知」不是书面
      // 同属 P31：没提微信、书面，只说「主管说/站长说/厂里说…不用来了」的，按口头
      else if (p31 && /(主管|经理|老板|领导|站长|店长|组长|厂里|公司|HR|hr|人事|雇主|东家|老板娘)[^，。]{0,4}(说|讲|告诉我|通知我)/.test(t)) out.termination_form = 'oral';
      if ((p31 ? /没[^，。；]{0,4}理由/ : /没.{0,4}理由/).test(t) || /无理由|没说为什么|没说为啥|没说原因|也没说为/.test(t) || (p31 && /什么理由[也都]?没|任何理由/.test(t))) out.termination_reason = 'none';
      else if (/违纪|违反.*制度/.test(t) || (p31 && /旷工|违规|违反[^，。]{0,4}(规定|纪律|规章)|严重失职|睡岗|打架|偷东西|偷[^，。]{0,4}(东西|货|钱)|盗窃|迟到|早退|不服从|顶撞|顶嘴|酒驾|醉驾|酒后上岗|打架|斗殴|赌博|骂(了)?(领导|老板|主管|经理|客人|顾客)|(跟|和)(领导|老板|主管|经理|客人|顾客)吵(架|了)|泄露|泄密|上班玩手机|上班睡觉|吃回扣|收回扣/.test(t))) out.termination_reason = 'misconduct';
      else if (/不胜任|业绩不达标/.test(t) || (p25 && /不能胜任/.test(t)) || (p31 && /不适合(这个|这份|现在的)?(岗位|工作)|干不好|能力(不行|不足|不够)|末位淘汰|考核不(合格|达标|通过)|绩效(考核)?(不合格|垫底|倒数|最后)|业绩(不好|太差|差|不行|不够|没达到|没完成|没达标)/.test(t))) out.termination_reason = 'incompetence';   // 同属 P31（第 130 轮）：不适合岗位、末位淘汰、考核不合格
      else if (/裁员|经营困难/.test(t) || (p31 && /layoff|lay off|效益不好|经营不善|亏损|部门撤销|岗位撤销|撤岗|业务收缩|降本增效|订单少|没(有)?订单|没活(干)?了|岗位[^，。]{0,2}合并|岗位[^，。]{0,2}取消|把我们[都全]?裁了/.test(t))) out.termination_reason = 'layoff';
      // 同属 P31：试用期「不符合录用条件」是公司给的理由（是否成立要公司举证），按「给了别的理由」
      else if (p31 && /试用期[^，。]{0,6}(没过|不合格|不通过|没通过|考核不过)|不符合录用条件/.test(t)) out.termination_reason = 'other';
      // 同属 P31（第 168 轮）：「嫌我年纪大」「看我不顺眼」也是公司给的（不成立的）理由，按「给了别的理由」
      else if (p31 && /嫌我[^，。]{0,4}(年纪|年龄|岁数|老)|(看我|对我)不顺眼|因为我(怀孕|要生|结婚)/.test(t)) out.termination_reason = 'other';
    }

    if ((p31 ? /没签[^，。；]{0,3}合同|未(与|和|跟)?(本人|我)?签(订)?(书面)?(的)?劳动合同|合同(到现在|至今|一直|始终|从来)(也|都|还)?没(有)?签|合同[^。；]{0,10}(结果|但是|可是|但)(到现在|至今|一直|始终)(也|都|还)?没(有)?签(?![^，。]{0,3}(字|协议))|没(有)?让(我)?签[^，。；]{0,2}合同|没有?给(我)?签[^，。；]{0,2}合同|签合同[^。；]{0,10}(?<!我[^，。]{0,8})(一直|始终|从来|都)[^，。；]{0,3}没(有)?签(?![^，。]{0,3}(字|协议))|(公司|老板|单位|厂里|店里)[^，。]{0,6}(从来|从不|一直|都)不(跟|和|与|给)[^，。]{0,4}签[^，。]{0,2}合同|没有[^，。；]{0,2}合同|未签[^，。；]{0,3}合同|没订[^，。；]{0,3}合同|合同[^，。]{0,3}没签/ : /没签.{0,3}合同|没有.{0,2}合同|未签.{0,3}合同|没订.{0,3}合同|合同[^，。]{0,3}没签/).test(t) ||   /* 第 188 轮：「什么补偿都没有。合同签了」的「没有。合同」跨了句号 */ (p31 && /试用期不签|不签合同是|口头约定|没有(任何)?书面的?(东西|合同|协议)/.test(t))) out.signed_contract = 'no';
    else if (/补签/.test(t)) out.signed_contract = 'later';
    else if (p31 && /(入职|进公司|进厂|上班|干了|做了)[^，。]{0,8}(后|以后|之后)?才(补)?签|才(补)?签(的|了)?(劳动)?合同|过了[^，。]{0,6}才签/.test(t)) out.signed_contract = 'later';   /* 第 179 轮：「入职半年才签」没有「后」也算 */   // 第 129 轮：「入职半年后才签的合同」是补签
    else if (p25 && /(通知|让|要|叫)[^，。]{0,4}我?签[^，。]{0,2}合同/.test(t) && /我[^。]{0,10}(一直)?(没签|不签|没有签)/.test(t) && !(p31 && /(重新|再|改|续)签|重签/.test(t))) { out.signed_contract = 'no'; out.refused_to_sign = 'yes'; }
    else if ((p31 ? /签了[^，。；没未]{0,6}合同|签过[^，。；没未]{0,6}合同|有劳动合同/ : /签了.{0,3}合同|签过.{0,3}合同|有劳动合同/).test(t) ||   /* 第 189 轮：「我签了。合同到期没续」不跨句号 */ (p31 && (/合同[^，。没未不]{0,2}签(过|了|的)/.test(t) || /签(的|了|过)?[^，。没未不]{0,4}电子(劳动)?合同/.test(t)))) out.signed_contract = 'yes';   /* 第 179 轮：电子合同也是书面合同 */   // 同属 P31（第 160 轮）：「合同签过」

    // 同属 P28：「没有欠工资」「没拖欠」「按时发了」不算欠薪。逐句看：有一句真说欠了就算欠；只有否定说法时记成没欠
    const OWED = (!(root.LA && root.LA.flags) || root.LA.flags.on('P38')) ? /欠.{0,8}工资|欠[^，。]{0,8}(工钱|薪水|血汗钱)|(工钱|薪水)[^，。]{0,4}(还欠|没给|没发|不给|欠着)|工资[^，。]{0,3}一直拖|一直拖[^，。]{0,3}工资|(就是|一直|总是|老是)不(发|给)(钱|工资)|拖欠|没发工资|工资没发|欠薪|工资(?!条|单)[^，。]{0,8}还没(发|给)(?!理由|原因|说法|解释|答复|合同(?!签过|签了|签的|也)|补偿|证明)|(个月|天)[^，。]{0,3}(工资)?(没结|没发|没给(?!理由|原因|说法|解释|合同|补偿|证明))|(个月|天)的?(工资|钱|工钱)(一直|都|还|也|到现在)?(没结|没发|没给|没到手|不给)|工资(也|都|还|一直)?没结|不给(我|我们)?发[^，。]{0,8}工资|工资(也|都|还)?(说)?不发了|(提成|奖金|绩效工资|课时费)[^，。]{0,8}(一直|都|也|还)?(没结|没发|没给|不给|不发|不结)(?!理由|原因|说法)|(已经|一共|总共|前前后后)欠(了)?\s*([一二两三四五六七八九十][一二两三四五六七八九十]*[万千]|\d{4,6})|欠(了)?(我|我们)\s*[一二两三四五六七八九十][一二两三四五六七八九十]*[万千](?![^，。]{0,4}(房租|货款|借|贷))|\d{1,2}月(份)?(的)?(工资)?(还|也)?欠(了)?(我)?\s*\d{3,6}|欠(了)?(我|我们)?\s*\d{1,2}月(份)?(的)?(工资)?\s*\d{3,6}|还欠(我|我们)(的)?钱|欠(了)?(我|我们)?[一二两三四五六七八九十半\d]{1,3}个月的?钱|欠(我|我们)的?钱(还)?没(给|还|结)|拖着(没|不)(结|给|发)|扣着[^，。]{0,4}(工资|钱)|(工资|钱)[^，。]{0,4}(押着|扣着)|(开始|以来|起)(就)?(一直)?(没|没有)(发|给)过?(我)?工资|没(发|给)过(我)?(一分)?工资|(老板|公司|包工头|厂里|工头|老板娘)(?:(?!没|不|未|从)[^，。]){0,4}欠了?(我|我们)|工资[^，。]{0,4}(欠了|拖了)|工资[^，。不没]{0,2}还欠(?!条)|拖了[^，。]{0,3}(\d+|[一两二三四五六七八九十半])个?月|工资(?!条|单)[^，。]{0,6}没(发|给)(?!理由|原因|说法|解释|答复|合同(?!签过|签了|签的|也)|补偿|证明)|(只|才)?发了?一半|还差[^，。]{0,3}\d+[^，。]{0,3}没发|还欠(?:我|我们)?[^，。\d]{0,2}\d{3,}|欠了?我们[^，。]{0,12}工资|(?<!如果|要是|万一|假如|担心|怕)(公司|老板|单位|厂里|老板娘)[^，。如要]{0,3}不(给|发)(我|我们)?(工资|钱)(?!条)|(?<!(?:如果|要是|万一|假如|担心|怕)[^，。]{0,6})就?不(给|发)(我)?最后[^，。]{0,4}工资|(不|停)(给我们?|给)?发(工资|钱)|克扣(工资|钱)?|(放假|停工|停产|待岗)[^，。]{0,6}(一分钱|一分|什么钱)[^，。]{0,2}(都|也)?(不给|没给|没发|不发)|(扣|罚)(了)?(我)?(的)?底薪|底薪[^，。]{0,4}被扣|扣(了|掉)(我)?[^，。]{0,4}(的)?工资|(无故|乱|随便|经常)扣(我)?(钱|工资)|(?<!(?:如果|要是|万一|假如|担心|怕)[^，。]{0,6})(不给(我|我们)?结(账|钱|工资)|不给(我|我们)?结[^，。]{0,8}(的)?(钱|工资|工钱)|不结(账|工钱)|账(还|一直|到现在)?没结)|(?<!(?:如果|要是|万一|假如|担心|怕)[^，。]{0,6})(不|停)(给我们?|给)?发提成|提成[^，。]{0,4}(没发|不给|没给|一直拖|拖着|欠着)/ : /欠.{0,8}工资|拖欠|没发工资|工资没发|欠薪/, p28 = !(root.LA && root.LA.flags) || root.LA.flags.on('P28');
    const owedClauses = t.split(/[。，,；;！!？?]/).filter(c => OWED.test(c) && !(p28 && /(同事|朋友|别人|他|她|家人|老公|老婆|室友)的?$/.test(c.slice(0, c.match(OWED).index))));
    const owedReal = !p28 ? owedClauses.length > 0 : owedClauses.some(c => { const m = c.match(OWED); if (/(同事|朋友|别人|他|她|家人|老公|老婆|室友)的?$/.test(c.slice(0, m.index))) return false; return !/(没有?|不|未|从不|从没|从来没)$/.test(c.slice(0, m.index)) || /拖欠了|欠了/.test(c); });
    if (p28 && !owedReal && (owedClauses.length || /按时(发|足额)|工资都(按时)?发了|工资照发/.test(t))) out.wages_owed = 'no';
    if (owedReal) {
      out.wages_owed = 'yes';
      const cn = { 一: 1, 两: 2, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
      // 先找挨着「欠」「没发」的月数，避免把「工资 7000 一个月」当成欠了一个月
      const mlFirst = (!(root.LA && root.LA.flags) || root.LA.flags.on('P38')) && t.match(/((?:(?:\d{1,2}|十[一二]|[一二三四五六七八九十])月(?:份)?[、和与及跟,，]?){2,})(?:份)?的?工资[^，。]{0,3}(都|也)?(没发|没给|一直拖|拖着|不给|不发|欠着)/);   // 同属 P38（第 160 轮）：说了具体哪几个月没发，以月份个数为准
      const months = mlFirst ? [null, String((mlFirst[1].match(/(\d{1,2}|十[一二]|[一二三四五六七八九十])月/g) || []).length)] : t.match(/(?:欠|拖|没发)[^，。\d]{0,4}(\d+|[一两二三四五六七八九十])\s*个月/) || t.match(/(\d+|[一两二三四五六七八九十])\s*个月[^，。]{0,4}(?:工资)?(?:没发|没给|欠)/) || ((!(root.LA && root.LA.flags) || root.LA.flags.on('P38')) ? (t.match(/((?:(?:\d{1,2}|十[一二]|[一二三四五六七八九十])月(?:份)?[、和与及跟,，]?){2,})(?:份)?的?工资[^，。]{0,3}(都|也)?(没发|没给|一直拖|拖着|不给|不发|欠着)/) ? null : [...t.matchAll(/(\d+|[一两二三四五六七八九十])\s*个月/g)].find(m => !/(入职|干了|做了|工作了|试用期|上班|进厂|进公司|待了)[^，。]{0,3}$/.test(t.slice(Math.max(0, m.index - 6), m.index)) && !/^(后|以后|之后|才|试用|干|上|做|大概|左右|\d|[一二两三四五六七八九十])/.test(t.slice(m.index + m[0].length)))) : t.match(/(\d+|[一两二三四五六七八九十])\s*个月/));   // 同属 P38（第 160 轮）：「入职三个月后才补签」的三个月不是欠薪月数
      if (months && /欠|没发|拖/.test(t)) out.wages_owed_months = cn[months[1]] || +months[1];
      else if ((!(root.LA && root.LA.flags) || root.LA.flags.on('P38')) && /(欠|拖)[^，。]{0,4}半年|半年[^，。]{0,4}(工资)?(没发|没给)/.test(t)) out.wages_owed_months = 6;
      // 同属 P38：「10月和11月的工资都没发」数月份
      const ml = (!(root.LA && root.LA.flags) || root.LA.flags.on('P38')) && !out.wages_owed_months && t.match(/((?:(?:\d{1,2}|十[一二]|[一二三四五六七八九十])月(?:份)?[、和与及跟,，]?){2,})(?:份)?的?工资[^，。]{0,3}(都|也)?(没发|没给|一直拖|拖着|不给|不发|欠着)/);
      if (ml) out.wages_owed_months = (ml[1].match(/(\d{1,2}|十[一二]|[一二三四五六七八九十])月/g) || []).length;
      // 同属 P38：「还差4000没发」「还欠4000」
      const rest = (!(root.LA && root.LA.flags) || root.LA.flags.on('P38')) && t.match(/还(?:差|欠)[^\d，。]{0,3}(\d+(?:\.\d+)?)(万)?(?!\s*(?:个|年|月|天|号|日))[^，。]{0,3}(?:没发|没给|元|块|$)/);
      if (rest) out.wages_owed_amount = parseFloat(rest[1]) * (rest[2] ? 10000 : 1);   // 同属 P38：「拖欠了半年工资」
      const per = (p32 ? tw : t).match(p31 ? /每(?:个)?月[^\d，。；]{0,6}(\d+(?:\.\d+)?)\s*(万)?(?!\s*(?:号|日|天|个|年|月))/ : /每(?:个)?月[^\d]{0,6}(\d+(?:\.\d+)?)\s*(万)?/);   // 第 231 轮：「每月九千，上个月20号」的 20 不是每月欠薪   // 同属 P32/P45：期望工资、退休金的「每月」不算欠付
      if (per && out.wages_owed_months) out.wages_owed_per_month = parseFloat(per[1]) * (per[2] ? 10000 : 1);
      let owed = t.match(/(?:一共|总共|合计|共)?欠[^\d个]{0,6}(\d+(?:\.\d+)?)\s*(万)?\s*(?:元|块)/) || t.match(/(?:一共|总共|合计|共)欠[^\d]{0,4}(\d+(?:\.\d+)?)\s*(万)?(?!\s*个月)/) || ((!(root.LA && root.LA.flags) || root.LA.flags.on('P38')) && t.match(/欠(?:了)?(?:我|我们)?(?:(?:(?!个月)[^\d，。一二两三四五六七八九十万千百])|半个月){0,6}工资[^\d，。一二两三四五六七八九十]{0,2}(\d+(?:\.\d+)?)\s*(万)?(?![\d.]|\s*(?:个|年|月|天|号|日))/));   // 同属 P38（第 173 轮）：「还欠我半个月工资1500」
      if (owed && parseFloat(owed[1]) < 100 && !owed[2]) owed = null;
      if (owed) out.wages_owed_amount = parseFloat(owed[1]) * (owed[2] ? 10000 : 1);
      // 同属 P38：「一共一万二」「总共欠了两万五」这种中文数字的欠薪总数
      else if ((!(root.LA && root.LA.flags) || root.LA.flags.on('P38'))) {
        const co = t.match(/(?:一共|总共|合计|共计)(?!(?:就|才|只)?(?:拿|发了|赚|挣|领|收|给了|到手))(?:欠了?|是|有)?[^\d，。]{0,2}?([一二两三四五六七八九十][一二两三四五六七八九十万千百零]*[万千])([一二两三四五六七八九])?(?![个月天年])/) || t.match(/欠(?:了)?(?:我|我们)?(?:差不多|大概|大约|将近|快|足足)?[^\d，。]{0,2}?([一二两三四五六七八九十][一二两三四五六七八九十万千百零]*[万千百])([一二两三四五六七八九])?(?:块|元)/) || (p31 && t.match(/欠(?:了)?(?:我|我们)?[^\d，。一二两三四五六七八九十]{0,1}(?:[一二两三四五六七八九十]个(?:半)?月)?(?:的)?工资[^\d，。一二两三四五六七八九十]{0,2}([一二两三四五六七八九十][一二两三四五六七八九十万千百零]*[万千])([一二两三四五六七八九])?(?![个月天年])/));   // 第 192 轮：「欠了我两个月工资一万六」
        const co2 = !co && p31 && t.match(/欠[^，。]{0,10}[，,]\s*(?:大概|大约|差不多|一共|总共|合计)(?:是|有)?([一二两三四五六七八九十][一二两三四五六七八九十万千百零]*[万千])([一二两三四五六七八九])?(?:块|元)?(?=[，。；]|$)/);   // 第 207 轮：「工资还欠一个半月，大概九千」
        if (co2) { const v = cnMoney(co2[1] + (co2[2] || '')); if (v >= 100) out.wages_owed_amount = v; }
        const co3 = !co && !co2 && p31 && t.match(/我(?:一个人|自己|个人|的)(?:的)?(?:是|有|被欠了?|欠了?)([一二两三四五六七八九十][一二两三四五六七八九十万千百零]*[万千])([一二两三四五六七八九])?(?![个月天年])/);   // 第 220 轮：「欠了我们二十几个人三个月工资，我一个人是一万八」
        if (co3) { const v = cnMoney(co3[1] + (co3[2] || '')); if (v >= 100) out.wages_owed_amount = v; }
        const co5 = !co && !co2 && !co3 && p31 && t.match(/(?:欠(?:了)?(?:我|我们)|(?:已经|一共|总共)欠(?:了)?)\s*([一二两三四五六七八九十][一二两三四五六七八九十百零]*[万千])([一二两三四五六七八九])?(?:多)?(?:块|元)?(?=[，。；！？]|$|跑|没|不|还|了|啊|呢|就)/);   // 第 242 轮：「包工头欠我两万八跑了」
        if (co5 && !out.wages_owed_amount) { const v = cnMoney(co5[1] + (co5[2] || '')); if (v >= 100) out.wages_owed_amount = v; }
        const co4 = !co && !co2 && !co3 && p31 && t.match(/(?:个月|月)的?(?:工资|工钱|钱)(?:一共|总共)?[^\d，。一二两三四五六七八九十]{0,1}([一二两三四五六七八九十][一二两三四五六七八九十万千百零]*[万千])([一二两三四五六七八九])?(?:块|元)?(?:都|也|还|一直)?(?:没发|没给|没结|未发|不给)/);   // 第 237 轮：「三个月工资两万七没发」
        if (co4) { const v = cnMoney(co4[1] + (co4[2] || '')); if (v >= 100) out.wages_owed_amount = v; }
        const co6 = !co && !co2 && !co3 && !co4 && p31 && t.match(/(?:提成|工资|工钱|奖金|课时费)(?:一共|总共|还有)?[^\d，。一二两三四五六七八九十]{0,1}([一二两三四五六七八九十][一二两三四五六七八九十万千百零]*[万千])([一二两三四五六七八九])?(?:多)?(?:块|元)?(?:都|也|还|一直)?(?:没发|没给|没结|未发|不给)/);   // 第 244 轮：「提成两万多没给」
        if (co6 && !out.wages_owed_amount) { const v = cnMoney(co6[1] + (co6[2] || '')); if (v >= 100) out.wages_owed_amount = v; }
        if (co) { const v = cnMoney(co[1] + (co[2] || '')); if (v > 0) out.wages_owed_amount = v; }
      }
      // 变量 P38：按月说的欠薪（「7月工资欠了8000，8月欠了6000」「4月工资6000还没发」），各月相加
      if ((!(root.LA && root.LA.flags) || root.LA.flags.on('P38')) && !out.wages_owed_amount) {
        const byMonth = {};
        for (const c0 of t.split(/[，,；;。]/)) {
          const c = p31 ? c0.replace(/(十[一二]|[一二三四五六七八九十])月(?:份)?(?=[^\d]{0,4}(?:\d|[一二两三四五六七八九][千万]))/g, (x, m) => `${cnNum(m)}月`) : c0;
          // 第 177 轮：同一句里每个月都记（「10月的8000和11月的4000都没发」原来只记 10 月）；整句只有「11月4000」、前面已说欠薪的也记（追问欠多少时答「10月8000，11月4000」）
          const pure = (/^\s*\d{1,2}月(?:份)?(?:的)?(?:工资)?\s*\d{3,6}(?:\.\d+)?\s*(?:万)?(?:元|块)?\s*$/.test(c) || (p31 && /^\s*(?:\d{1,2}月(?:份)?(?:的)?(?:工资)?\s*(?:\d{3,6}|[一二两三四五六七八九][千万][一二三四五六七八九]?)\s*(?:元|块)?[、和]?\s*){1,12}$/.test(c))) && OWED.test(t);
          for (const m of [...c.matchAll(p31 ? /(?<!\d)(\d{1,2})月(?:份)?(?:的)?(?:工资)?[^\d一二两三四五六七八九]{0,6}?(?:(\d{3,6}(?:\.\d+)?)\s*(万)?|([一二两三四五六七八九][千万][一二三四五六七八九]?))/g : /(?:^|[^\d])(\d{1,2})月(?:份)?(?:的)?(?:工资)?[^\d]{0,6}?(\d{3,6}(?:\.\d+)?)\s*(万)?/g)].slice(0, 12))
            if (+m[1] >= 1 && +m[1] <= 12 && (/欠|没发|没给|未发|没结/.test(c) || pure)) byMonth[m[1]] = m[4] ? cnMoney(m[4]) : parseFloat(m[2]) * (m[3] ? 10000 : 1);   // 第 241 轮：「十月份八千十一月份四千」
        }
        const ms = Object.keys(byMonth);
        if (ms.length) { out.wages_owed_amount = ms.reduce((a, k) => a + byMonth[k], 0); if (!out.wages_owed_months) out.wages_owed_months = ms.length; delete out.wages_owed_per_month; }
      }
    }

    // 日期
    // 入职日期：紧挨着「入职、开始上班」的日期，没有就取第一个；补签日期：紧挨着「补签」的；离职日期：剩下的最后一个
    // 「去年3月」「今年2月」换成具体年份再找日期
    const yNow = +(today || new Date().toISOString()).slice(0, 4);
    // 同属 P31：「七月份」「3月份」「23年的3月」先规整成「7月」「3月」「23年3月」
    if (p31) t = t.replace(/(年)的(?=[\d一二三四五六七八九十]{1,3}月)/g, '$1').replace(/([一二三四五六七八九十]{1,3})月份?/g, (m, c) => { const n = cnNum(c); return n >= 1 && n <= 12 ? `${n}月` : m; }).replace(/(\d{1,2})月份/g, '$1月');
    // 同属 P31（第 127 轮）：「11月底」「月初」「2022年下半年」「今年双十一」「2021年国庆」规整成具体日期（年份前缀才认节日，避免「国庆值班」被当成日期）
    // 同属 P31（第 178 轮）：「3月中旬」「前年春节后」「去年年中」「22/3/15」
    if (p31) t = t.replace(/(\d{1,2})月(上旬|中旬|下旬)/g, (m, mo, w) => `${mo}月${{ 上旬: 5, 中旬: 15, 下旬: 25 }[w]}日`).replace(/(\d{2,4}年|今年|去年|前年)(春节|过年|过完年)/g, '$12月').replace(/(\d{2,4}年|今年|去年|前年)年?中(?![旬国秋午])/g, (m, y) => /年中$/.test(m) || /^(今年|去年|前年)$/.test(y) ? `${y}7月` : m).replace(/(^|[^\d\/])(\d{2})\/(\d{1,2})\/(\d{1,2})(?![\d\/])/g, (m, pre, yy, mo, d) => +yy <= yNow % 100 + 1 ? `${pre}20${yy}年${mo}月${d}日` : m);
    if (p31) t = t.replace(/(\d{1,2})月(底|末|初|中)(?![旬])/g, (m, mo, w) => +mo >= 1 && +mo <= 12 ? `${mo}月${w === '初' ? 1 : w === '中' ? 15 : [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1]}日` : m)
      .replace(/(\d{2,4}年|今年|去年|前年)(上半年|年初|开年)/g, '$11月').replace(/(\d{2,4}年|今年|去年|前年)(下半年)/g, '$17月').replace(/(\d{2,4}年|今年|去年|前年)(年底|年末)/g, '$112月').replace(/(\d{2,4}|今|去|前)年(底|末)/g, '$1年12月').replace(/(\d{2,4}|今|去|前)年初/g, '$1年1月')
      .replace(/(\d{2,4}年|今年|去年|前年)(国庆节?|十一假期)/g, '$110月1日').replace(/(\d{2,4}年|今年|去年|前年)(双十一|双11)/g, '$111月11日').replace(/(\d{2,4}年|今年|去年|前年)(元旦)/g, '$11月1日').replace(/(\d{2,4}年|今年|去年|前年)(五一|劳动节)/g, '$15月1日');
    t = t.replace(/(前年|去年|今年)(\d{1,2})月/g, (m, w, mo) => `${yNow - { 前年: 2, 去年: 1, 今年: 0 }[w]}年${mo}月`);
    if (p31) t = t.replace(/(^|[^\d])(\d{2})年(\d{1,2})月/g, (m, pre, yy, mo) => +yy <= yNow % 100 + 1 ? `${pre}20${yy}年${mo}月` : m);
    // 同属 P31：「11月30日辞职」没说年份，按今年；比今天晚就按去年
    if (p31) t = t.replace(/(^|[^\d年.\/\-])(\d{1,2})月(\d{1,2})[日号](?![^，。]{0,2}发(?!了|出|来|邮件|微信|短信|通知|消息|信息|函|书面))/g, (m, pre, mo, d, off, all) => { const iso0 = `${yNow}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`, td = (today || new Date().toISOString()).slice(0, 10); const soon = iso0 > td && (Date.parse(iso0) - Date.parse(td)) / 864e5 <= 62 && /^[^，。]{0,4}(解除|终止|离职|到期|生效|走人|最后一天)/.test(all.slice(off + m.length)) && /通知|说|要|将|定/.test(all.slice(Math.max(0, off - 12), off)); const y = iso0 > td && !soon ? yNow - 1 : yNow; return `${pre}${y}年${mo}月${d}日`; });   // 第 193 轮：「11月20日发了书面通知说12月20日解除」后一个是今年即将到来的日子，不往前推一年
    const found = [...t.matchAll(/(\d{4})[年\-./](\d{1,2})(?:[月\-./](\d{1,2})日?)?/g)].filter(m => +m[1] >= 1970 && +m[1] <= yNow + 1 && +m[2] >= 1 && +m[2] <= 12 && (!m[3] || (+m[3] >= 1 && +m[3] <= 31)) && (!p31 || !m[3] || new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).getUTCDate() === +m[3])).map(m => ({ date: iso(+m[1], +m[2], m[3] ? +m[3] : 1), after: t.slice(m.index + m[0].length, m.index + m[0].length + 10), before: t.slice(Math.max(0, m.index - 10), m.index), at: m.index + m[0].length }));
    // 同属 P31：「2023年5月到2025年11月在公司上班」——区间的前一个是入职，原来「上班」挨着后一个，被认成入职，前后颠倒
    const rangeHit = p31 && found.find((x, i) => i + 1 < found.length && /^[月日号]?\s*(到|至|—|－|~|～)\s*\d/.test(x.after));
    const startHit = rangeHit || found.find(x => (p31 ? /^[^，。；;]{0,4}(入职|开始|进厂|进公司|上班|来的|进的(公司|厂|单位)|进去的?|进来的?)/ : /^[^，。]{0,4}(入职|开始|进厂|进公司|上班|来的)/).test(x.after) && !(p31 && /^[月日号]?[^，。；;]{0,2}(被|辞退|开除|离职|解除|把我|别来|不用来|辞职|裁)/.test(x.after)) && !(p31 && /^[月日号]?[^，。；;]{0,4}开始(?!上班|干|工作|做|入职|在|进)[^，。；;]{0,8}(停产|停工|半停|放假|没发|不发|少发|拖|欠|降薪|减产|待岗)/.test(x.after)));   // 第 159 轮：「11月20日被开了入职三个月后才补签」的日期是离职
    const signHit = found.find(x => /^[^，。]{0,6}补签/.test(x.after));
    // 同属 P31：「2024年12月签的合同」是签合同的日子，不是入职；「2020年入职」只说了年份，不拿后面的日期顶替入职日
    const signLike = x => p31 && /^[月日号]?[^，。]{0,2}签/.test(x.after);
    const yearOnlyStart = p31 && /(^|[^\d])\d{4}年(?!\d)[^，。]{0,2}(入职|进的?(公司|厂|单位)|开始上班)/.test(t);
    const cands = found.filter(x => !signLike(x) && !(p31 && found.length >= 2 && /^[月日号]?(份)?([、和及与，,]\s*\d{1,2}月(份)?){1,11}[^，。]{0,8}的?工资/.test(x.at != null ? t.slice(x.at, x.at + 40) : x.after)) && !(p31 && /^[月日号]?[^，。；;]{0,4}开始(?!上班|干|工作|做|入职|在|进)[^，。；;]{0,8}(停产|停工|半停|放假|没发|不发|少发|拖|欠|降薪|减产|待岗)/.test(x.after) && found.length >= 2));   // 第 229 轮：「去年十一月开始厂里就半停产」不是入职日
    const leaveAfter = x => (p31 ? /^[月日号]?[^，。]{0,4}(被|辞退|开除|离职|解除|把我|别来|不用来|辞职|裁)|^[月日号]?(份)?(干脆|直接|就|突然)[^，。]{0,4}(别来|不用来|辞退|开除|裁)|^[月日号]?[^，。]{0,8}提出(解除|离职|辞职)/ : /^[月日号]?[^，。]{0,4}(被|辞退|开除|离职|解除|把我|别来|不用来|辞职|裁)/).test(x.after);
    const startD = startHit || (yearOnlyStart ? null : !p31 ? (found.length ? found[0] : null) : cands.length >= 2 ? cands[0] : cands.length === 1 && !leaveAfter(cands[0]) ? cands[0] : null);
    if (startD && (startHit || /入职/.test(t) || found.length >= 2)) out.start_date = startD.date;
    if (signHit && signHit !== startD) out.contract_signed_date = signHit.date;
    // 同属 P31：「2025年3月入职，9月补签」补签只说了月份，按入职那年（比入职月早就算第二年）
    if (p31 && !out.contract_signed_date && startD) { const sm = t.match(/(?:^|[^\d年])(\d{1,2})月[^，。]{0,2}补签/); if (sm && +sm[1] >= 1 && +sm[1] <= 12) { const [sy, smo] = startD.date.split('-').map(Number); out.contract_signed_date = iso(+sm[1] >= smo ? sy : sy + 1, +sm[1], 1); } }
    if (p31 && out.contract_signed_date && out.signed_contract === 'no' && /补签/.test(t) && /我签了|签了(合同)?$|已经签|后来签/.test(t)) out.signed_contract = 'later';   // 第 243 轮：「没签合同…11月让我补签合同…我签了」
    // 同属 P33：「6月1日书面通知我，7月1日解除合同」——通知日到解除日满 30 天算提前 30 天书面通知，不满算没有
    if (p33 && !out.notice_30days && out.separation === 'company_terminated') {
      const nHit = found.find(x => /^[^，。]{0,3}书面通知/.test(x.after) || (/书面/.test(x.before.split(/[，。]/).pop()) && /^[^，。]{0,3}通知/.test(x.after)));
      const eHit = nHit && found.find(x => x.date > nHit.date && /^[^，。]{0,3}(解除|离职|正式离职|最后一天)/.test(x.after));
      if (eHit) out.notice_30days = (Date.parse(eHit.date) - Date.parse(nHit.date)) / 864e5 >= 30 ? 'yes' : 'no';
      if (nHit && !startHit && out.start_date === nHit.date) delete out.start_date;   // 通知日不是入职日
    }
    const rest = found.filter(x => x !== startD && x !== signHit && !signLike(x) && !(p31 && found.length >= 2 && !cands.includes(x)) && !/^[^，。]{0,2}(工资|的工资)/.test(x.after) && !(p31 && /^月?(份)?(的时候|时|那会儿?)?我?(发现|查出|检查出)?(怀孕|怀上|生病|住院|生孩子|结婚|受伤|做手术|休产假)/.test(x.after)) && !(p31 && /^[^，。]{0,3}(到期|期满)/.test(x.after) && /继续(上班|干|工作|做)|接着(干|上班|做)/.test(t)));   // 第 192 轮：「今年8月合同到期了，我就继续上班」到期日不是离职日（到期不续签的仍按到期日）
    if (startD && rest.length) out.end_date = rest[rest.length - 1].date;
    // 同属 P31：「12月1号开始上班，干到今年5月20号」——没说年份的入职日按今年算出来晚于离职日，往前推一年
    if (p31 && out.start_date && out.end_date && out.start_date > out.end_date && startD && !/\d{4}年$/.test(startD.before) && !new RegExp(out.start_date.slice(0, 4) + '年' + (+out.start_date.slice(5, 7)) + '月').test(origT)) out.start_date = (+out.start_date.slice(0, 4) - 1) + out.start_date.slice(4);
    // 同属 P31：只有一个日期、且同一句里说的是辞退/离职（「被辞退那天是11月21号」），算离职日期
    const LEAVE = /辞退|开除|离职|最后一天|解除|别来|不用来|走的|辞职|被开|裁员|被裁|把我开了|把我辞了/;
    if (p31 && !out.end_date && !out.start_date && cands.length === 1 && !startHit && out.separation && out.separation !== 'still_employed') {
      const x = cands[0], near = x.before.split(/[，。,；;]/).pop() + (p31 && x.at != null ? t.slice(x.at, x.at + 30) : x.after).split(/[，。,；;]/)[0];   // 第 202 轮：「11月30日公司以严重违反规章制度为由与我解除劳动合同」解除在 10 个字以外
      if (LEAVE.test(near) && (leaveAfter(x) || !/入职|进(的)?(公司|厂)|开始上班/.test(near))) out.end_date = x.date;   // 第 162 轮：日期后面紧跟「被开了」就是离职日，后面再说「入职三个月后才补签」不影响
    }

    const ref = today || new Date().toISOString().slice(0, 10);
    if (!out.end_date && out.separation && out.separation !== 'still_employed' && !(p31 && out.separation === 'mutual' && /还没签|没签字|还没同意|没答应/.test(t))) {   // 同属 P31：协商解除还没签，「上周」是谈话的日子，不是离职日
      const lmd = p31 && t.match(/(?:上个?月|这个月|本月)([0-9]{1,2}|[一二三四五六七八九十]{1,3})[号日]/);   // 第 169 轮：「上个月10号被辞退」原来只记到 11 月 1 日
      const lmdN = lmd ? cnNum(lmd[1]) : NaN;
      if (lmd && lmdN >= 1 && lmdN <= 31) { const base = /上/.test(lmd[0]) ? addMonths(ref, -1) : ref; const [by, bm] = base.split('-').map(Number); const dim = new Date(Date.UTC(by, bm, 0)).getUTCDate(); out.end_date = iso(by, bm, Math.min(lmdN, dim)); }
      else if (p31 && /上个?月(月)?(底|末)/.test(t)) { const [by, bm] = addMonths(ref, -1).split('-').map(Number); out.end_date = iso(by, bm, new Date(Date.UTC(by, bm, 0)).getUTCDate()); }   // 第 188 轮：「上个月月底」
      else if (/上个月|上月/.test(t)) out.end_date = addMonths(ref, -1).slice(0, 8) + '01';
      else if (p31 && /大前天/.test(t)) out.end_date = addDays(ref, -3);
      else if (p31 && /前天/.test(t)) out.end_date = addDays(ref, -2);   // 第 202 轮：「昨天」「前天」原来都记成今天
      else if (p31 && /昨天/.test(t) && !/今天|刚刚/.test(t)) out.end_date = addDays(ref, -1);
      else if (/今天|昨天|这周|本周|刚刚/.test(t)) out.end_date = ref;
      else if (p31 && /大前天/.test(t)) out.end_date = addDays(ref, -3);   // 第 143 轮
      else if (p31 && /上上(周|星期|礼拜)/.test(t)) out.end_date = addDays(ref, -14);
      else if (p31 && /前天/.test(t)) out.end_date = addDays(ref, -2);
      else if (p31 && /(上周|上个?星期|上个?礼拜)[一二三四五六日天1-7]/.test(t)) { const wd = '一二三四五六日天1234567'.indexOf(t.match(/(?:上周|上个?星期|上个?礼拜)([一二三四五六日天1-7])/)[1]); const x = wd >= 0 && wd <= 6 ? wd : wd === 7 ? 6 : wd - 8; const d = new Date(ref + 'T00:00:00Z').getUTCDay(); out.end_date = addDays(ref, -((d + 6) % 7) - 7 + x); }   // 第 127 轮：「上周五」按日历算
      else if (p31 && /上周|上个?星期|上个?礼拜/.test(t)) out.end_date = addDays(ref, -7);   /* 第 188 轮：「上个礼拜」 */
      else if (p31 && new RegExp(`(?:离职|辞职|被辞退|被开|走了)[^，。\\d]{0,3}${N}(个月|年)(半)?了`).test(t)) {   // 「离职三个月了」按今天往前推
        const lm = t.match(new RegExp(`(?:离职|辞职|被辞退|被开|走了)[^，。\\d]{0,3}${N}(个月|年)(半)?了`)); const n = cnNum(lm[1]);
        if (!isNaN(n)) out.end_date = addMonths(ref, -Math.round(lm[2] === '年' ? n * 12 + (lm[3] ? 6 : 0) : n));
      }
    }
    const dur = t.match(new RegExp(`(?:做了|干了|工作了|上了${p31 ? '|入职|上班' : ''})${p31 ? '(?:整整|足足|快|近|将近|差不多)?' : ''}${N}${p31 ? '多?' : ''}年(?:${p31 ? '零?' : ''}${N}个?月)?`)) || t.match(new RegExp(`(?:做了|干了|工作了${p31 ? '|入职' : ''})${N}${p31 ? '个多?' : '个'}月`));
    if (dur && !out.start_date && !(p31 && /^(后|以后|之后|才)/.test(t.slice(dur.index + dur[0].length)))) {   // 同属 P31：「入职半年后才签」不是入职半年
      const isYear = dur[0].includes('年');
      const months = isYear ? Math.round(cnNum(dur[1]) * 12 + (dur[2] ? cnNum(dur[2]) : 0) + (p31 && !dur[2] && t.slice(dur.index + dur[0].length).startsWith('半') ? 6 : 0)) : cnNum(dur[1]);
      const end = out.end_date || ref;
      if (!isNaN(months)) out.start_date = addMonths(end, -months);
      // 同属 P31（第 224 轮）：「2017年进厂，干了八年」只说了入职年份，按工龄推出的年份对不上时不猜，留给追问
      const yo = yearOnlyStart && origT.match(/(?:^|[^\d])(\d{4})年(?!\d)[^，。]{0,2}(?:入职|进的?(?:公司|厂|单位)|开始上班)/);
      if (yo && out.start_date && out.start_date.slice(0, 4) !== yo[1]) delete out.start_date;
    }
    // 同属 P31：「三年前入职」「两年前进的公司」按今天往前推（不是按离职日）
    const ago = p31 && !out.start_date && t.match(new RegExp(`${N}(年|个月)多?(半)?前(?:入职|进|来|开始)`));   // 第 178 轮：「三年多前」按三年
    if (ago) { const n = cnNum(ago[1]); if (!isNaN(n)) out.start_date = addMonths(ref, -Math.round(ago[2] === '年' ? n * 12 + (ago[3] ? 6 : 0) : n)); }

    const ot = t.match(/(?:其中|里面|含|包括)[^\d，。]{0,6}(\d+(?:\.\d+)?)[^，。\d]{0,4}加班费/) || t.match(p32 ? /加班费(?:每月|一个月|大概|有|是)*(\d+(?:\.\d+)?)(?![\d.]*(?:月|日|号|年|天|个))/ : /加班费(?:每月|一个月|大概|有|是)*(\d+(?:\.\d+)?)/);   // 同属 P32（第 153 轮）：「没加班费11月20日被开了」的 11 不是加班费
    if (ot && out.monthly_wage && +ot[1] < out.monthly_wage) out.monthly_overtime = +ot[1];
    if (/加班/.test(t) && !out.monthly_overtime && !(p33 && !/加班[^，。]{0,4}(没|不)[^，。]{0,4}(给|发|算)|(没|不)[^，。]{0,4}(给|发|算)[^，。]{0,4}加班/.test(t) && /(不|没|没有|从不|从没|很少|不用)加(过)?班(?!费|工资)/.test(t))) issues.push('overtime');
    // 同属 P33（第 125 轮）：没说「加班」二字的加班：周末、节假日上班没调休没钱，996、单休大小周没钱
    else if (p33 && !out.monthly_overtime && (/(周末|双休|休息日|节假日|法定假|过年|国庆|春节)[^。]{0,8}(上班|干活|值班)[^。]{0,12}(没|不)(有|给)?[^，。]{0,3}(调休|补休|钱|工资|补贴)/.test(t) || /(?<![\d年.\/\-])(996|007)(?![\d年])|一天干?(十二|12|十四|14)个?小时/.test(t))) issues.push('overtime');
    if (/年假/.test(t)) issues.push('annual_leave');
    // 社保：说没交才算一个问题；说交了的，是证明劳动关系的材料
    if (((!(root.LA && root.LA.flags) || root.LA.flags.on('P31')) && /放弃(缴纳|交|缴|购买|买)?(社保|五险|社会保险)|(社保|五险)[^，。]{0,4}(折现|发现金|打到工资里)/.test(t)) || /(没|没有|未|不|少|断)(给我)?(交|缴|买)(过)?(社保|五险)|(没|没有|未|不)(给|帮)(我们?|员工|大家)?(交|缴|买)(过)?(社保|五险)|(社保|五险)[^，。交缴买]{0,2}(也|都)没有|(社保|五险)[^，。]{0,4}(没|没有|未|不)(交|缴|买)|没有?(社保|五险)/.test(t) || (p33 && /(社保|五险)[^，。]{0,6}(按|是)?(最低|最少)(档|基数|标准)|没(按|有按)[^，。]{0,4}(实际|真实)?工资[^，。]{0,4}(交|缴)/.test(t))) issues.push('social_insurance');   // 同属 P33（第 125 轮）：按最低档交、没按实际工资交
    else if ((p31 ? /(?<![没不未])(有|交了|缴了|交过|买了)(社保|五险)|(?<![没不未])(有|给|帮)(我)?(交|缴|买)(了)?(社保|五险)/ : /(有|交了|缴了|交过|买了)(社保|五险)|(有|给|帮)(我)?(交|缴|买)(了)?(社保|五险)/).test(t) || /(社保|五险)[^，。]{0,3}(有交|交了|有缴|一直交)/.test(t)) out.labor_proof = 'social';
    // 同属 P33：没提社保时，按工资流水 > 工牌考勤 > 只有工作群的顺序认能证明劳动关系的材料
    else if (p33 && /公司(账户|账号|对公)?[^，。]{0,4}(转|发|打)[^，。]{0,4}工资|工资[^，。]{0,3}公司(账户|账号|对公)[^，。]{0,4}(转|发|打)|银行代发|工资流水|工资条/.test(t) && !/(没有?|不|从不)[^，。]{0,4}(工资流水|工资条)|(工资流水|工资条)[^，。]{0,4}(还没|没有?|不给)|(不|没|没有|停)(给我|给)?(发|转|打)工资/.test(t)) out.labor_proof = 'payroll';
    else if (p33 && /工牌|工作证|考勤|打卡/.test(t) && !/(没有?|不让|不给|不用|取消)[^，。]{0,4}(工牌|工作证|考勤|打卡)|(工牌|工作证)[^，。]{0,3}(被)?(收走|收回|没收|交回|上交|交了)/.test(t)) out.labor_proof = 'badge';
    else if (p33 && /只有[^，。]{0,6}(工作群|群聊|聊天)/.test(t)) out.labor_proof = 'chat';
    // 同属 P33：交了公积金和社保一样能证明劳动关系；「什么证据都没有」记成没有材料
    else if (p33 && /(交了|缴了|有|交过|给我交)[^，。]{0,2}公积金/.test(t) && !/没(交|缴|有)[^，。]{0,2}公积金/.test(t)) out.labor_proof = 'social';
    else if (p33 && /什么(证据|材料|凭证)都没有|(手上|手里)什么都没有|没有任何(证据|材料|凭证)|啥证据都没有/.test(t)) out.labor_proof = 'none';
    if (/受伤|工伤|摔伤|砸伤|骨折|职业病/.test(t) || ((!(root.LA && root.LA.flags) || root.LA.flags.on('P31')) && /(干活|上班|工作|操作)[^，。]{0,6}(压伤|割伤|烫伤|扭伤|夹伤|碰伤|伤到|弄伤|被[^，。]{0,4}(压|砸|夹|割|轧|卷)(伤|断|了))|(手|脚|腿|腰|手指|胳膊)[^，。]{0,2}被[^，。]{0,4}(压|砸|夹|割|轧|卷)/.test(t))) issues.push('work_injury');   /* 第 193 轮：「干活时手被机器压伤了」 */
    if (/外卖|骑手|网约车|跑腿|平台派单|平台接单|外包/.test(p31 ? t.replace(/(转岗|调|转|调岗|分流)到外包/g, '') : t) || ((!(root.LA && root.LA.flags) || root.LA.flags.on('P33')) && /滴滴|货拉拉|闪送|代驾|饿了么|美团众包|快狗/.test(t))) issues.push('platform_work');   // 同属 P33（第 137 轮）：平台名
    if (/劳务派遣|派遣/.test(t) || (p31 && /(人力|劳务|中介)公司[^，。]{0,4}派|派到[^，。]{0,4}(工厂|厂里|公司)/.test(t))) issues.push('dispatch');   // 同属 P31：「通过人力公司派到工厂」
    if (/挂靠|包工头|转包|分包/.test(t)) issues.push('subcontract');
    // 变量 P45：超过法定退休年龄还在干活（退休返聘、领着养老金、超龄）。快退休、还没到退休年龄、家人退休的不算
    if ((!(root.LA && root.LA.flags) || root.LA.flags.on('P45')) && t.split(/[，,；;。！!？?]/).some(c => {
      const m = c.match(/退休返聘|返聘|超龄|(超过|过了|到了|已到|满了?)(法定)?退休年龄|(已经|早就|早已|办了|办理了?)(退休)|退休(了|后|以后|之后)|(领|拿|有)(着|了)?(退休金|养老金|退休工资)|(退休金|养老金)(每月|每个月|一个月|一月)/);
      if (!m) return false;
      const pre = c.slice(0, m.index);
      return !((!(root.LA && root.LA.flags) || root.LA.flags.on('P31')) ? /(快|还没|还没有|没到|不到|离|还差|马上|要|准备|就要|将要|没有|没|不是|并不是|并没有?)[^，。]{0,1}$/ : /(快|还没|还没有|没到|不到|离|还差|马上|要|准备|就要|将要|没有|没|不是|并不是|并没有?)[^，。]{0,3}$/).test(pre) && !/(妈|爸|母亲|父亲|父母|老公|老婆|爱人|家人|亲戚|同事|朋友|他|她|领导|老板)[^我]{0,4}$/.test(pre) && !/快|没到|还差|准备/.test(m[0]) && !/终止|到期/.test(c);   // 「到了退休年龄公司终止合同」是刚到龄时的争议，另说
    })) issues.push('over_age');
    // 同属 P45：自己说了 61 岁及以上的，不论男女都已过法定退休年龄（延迟退休到 2026 年最多推到 60 岁零几个月）
    else if ((!(root.LA && root.LA.flags) || root.LA.flags.on('P45')) && t.split(/[，,；;。！!？?]/).some(c => {
      if (p31) c = c.replace(/([六七八])十([一二三四五六七八九])?(?=岁|周岁)/g, (x, a, b) => String('六七八'.indexOf(a) * 10 + 60 + (b ? '一二三四五六七八九'.indexOf(b) + 1 : 0)));   // 第 228 轮：「六十二岁了」
      const m = c.match((!(root.LA && root.LA.flags) || root.LA.flags.on('P31')) ? /(?:我|本人)(?:今年|现在|已经)*(\d{2})(?:岁|周岁|了|$)|(?:^|[^\d])(\d{2})岁了|^\s*(?:今年|已经|都)?(\d{2})(?:岁|周岁)(?:了)?\s*$/ : /(?:我|本人)(?:今年|现在|已经)*(\d{2})(?:岁|周岁|$)|(?:^|[^\d])(\d{2})岁了/);
      return m && +(m[1] || m[2] || m[3]) >= 61 && !/(妈|爸|母亲|父亲|父母|老公|老婆|爱人|家人|亲戚|同事|朋友|他|她|领导|老板)[^我]{0,4}$/.test(c.slice(0, c.indexOf((m[1] || m[2] || m[3]) + '岁', m.index)));
    })) issues.push('over_age');
    // 变量 P46：本人在孕期、产期、哺乳期（老婆怀孕、同事休产假、打算要孩子的不算）
    if ((!(root.LA && root.LA.flags) || root.LA.flags.on('P46')) && t.split(/[，,；;。！!？?]/).some(c => [...c.matchAll(/怀孕|怀了孕|孕期|产假|产检|孕检|哺乳期|坐月子|生完孩子|生了孩子|刚生孩子|生完小孩|生了小孩/g)].slice(0, (!(root.LA && root.LA.flags) || root.LA.flags.on('P31')) ? 9 : 1).some(m => {   // 第 162 轮：同一句里每一处都看（「我老婆怀孕了我也…」）
      return m && !((!(root.LA && root.LA.flags) || root.LA.flags.on('P31')) ? /(老婆|妻子|媳妇|爱人|太太|同事|朋友|她|别人|女儿|姐|妹|领导|老板)[^我，。]{0,4}$/ : /(老婆|妻子|媳妇|爱人|太太|同事|朋友|她|别人|女儿|姐|妹|领导|老板)/).test(c.slice(0, m.index)) && !((!(root.LA && root.LA.flags) || root.LA.flags.on('P31')) ? /(打算|准备(?!什么|哪些|材料|证据)|想要|计划)[^，。我]{0,6}$/.test(c.slice(0, m.index)) || /备孕|想要孩子|要个孩子/.test(c) || /^了?(吗|没有?(?=$|[？?呢]))/.test(c.slice(m.index + m[0].length)) : /打算|准备|想要|计划|备孕/.test(c)) && !((!(root.LA && root.LA.flags) || root.LA.flags.on('P31')) ? /(没|没有|不是|并没有?|未)(在|再|有)?$/ : /(没|没有|不是|并没有?|未)[^，。]{0,3}$/).test(c.slice(0, m.index));
    }))) issues.push('pregnancy');
    // 变量 P47：本人生病、非因工受伤在治疗（工伤另走分流；家人生病、请假看病的不算）
    if ((!(root.LA && root.LA.flags) || root.LA.flags.on('P47')) && !issues.includes('work_injury') && t.split(/[，,；;。！!？?]/).some(c => [...c.matchAll(/生病|生了病|住院|休病假|长期病假|病假[^，。]{0,4}(个月|周|星期)|[个月周]病假|医疗期|做手术|动手术|开刀|癌|肿瘤|抑郁症/g)].slice(0, (!(root.LA && root.LA.flags) || root.LA.flags.on('P31')) ? 9 : 1).some(m => {   // 第 162 轮：同一句里每一处都看（「我妈住院了…我也做了手术」）
      return m && !((!(root.LA && root.LA.flags) || root.LA.flags.on('P31')) ? /(老婆|妻子|媳妇|爱人|老公|丈夫|孩子|儿子|女儿|爸|妈|父母|家人|同事|朋友|他|她|别人|领导|老板)[^我，。]{0,4}$/ : /(老婆|妻子|媳妇|爱人|老公|丈夫|孩子|儿子|女儿|爸|妈|父母|家人|同事|朋友|他|她|别人|领导|老板)/).test(c.slice(0, m.index)) && !/陪|照顾|看望/.test(c) && !((!(root.LA && root.LA.flags) || root.LA.flags.on('P31')) ? /(没|没有|不是|并没有?|未)(在|再|有)?$/ : /(没|没有|不是|并没有?|未)[^，。]{0,3}$/).test(c.slice(0, m.index));
    }))) issues.push('medical_leave');
    // 变量 P49：非全日制用工（兼职、小时工、每天干不到 4 小时）。劳动合同法第 68、69、71 条：可以口头约定，任何一方随时可以终止，公司不付经济补偿
    if ((!(root.LA && root.LA.flags) || root.LA.flags.on('P49')) && t.split(/[，,；;。！!？?]/).some(c => {
      const m = c.match(/非全日制|兼职|小时工|钟点工|按小时(算|计|给|结)|时薪|每天(只|就)?(干|上|做|工作|上班)?(1|2|3|4|一|两|二|三|四)个?(半)?(小时|钟头)/);
      return m && !/(不是|并不是|没有?|不算)[^，。]{0,2}$/.test(c.slice(0, m.index)) && !/(老婆|妻子|媳妇|爱人|老公|丈夫|孩子|儿子|女儿|同事|朋友|他|她|别人)[^我，。]{0,4}$/.test(c.slice(0, m.index)) && !/(下班|周末|业余|晚上|另外)[^，。]{0,4}兼职|兼职[^，。]{0,4}(赚|挣)外快/.test(c) && !/(以前|之前|原来|过去)[^，。]{0,4}$/.test(c.slice(0, m.index));
    }) && !((!(root.LA && root.LA.flags) || root.LA.flags.on('P31')) && /(每天|一天|每日)[^，。]{0,4}(5|6|7|8|9|1[0-6]|五|六|七|八|九|十)个?多?半?(小时|钟头)|(一个月|每月|每个月)[^，。]{0,4}(2\d|二十)[^，。]{0,3}天/.test(t))) issues.push('part_time');   // 第 197 轮：时薪但每天干十个小时、每月二十六天的，是全日制
    // 变量 P50：家庭直接雇的保姆、月嫂、育儿嫂（劳动争议司法解释（一）第 2 条第 4 项：家庭或者个人与家政服务人员之间的纠纷不属于劳动争议）；家政公司的员工不算
    if ((!(root.LA && root.LA.flags) || root.LA.flags.on('P50')) && /保姆|月嫂|育儿嫂|住家阿姨|做家政|家政阿姨|钟点阿姨/.test(t) && /雇主|东家|在[^，。]{0,6}家(里)?(干|做|带|照顾)|(他|她)们家|主人家|这家人/.test(t) && !/家政公司[^，。]{0,8}(签|发工资|员工|派)|(签|入职)[^，。]{0,4}家政公司/.test(t) && !/(不是|并不是)[^，。]{0,2}(保姆|月嫂|育儿嫂)/.test(t)) issues.push('domestic');
    // 变量 P51：入职收押金、保证金，扣身份证（劳动合同法第 9 条禁止，第 84 条由劳动行政部门责令退还并罚款）
    if ((!(root.LA && root.LA.flags) || root.LA.flags.on('P51')) && /押金|保证金|扣(了|押|着)?(我的?)?(身份证|毕业证|证件)|身份证[^，。]{0,4}(被)?(扣|押|不还)/.test(t) && !/(没|没有|不)[^，。]{0,2}(收|交|扣)[^，。]{0,2}(押金|保证金)|(房租|租房|房东|押一付)[^，。]{0,6}押金|押金[^，。]{0,6}(房租|房东)/.test(t)) issues.push('deposit');
    if (issues.length) out.other_issues = issues;
    // 第 234 轮：认成还在职的（「否则解除合同」「不签就辞退我」），通知、谈话那天不当离职日
    if (p31 && out.separation === 'still_employed' && out.end_date && !/离职了|辞职了|走了|最后一天|离开了|已经离职|被(辞|开|裁)/.test(t)) delete out.end_date;

    const company = (!(root.LA && root.LA.flags) || root.LA.flags.on('P40')) ? t.match(/([一-龥A-Za-z0-9（）()]{2,30}(?:有限责任公司|股份有限公司|有限公司|集团)(?:[一-龥]{0,8}分公司)?)/) : t.match(/([一-龥]{2,30}(?:有限责任公司|股份有限公司|有限公司|集团))/);   // P40：名字里带字母数字括号（「苏州XX物流」「(中国)」）、分公司也收
    if (company) out.company_name = company[1];
    // 变量 P40：公司全称前面带的「我在」「一家叫」「入职」不算名字（原来「我在杭州星河科技有限公司」整段记成公司名，申请书被申请人一栏就错了）
    if (company && (!(root.LA && root.LA.flags) || root.LA.flags.on('P40'))) {
      const name = company[1].replace(/^.*?(?:我在|我们|在|叫做|叫|是|去|进了|进|就职于|入职|应聘到|跳槽到)(?=[一-龥A-Za-z0-9（）()]{4,}(?:有限责任公司|股份有限公司|有限公司|集团)(?:[一-龥]{0,8}分公司)?$)/, '').replace(/^.*?(?:名字是|名称是|全称是|名字叫|全称叫)/, '').replace(/^了/, '').replace(/^(一家|一个|家)/, '').replace(/^(叫做|名叫|叫)/, '');
      const name2 = name.replace(/^.*(?:叫做|名字是|名字叫|名叫|公司叫|单位叫|一家叫|家叫)(?=[一-龥A-Za-z0-9（）()]{4,})/, '').replace(/^(?:(?:现在|目前|现)(?:的|这家|这个)?|这家|这个|那家)(?=[一-龥A-Za-z0-9（）()]{6,})/, '');   // 第 193 轮：「跳槽到现在这家杭州云帆网络科技有限公司」   // 第 142 轮：「在杭州公司叫杭州星河科技有限公司」再去一层
      if (name2.length >= 6) out.company_name = name2; else if (name.length >= 6) out.company_name = name;
    }
    // 同属 P31（第 129 轮）：「2024年3月入职，干了一年才签合同」补签日期由代码按入职日往后推
    if (p31 && out.signed_contract === 'later' && out.start_date && !out.contract_signed_date) {
      const lm = t.match(/(?:入职|进公司|进厂|上班|干了|做了)(半|[\d一二两三四五六七八九十]+)(?:个)?(月|年)(半)?(?:后|以后|之后)?才(?:补)?签/);
      const n = lm && (lm[1] === '半' ? 0.5 : cnNum(lm[1]));
      if (lm && n > 0) { const mo = Math.round(lm[2] === '年' ? n * 12 + (lm[3] ? 6 : 0) : n); if (mo >= 1 && mo <= 120) out.contract_signed_date = addMonths(out.start_date, mo); }
    }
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

  const SLOT_SCHEMA = `city: 工作所在城市，写地级市名（如 苏州、深圳），不带「市」
separation: company_terminated|resigned|mutual|contract_expired|still_employed
start_date / end_date / contract_signed_date: YYYY-MM-DD（只知道月份就写该月 01 日）
monthly_wage / wages_owed_amount: 数字（元）；wages_owed_amount 只在用户直接说了欠薪总数时输出${!(root.LA && root.LA.flags) || root.LA.flags.on('P32') ? '\nmonthly_wage 取税前、含提成奖金补贴的月平均：同时说了税前税后取税前；说了底薪又说了一个月大概多少取后者；期望工资、新工作的工资、涨薪幅度、发薪日都不是月工资，不要输出；只说了年薪的不要输出 monthly_wage' : ''}
wages_owed_months / wages_owed_per_month: 用户按月说欠薪时（如「欠了 3 个月，每月 9000」）分别输出月数和每月金额，不要自己相乘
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
company_offer: 公司提出给劳动者的补偿或赔偿总金额（数字，元）；只在用户说了公司开的价时输出，用户自己想要的金额不算${!(root.LA && root.LA.flags) || root.LA.flags.on('P18') ? '\ncompany_offer_months: 公司按月数开价时（如「给两个月工资」「补一个半月」）只输出月数（数字），不要自己乘出金额；输出了 company_offer 就不输出它' : ''}${!(root.LA && root.LA.flags) || root.LA.flags.on('P30') ? '\ncompany_offer_n_plus: 公司说按「N+1」「N+2」「N」给时，只输出 N 后面加的数（N+1 输出 1，只说 N 输出 0），说「2N」时另输出 company_offer_n_times: 2；不要自己算月数或金额' : ''}
user_claims: 数组，用户自己已经得出的主张（比如问过别的 AI 或律师），每项 {"claim": illegal_termination（违法解除赔偿金/2N）|economic_compensation（经济补偿/N）|notice_pay（代通知金/N+1 里的 1）|double_wage（未签合同二倍工资）|unpaid_wages（拖欠工资）|reinstatement（恢复劳动关系）, "amount": 用户自己说的金额数字或 null}；用户没提自己的主张就不输出
other_issues: 数组，可含 overtime|annual_leave|social_insurance|work_injury（受伤、工伤、职业病）|platform_work（外卖骑手、网约车等平台接单，或外包）|dispatch（劳务派遣）|${(!(root.LA && root.LA.flags) || root.LA.flags.on('P49')) ? 'part_time（兼职、小时工、每天干不到 4 小时的非全日制用工）|' : ''}${(!(root.LA && root.LA.flags) || root.LA.flags.on('P50')) ? 'domestic（家庭直接雇的保姆、月嫂、育儿嫂，不是家政公司员工）|' : ''}${(!(root.LA && root.LA.flags) || root.LA.flags.on('P51')) ? 'deposit（公司收了押金、保证金或扣了身份证等证件）|' : ''}subcontract（挂靠、包工头、违法转包分包）${!(root.LA && root.LA.flags) || root.LA.flags.on('P45') ? '|over_age（本人已过法定退休年龄、退休返聘或在领养老金）' : ''}${!(root.LA && root.LA.flags) || root.LA.flags.on('P46') ? '|pregnancy（本人在孕期、产期或哺乳期，家人怀孕的不算）' : ''}${!(root.LA && root.LA.flags) || root.LA.flags.on('P47') ? '|medical_leave（本人生病或非因工受伤在治疗、休病假）' : ''}`;

  // 抽取提示词（页面和测试题集跑分共用，改这里两边一起变）
  function extractPrompt(text, facts, today, currentSlot, evidenceOptions) {
    return `你是劳动争议咨询助手，只做一件事：从劳动者的话里抽取事实，输出 JSON。
今天是 ${today}。相对时间（上个月、去年）换算成具体日期。
只输出用户明确说了或能直接推出的字段，没提到的不要输出，不要猜。不要给法律结论，不要算金额。
${!(root.LA && root.LA.flags) || root.LA.flags.on('P28') ? '用户替家人朋友问的（如「帮我老公问一下，他被辞退了」），字段都按那位劳动者填，不要因为说的是「他」「她」就不填。\n' : ''}${currentSlot ? `刚才问用户的问题是：「${currentSlot.ask}」（对应字段 ${currentSlot.keys ? currentSlot.keys.join('、') + '；用户说都没有就全部输出 no' : currentSlot.key}）。\n` : ''}已知事实：${JSON.stringify(facts || {})}
字段与取值：
${SLOT_SCHEMA}
${evidenceOptions ? `另外输出 evidence：用户说自己手上有的证据，只能从这个清单里选：${evidenceOptions.join('、')}\n输出格式：{"facts": {...}, "evidence": [...]}` : '输出格式：{"facts": {...}}'}

用户说：${text}`;
  }

  // 第 1 步复述「我听到的是……」：按读到的事实用代码拼成一句人话，不交给模型编；说错了用户直接纠正
  function restate(facts, keys) {
    const has = k => keys.includes(k) && isFilled(facts[k]);
    const day = v => { const [y, m, d] = String(v).split('-'); return `${+y} 年 ${+m} 月` + (d && d !== '01' ? ` ${+d} 日` : ''); };
    const money = v => (+v).toLocaleString('zh-CN', { maximumFractionDigits: 2 }) + ' 元';
    const SEP = { company_terminated: '被公司辞退', resigned: '自己辞职', mutual: '和公司协商离职', contract_expired: '合同到期没续', still_employed: '现在还在职' };
    const parts = [];
    let job = [];
    if (has('company_name')) job.push(`在${facts.company_name}`);
    if (has('city')) job.push(`在${facts.city}上班`);
    if (job.length) parts.push('你' + job.join('，'));
    if (has('start_date')) parts.push(`${day(facts.start_date)}入职`);
    if (has('end_date') && facts.separation !== 'still_employed') parts.push(`${day(facts.end_date)}${has('separation') ? SEP[facts.separation] : '离职'}`);
    else if (has('separation')) parts.push(SEP[facts.separation]);
    if (has('termination_form')) parts.push({ written: '公司是书面通知的', chat: '是微信或短信通知的', oral: '是当面口头说的' }[facts.termination_form]);
    if (has('termination_reason')) parts.push({ none: '没给理由', misconduct: '说你违纪', incompetence: '说你不胜任', layoff: '说是裁员或经营困难', other: '给了别的理由' }[facts.termination_reason]);
    if (has('mutual_initiator')) parts.push(facts.mutual_initiator === 'company' ? '是公司先提的' : '是你先提的');
    if (has('signed_exit_doc')) parts.push(facts.signed_exit_doc === 'yes' ? '签过离职文件' : '没签过离职文件');
    if (has('signed_contract')) parts.push({ yes: '签了书面劳动合同', no: '一直没签书面劳动合同', later: '入职很久后才补签合同' }[facts.signed_contract] + (has('contract_signed_date') ? `（${day(facts.contract_signed_date)}补签）` : ''));
    if (has('monthly_wage')) parts.push(`月工资约 ${money(facts.monthly_wage)}` + (has('monthly_overtime') ? `，其中加班费每月 ${money(facts.monthly_overtime)}` : ''));
    if (has('wages_owed')) {
      const d = [has('wages_owed_months') ? `${facts.wages_owed_months} 个月` : '', has('wages_owed_amount') ? `共 ${money(facts.wages_owed_amount)}` : ''].filter(Boolean).join('，');
      parts.push(facts.wages_owed === 'yes' ? '公司还欠你工资' + (d ? `（${d}）` : '') : '公司没欠工资');
    }
    if (has('labor_proof')) parts.push({ social: '有社保缴费记录', payroll: '有公司账户发的工资流水', badge: '有工牌、工作证或考勤记录', chat: '只有工作群聊天能证明在这上班', none: '暂时没有证明劳动关系的材料' }[facts.labor_proof]);
    if (has('company_offer')) parts.push(`公司开价 ${money(facts.company_offer)}`);
    // 变量 P45–P47 认出的身份情形也复述一句，方便用户纠正（值只在对应开关打开时才会出现）
    if (has('other_issues')) for (const [k, txt] of [['over_age', '已过法定退休年龄'], ['pregnancy', '在孕期、产期或哺乳期'], ['medical_leave', '生病或受伤在治疗'], ...((!(root.LA && root.LA.flags) || root.LA.flags.on('P49')) ? [['part_time', '做的是兼职或按小时计的工作']] : []), ...((!(root.LA && root.LA.flags) || root.LA.flags.on('P50')) ? [['domestic', '是家庭直接雇的保姆或月嫂']] : [])]) if (facts.other_issues.includes(k)) parts.push(txt);
    const out = parts.filter(Boolean).join('，');
    return out && !out.startsWith('你') ? '你' + out : out;
  }

  // 变量 P27：用户常说区县名，不说地级市。只收不会和别处重名的区县、县级市；会撞名的（鼓楼、普陀、白云、西湖等）不收，照旧追问
  // 「朝阳区」北京和长春都有，按北京（远多于长春），复述时会说出城市，用户可以改；说了「长春」的以长春为准
  const CITY_ALIAS = [
    ['北京', /朝阳区|海淀|丰台区|石景山|顺义区|昌平|大兴区|房山区|门头沟|怀柔|平谷区|密云区|延庆区|亦庄|中关村|望京|西二旗|西三旗|上地|回龙观|国贸|三里屯|酒仙桥/], ['雄安新区', /雄安|容城县|安新县|雄县/],   // 第 128 轮补
    ['上海', /浦东|黄浦区|徐汇|长宁区|静安区|虹口区|杨浦区|闵行|宝山区|嘉定区|金山区|松江区|青浦区|奉贤|崇明|陆家嘴|张江/],
    ['深圳', /南山区|福田区|罗湖|宝安区|宝安|龙岗|龙华区|坪山区|光明区|盐田区|前海/],
    ['广州', /天河区|越秀区|海珠区|荔湾|番禺|花都|南沙区|增城|从化/], ['杭州', /余杭|萧山|滨江区|拱墅|临平区|钱塘区/],
    ['成都', /锦江区|青羊区|金牛区|武侯区|成华区|双流|郫都|龙泉驿|温江区|天府新区/], ['天津', /滨海新区/],
    ['苏州', /昆山|张家港|常熟|太仓|吴江/], ['无锡', /江阴|宜兴/], ['金华', /义乌|东阳市|永康市/], ['宁波', /慈溪|余姚|北仑/],
    ['绍兴', /诸暨|柯桥|上虞/], ['泉州', /晋江|石狮/], ['佛山', /顺德|南海区/], ['东莞', /长安镇|虎门|松山湖/],
  ];
  // 只认区县；调用方先看用户有没有直接说地级市（说了就以地级市为准，「朝阳区」误认成辽宁朝阳的除外）
  function cityAlias(text) {
    if (root.LA && root.LA.flags && !root.LA.flags.on('P27')) return null;
    for (const [city, re] of CITY_ALIAS) if (re.test(text)) return city;
    return null;
  }

  // 同属变量 P27：认城市前先去掉会误认的说法：「北京路」「延安路」这类路名，「中山大学」「吉林大学」「阿里巴巴」「大理石」；
  // 单说「阿里」多半是阿里巴巴，没提西藏的不当阿里地区
  function cityText(text) {
    if (root.LA && root.LA.flags && !root.LA.flags.on('P27')) return text;
    let t = String(text).replace(/[\u4e00-\u9fa5]{2}(?:东|西|南|北|中)?(?:路|大街|大道)/g, '').replace(/中山大学|中山医院|吉林大学|阿里巴巴|阿里云|大理石/g, '');
    if (!/西藏|阿里地区/.test(t)) t = t.replace(/阿里/g, '');
    return t;
  }

  const api = { cityText, cityAlias, restate, RISK_GROUP, SLOT_SCHEMA, extractPrompt, derive, SLOTS, PARAM_SLOTS, ORDER, neededSlots, nextSlot, progress, keywordExtract, addMonths, isFilled };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.LA = Object.assign(root.LA || {}, { facts: api });
})(this);
