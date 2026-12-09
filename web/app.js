// 劳动仲裁 H5 测试版：页面状态与流程（P0–P6）。
// 三明治架构：两头靠模型吞吐非标信息（口述/照片 → 结构化参数；事实与理由润色），
// 中间靠纯代码锁死确定性（金额 engine.js、流程解锁 flow.js、文书句式 flow.js）。
// 模型读出的计算参数先进 st.pending，用户确认后才出金额；模型永远不直接给用户赔偿数字。
(function () {
  const { rules: R, regions: G, facts: F, engine: E, docs: D, flow: W, procedure: P, assist: A, audio: AU } = window.LA;
  const { createApp, reactive, computed, watch, nextTick } = Vue;
  const today = () => new Date().toISOString().slice(0, 10);

  // ---------- 模型（Claude，经 artifact 的 sample 能力；不可用时退回关键词） ----------
  const model = reactive({ status: '连接中…', ok: false });
  let samplePromise = Promise.resolve(null);
  // 部署在自己服务器上（配置了 LA_API_BASE）时走后端模型代理，否则用页面自带的模型接口
  const serverModel = window.LA_API_BASE && window.LA.model ? window.LA.model.create(window.LA_API_BASE) : null;
  if (serverModel) samplePromise = Promise.resolve(serverModel);
  else if (window.claude && window.claude.use) samplePromise = window.claude.use('sample').catch(() => null);
  let dictationPromise = Promise.resolve(null);
  if (window.claude && window.claude.use) dictationPromise = window.claude.use('dictation').catch(() => null);
  else if (serverModel && AU && AU.createDictation && window.MediaRecorder && navigator.mediaDevices && (!window.LA.flags || window.LA.flags.on('T14'))) dictationPromise = Promise.resolve(AU.createDictation(window.LA_API_BASE));   // 变量 T14
  // 图片识别能力：只有 artifact 声明了 sample.images 且当前环境支持时才有
  const imgCaps = reactive({ ok: false, accept: 'image/*', max: 4 });
  samplePromise.then(async s => {
    const l = s && await s.limits().catch(() => null);
    if (l && l.images) { imgCaps.ok = true; imgCaps.accept = l.images.mediaTypes.join(','); imgCaps.max = l.images.maxCount; }
  });
  samplePromise.then(s => { model.ok = !!s; model.status = serverModel ? '服务器模型（境内）' : s ? 'Claude（首次调用会请你授权）' : '关键词版（当前环境用不了模型）'; });


  // evidenceOptions：补正时传入证据清单，模型顺带说出用户提到了哪些证据
  function owedDetail(arr) {
    const list = (Array.isArray(arr) ? arr : []).filter(m => m && /^\d{4}-\d{2}$/.test(m.month) && +String(m.amount).replace(/[,，元]/g, '') > 0).map(m => ({ month: m.month, amount: +String(m.amount).replace(/[,，元]/g, '') }));
    return list.length ? { wages_owed_detail: list } : {};
  }
  // 用户自己带来的结论：只记下来，金额由代码重算后对照
  const CLAIM_IDS = ['illegal_termination', 'economic_compensation', 'notice_pay', 'double_wage', 'unpaid_wages', 'reinstatement'];
  function pickClaims(arr) {
    const out = {};
    for (const c of Array.isArray(arr) ? arr : []) if (c && CLAIM_IDS.includes(c.claim)) { const t = String(c.amount == null ? '' : c.amount).replace(/[,，元\s]/g, ''); const n = (!window.LA.flags || window.LA.flags.on('P39')) && /^\d+(\.\d+)?万$/.test(t) ? parseFloat(t) * 10000 : +t; out[c.claim] = n > 0 ? n : null; }   // P39：「5万」也收
    return out;
  }
  function keywordClaims(text) {
    const out = {};
    // 变量 P30：「公司只愿意给N+1」是公司开价，不算你要主张代通知金、2N
    if (!window.LA.flags || window.LA.flags.on('P30')) text = text.split(/[。，,；;！!？?]/).filter(c => !(/公司|老板|HR|hr|人事|领导/.test(c) && /[Nn]/.test(c) && !/我(想|要)/.test(c))).join('，');
    const amt = re => { const m = text.match(re); return m ? +m[1].replace(/,/g, '') * (m[2] ? 10000 : 1) || null : null; };
    if (/2N|违法解除.*赔偿|赔偿金/.test(text)) out.illegal_termination = amt(/(?:2N|赔偿金)[^\d]{0,6}([\d,.]+)\s*(万)?/);
    if (/二倍工资|双倍工资/.test(text)) out.double_wage = amt(/(?:二倍|双倍)工资[^\d]{0,6}([\d,.]+)\s*(万)?/);
    if (/经济补偿|补偿金/.test(text) && !out.illegal_termination) out.economic_compensation = amt(/(?:经济补偿|补偿金)[^\d]{0,6}([\d,.]+)\s*(万)?/);
    if (/代通知金|N\+1/.test(text)) out.notice_pay = null;
    return out;
  }
  const PARTY_KEYS = ['applicant_name', 'applicant_gender', 'applicant_phone', 'applicant_id_no', 'applicant_address', 'company_name', 'company_address', 'legal_rep'];
  const pickParties = o => Object.fromEntries(PARTY_KEYS.filter(k => typeof o[k] === 'string' && o[k].trim() && !/略\]/.test(o[k])).map(k => [k, o[k].trim()]));
  function keywordParties(text) {
    const out = {};
    // 变量 P41：号码中间的空格、横线去掉再认
    if (!window.LA.flags || window.LA.flags.on('P41')) text = String(text).replace(/(?<![\dA-Za-z])(\d{6})[\s-]+(\d{8})[\s-]+(\d{3}[\dXx])(?![\dA-Za-z])/g, '$1$2$3').replace(/(?<!\d)(1[3-9]\d)[\s-]+(\d{4})[\s-]+(\d{4})(?!\d)/g, '$1$2$3');
    const phone = text.match(/(?<!\d)(?:\+?86[-\s]?)?(1[3-9]\d{9})(?!\d)/); if (phone) out.applicant_phone = phone[1];
    const id = text.match(/(?<!\d)\d{17}[\dXx](?!\d)/); if (id) out.applicant_id_no = id[0].toUpperCase();
    const name = text.match(/我叫([\u4e00-\u9fa5]{2,4}?)(?=[，。,\s]|$)/); if (name) out.applicant_name = name[1];
    return out;
  }
  async function extract(text, facts, currentSlot, evidenceOptions) {
    if (!window.LA.flags || window.LA.flags.on('P34')) text = String(text).replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0));   // P34（第 151 轮）：全角数字「８０００」先换成半角
    const sample = await samplePromise;
    if (sample) {
      const prompt = F.extractPrompt(W.maskPII(text), facts, today(), currentSlot, evidenceOptions);
      try {
        const r = await sample.json(prompt, { modelTier: 'quick' });
        const local = keywordParties(text);   // 身份证号、电话在本机认，不交给模型（见下方 prompt 用的是遮掉后的原话）
        model.status = serverModel ? '服务器模型（境内）' : 'Claude';
        if (r && typeof r === 'object') return { facts: offerFromMonths({ ...clean(r.facts || {}), ...owedDetail((r.facts || {}).wages_owed_detail), company_offer_months: (r.facts || {}).company_offer_months, company_offer_n_plus: (r.facts || {}).company_offer_n_plus, company_offer_n_times: (r.facts || {}).company_offer_n_times }, facts), parties: { ...pickParties(r.facts || {}), ...['applicant_phone', 'applicant_id_no'].reduce((o, k) => local[k] ? { ...o, [k]: local[k] } : o, {}) }, claims: pickClaims((r.facts || {}).user_claims), evidence: (evidenceOptions && Array.isArray(r.evidence) ? r.evidence.filter(e => evidenceOptions.includes(e)) : []), by: 'model' };
      } catch (e) {
        if (e && e.code === 'not_granted') { model.ok = false; model.status = '关键词版（你没有授权使用 Claude）'; }
      }
    }
    const kw = F.keywordExtract(text, today());
    const city = findCity(text);
    if (city) kw.city = city;
    if (currentSlot && !kw[currentSlot.key]) Object.assign(kw, directAnswer(currentSlot, text));
    // 变量 P34（第 131 轮）：补签合同答「入职三个月后才签的」「半年后」，按已知的入职日往后推，不再追问具体日期
    if ((!window.LA.flags || window.LA.flags.on('P34')) && facts && facts.start_date && !kw.contract_signed_date && ((currentSlot && currentSlot.key === 'contract_signed_date') || (kw.signed_contract || facts.signed_contract) === 'later')) {
      const lm = text.match(/(半|\d+|十[一二]?|[一二两三四五六七八九十])\s*(?:个)?(月|年)(半)?(?:后|以后|之后|才)/);
      const n = lm && (lm[1] === '半' ? 0.5 : +lm[1] || { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10, 十一: 11, 十二: 12 }[lm[1]]);
      const mo = n && Math.round(lm[2] === '年' ? n * 12 + (lm[3] ? 6 : 0) : n);
      if (mo >= 1 && mo <= 120) kw.contract_signed_date = F.addMonths(facts.start_date, mo);
    }
    offerFromMonths(kw, facts);
    const has = o => { const i = text.indexOf(o); return i >= 0 && !/[没未无不]/.test(text.slice(Math.max(0, i - 4), i)); };
    const evidence = (evidenceOptions || []).filter(o => has(o) || (o === '通话录音' && /录音/.test(text)) || (o === '辞退聊天记录' && /聊天|截图/.test(text) && /辞|别来/.test(text)));
    return { facts: kw, parties: keywordParties(text), claims: keywordClaims(text), evidence, by: 'keyword' };
  }

  // 变量 P18：按月数开的价（「公司说补偿两个月工资」）× 月工资，由代码算，不让模型算；不知道月工资就先不记
  // 同属 P18/P30（第 230 轮）：开价先说了、月工资或离职日期后面才说的，先记着，等补齐了再算（原来直接丢掉）
  let pendingOffer = null;
  function offerFromMonths(f, facts) {
    const keep = !window.LA.flags || window.LA.flags.on('P30');
    if (keep && facts && pendingOffer && pendingOffer.ref === facts && f.company_offer_months === undefined && f.company_offer_n_plus === undefined && !f.company_offer && !facts.company_offer) Object.assign(f, pendingOffer.v);
    const wage = f.monthly_wage || (facts && facts.monthly_wage), n = +f.company_offer_months;
    if (n > 0 && n <= 36 && !f.company_offer && wage && (!window.LA.flags || window.LA.flags.on('P18'))) { f.company_offer = Math.round(n * wage); f.company_offer_note = `按你说的 ${n} 个月 × 月工资 ${wage} 元算`; }
    // 变量 P30：公司说「N+1」，按工龄算出 N，再乘月工资；入职、离职日期不全就不算
    const k = +f.company_offer_n_plus, start = f.start_date || (facts && facts.start_date), end = f.end_date || (facts && facts.end_date);
    if (f.company_offer_n_plus !== undefined && k >= 0 && k <= 3 && !f.company_offer && wage && start && end && (!window.LA.flags || window.LA.flags.on('P30'))) {
      const N = E.serviceYears(start, end).n, x = [2, 3].includes(+f.company_offer_n_times) ? +f.company_offer_n_times : 1;
      const base = +f.company_offer_base > 0 && +f.company_offer_base < wage ? +f.company_offer_base : 0;   // 同属 P30（第 203 轮）：公司按基本工资算
      if (N > 0 && base) { f.company_offer = Math.round((x * N + k) * base); f.company_offer_note = `公司说的 ${x > 1 ? x : ''}N${k ? '+' + k : ''}，但按基本工资 ${base} 元算：${x * N + k} 个月 × ${base} 元。法律规定按离职前 12 个月的平均工资算（劳动合同法第 47 条），奖金、提成、补贴都算在内，按你的月工资 ${wage} 元应是 ${Math.round((x * N + k) * wage)} 元`; }
      else if (N > 0) { f.company_offer = Math.round((x * N + k) * wage); f.company_offer_note = `公司说的 ${x > 1 ? x : ''}N${k ? '+' + k : ''}：按你的工作年限 N = ${N}，${x * N + k} 个月 × 月工资 ${wage} 元算`; }
    }
    if (keep && facts && !f.company_offer && (+f.company_offer_months > 0 || f.company_offer_n_plus !== undefined)) pendingOffer = { ref: facts, v: { company_offer_months: f.company_offer_months, company_offer_n_plus: f.company_offer_n_plus, company_offer_n_times: f.company_offer_n_times, company_offer_base: f.company_offer_base } };
    else if (f.company_offer) pendingOffer = null;
    delete f.company_offer_months; delete f.company_offer_n_plus; delete f.company_offer_n_times; delete f.company_offer_base;
    return f;
  }

  // 只收清单里有的字段和合法取值
  function clean(obj) {
    const out = {};
    for (const [k, v] of Object.entries(obj)) {
      if (k === 'other_issues' && Array.isArray(v)) { out[k] = v.filter(x => ['overtime', 'annual_leave', 'social_insurance', 'work_injury', 'platform_work', 'dispatch', 'subcontract'].includes(x) || (x === 'over_age' && flagOn('P45')) || (x === 'pregnancy' && flagOn('P46')) || (x === 'medical_leave' && flagOn('P47')) || (x === 'part_time' && flagOn('P49')) || (x === 'domestic' && flagOn('P50')) || (x === 'deposit' && flagOn('P51'))); continue; }
      const s = F.SLOTS[k] || (k === 'monthly_overtime' && F.PARAM_SLOTS[k]);   // 月工资里的加班费：口述里说了就带上（待确认）
      if (!s || v === null || v === '') continue;
      // 变量 P39：模型偶尔不按格式给（选项给中文标签或 true/false，金额给「9,000元」「1.2万」），能对上的换成标准值，对不上的照旧丢掉
      const p39 = !window.LA.flags || window.LA.flags.on('P39');
      if (s.type === 'choice' && !s.options.some(o => o.value === v)) {
        const byLabel = p39 && s.options.find(o => o.label === String(v).trim());
        const yn = p39 && typeof v === 'boolean' && s.options.some(o => o.value === 'yes') && s.options.some(o => o.value === 'no') ? (v ? 'yes' : 'no') : null;
        if (byLabel) out[k] = byLabel.value; else if (yn) out[k] = yn;
        continue;
      }
      if (s.type === 'number') {
        let n = +v;
        if (p39 && isNaN(n) && typeof v === 'string') { const m = v.replace(/[,，\s]/g, '').match(/^(?:约|大概|共)?(\d+(?:\.\d+)?)(万|千|k|K)?(?:元|块|个月)?$/); if (m) n = parseFloat(m[1]) * (m[2] === '万' ? 10000 : m[2] ? 1000 : 1); }
        if (!isNaN(n) && n > 0) out[k] = n; continue;
      }
      if (s.type === 'date') { const d = parseDate(String(v)) || (p39 ? parseDate(spokenDate(String(v))) : null); if (d) out[k] = d; continue; }
      if (s.type === 'city') { const c = findCity(String(v)); if (c) out[k] = c; continue; }
      out[k] = v;
    }
    return out;
  }

  // 变量 P34：追问时直接打字回答的口语：「前年三月份」「11月28号」这类日期，「没签过」「微信说的」「说我业绩不好」这类选项
  function spokenDate(s) {
    const cn = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10, 十一: 11, 十二: 12 };
    const now = today(), y = +now.slice(0, 4);
    const rel = (dm, day) => { const d = new Date(now + 'T00:00:00Z'); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + dm); if (day === 'end') { d.setUTCMonth(d.getUTCMonth() + 1); d.setUTCDate(0); } const v = d.toISOString().slice(0, 10); return `${v.slice(0, 4)}年${+v.slice(5, 7)}月${+v.slice(8, 10)}日`; };
    const ago = s.match((!window.LA.flags || window.LA.flags.on('P34')) ? /(\d+|[一二两三四五六七八九十])\s*(年|个月)多?(半)?前/ : /(\d+|[一二两三四五六七八九十])\s*(年|个月)(半)?前/);   // 同属 P34（第 178 轮）：「三年多前」按三年   // 「三年前」「八个月前」按今天往前推
    if (ago) { const n = +ago[1] || { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 }[ago[1]]; return rel(-Math.round(ago[2] === '年' ? n * 12 + (ago[3] ? 6 : 0) : n)); }
    if (/上个?月底/.test(s)) return rel(-1, 'end');
    const lmd = (!window.LA.flags || window.LA.flags.on('P34')) && s.match(/(上个?|这个|本)月([0-9]{1,2}|[一二三四五六七八九十]{1,3})[号日]/);   // 第 169 轮：「上个月10号」原来只记到 1 日
    if (lmd) { const c = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 }; const n = /^\d+$/.test(lmd[2]) ? +lmd[2] : lmd[2].includes('十') ? (c[lmd[2].split('十')[0]] || 1) * 10 + (c[lmd[2].split('十')[1]] || 0) : c[lmd[2]]; const r = rel(/上/.test(lmd[1]) ? -1 : 0), e = rel(/上/.test(lmd[1]) ? -1 : 0, 'end'); if (n >= 1 && n <= +e.match(/(\d+)日$/)[1]) return r.replace(/1日$/, n + '日'); }
    if (/上个?月/.test(s)) return rel(-1);
    if (/(这个|本)月/.test(s)) return rel(0);
    const back = { 今天: 0, 昨天: 1, 前天: 2, 大前天: 3, 上上周: 14, 上上星期: 14 }[(s.match((!window.LA.flags || window.LA.flags.on('P34')) ? /今天|昨天|大前天|前天|上上周|上上星期/ : /今天|昨天|前天/) || [])[0]];   // P34（第 143 轮）：「大前天」原来被当成前天
    if (back !== undefined) { const d = new Date(now + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - back); const v = d.toISOString().slice(0, 10); return `${v.slice(0, 4)}年${+v.slice(5, 7)}月${+v.slice(8, 10)}日`; }
    const lw = s.match(/(?:上周|上星期|上礼拜)([一二三四五六日天1-7])/);   // 第 127 轮：「上周五」按日历算
    if (lw) { const i = '一二三四五六日天1234567'.indexOf(lw[1]); const x = i <= 6 ? i : i === 7 ? 6 : i - 8; const d = new Date(now + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7) - 7 + x); const v = d.toISOString().slice(0, 10); return `${v.slice(0, 4)}年${+v.slice(5, 7)}月${+v.slice(8, 10)}日`; }
    // 同属 P34（第 178 轮）：「3月中旬」「前年春节后」「去年年中」「22/3/15」
    if (!window.LA.flags || window.LA.flags.on('P34')) s = s.replace(/(\d{1,2}|十[一二]|[一二三四五六七八九十])月(上旬|中旬|下旬)/g, (m, mo, w) => `${mo}月${{ 上旬: 5, 中旬: 15, 下旬: 25 }[w]}日`).replace(/(\d{2,4}年|今年|去年|前年)(春节|过年|过完年)/g, '$12月').replace(/(今年|去年|前年|\d{2,4}年)年?中(?![旬国秋午])/g, (m, y) => /年中$/.test(m) || /^(今年|去年|前年)$/.test(y) ? `${y}7月` : m).replace(/^(\d{2})[\/.\-](\d{1,2})[\/.\-](\d{1,2})$/, (m, yy, mo, d) => +yy <= y % 100 + 1 ? `20${yy}年${mo}月${d}日` : m);
    s = s.replace(/(\d{1,2}|十[一二]|[一二三四五六七八九十])月(底|末|初|中)(?!旬)/g, (m, mo, w) => { const n = +mo || cn[mo]; return n >= 1 && n <= 12 ? `${n}月${w === '初' ? 1 : w === '中' ? 15 : [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][n - 1]}日` : m; })
      .replace(/(\d{2,4}|今|去|前)年(底|末)/g, '$1年12月').replace(/(\d{2,4}|今|去|前)年初/g, '$1年1月').replace(/(上半年|年初)/g, '1月').replace(/下半年/g, '7月').replace(/(年底|年末)/g, '12月')   // 「2022年底」是 2022 年 12 月（第 143 轮）
      .replace(/(去|前)年(这个时候|这时候|同期|这会儿)/g, (m, w) => `${w}年${+now.slice(5, 7)}月`).replace(/^(20\d{2})(\d{2})(\d{2})$/, '$1年$2月$3日')
      .replace(/(国庆节?|十一假期)/g, '10月1日').replace(/(双十一|双11)/g, '11月11日').replace(/元旦/g, '1月1日').replace(/(五一|劳动节)/g, '5月1日');   // 「前年国庆后」
    let t = s.replace(/\s+/g, '').replace(/年的/g, '年').replace(/(十[一二]|[一二三四五六七八九十])月/g, (m, c) => cn[c] + '月').replace(/月份/g, '月');   // 「23年的12月」
    t = t.replace(/(前年|去年|今年)(\d{1,2})月/, (m, w, mo) => `${y - { 前年: 2, 去年: 1, 今年: 0 }[w]}年${mo}月`);
    t = t.replace(/^(\d{2})年/, (m, yy) => +yy <= y % 100 + 1 ? `20${yy}年` : m);
    if (!/\d{4}\s*[年\-./]/.test(t)) {
      const md = t.match(/(\d{1,2})月(?:(\d{1,2})[日号]?)?/);
      if (md) { const p = n => String(n).padStart(2, '0'); const d = `${y}-${p(md[1])}-${p(md[2] || 1)}`; return `${d > now ? y - 1 : y}年${md[1]}月${md[2] ? md[2] + '日' : ''}`; }
    }
    return t;
  }
  const CHOICE_WORDS = {
    separation: [['company_terminated', /辞退|开除|炒|别来|不用来|裁|让我走|赶|不要我|被开|优化|公司.*(走|不干)/], ['resigned', /辞(的|了)?职|我走的|自己走|^我?自己提的|不干了/], ['mutual', /协商/], ['contract_expired', /到期/], ['still_employed', /在职|还在/]],
    mutual_initiator: [['company', /公司|老板|领导|HR|人事/], ['employee', /^我|我先|自己/]],
    termination_form: [['chat', /微信|短信|消息|钉钉|企业微信|飞书|群里/], ['oral', (!window.LA.flags || window.LA.flags.on('P34')) ? /口头|当面|嘴上|电话|说的|谈话|找我谈|面谈|约谈|[让叫]我(明天)?(别|不用)来|[让叫]我(直接)?走/ : /口头|当面|嘴上|电话|说的|谈话|找我谈|面谈|约谈/], ['written', /书面|通知书|纸|文件|邮件|公告|函/]],
    termination_reason: [['none', /没(说|给|讲)|没理由|没有理由|无理由/], ['misconduct', (!window.LA.flags || window.LA.flags.on('P34')) ? /违纪|旷工|迟到|早退|违反|违规|犯错|处分|不服从|顶撞|顶嘴|骂(了)?(领导|老板|主管|经理|客人|顾客)|(跟|和)(领导|老板|主管|经理|客人|顾客)吵|睡岗|打架|泄露|泄密|玩手机|上班睡觉|偷|喝酒|赌博|吃回扣|收回扣/ : /违纪|旷工|迟到|早退|违反|违规|犯错|处分|不服从|睡岗|打架|泄露|泄密/], ['incompetence', /胜任|业绩|能力|考核|绩效|不适合|不合适|干不好|末位|淘汰/], ['layoff', /裁员|经营|效益|优化|困难|撤|没钱|亏损|倒闭|关门|搬迁|调整|岗位(取消|没了)|部门(取消|没了)/], ['other', (!window.LA.flags || window.LA.flags.on('P34')) ? /试用期|不符合录用|其他|别的理由|态度|不听话|不配合|不合群|看我不顺眼|年纪|年龄|岁数|太老|怀孕|生孩子|结婚/ : /试用期|不符合录用|其他|别的理由|态度|不听话|不配合|不合群|看我不顺眼/]],
    hr_role: [['no', /不是|不属于|不算|普通|一线/], ['yes', /人事|HR|hr|人力|管理层|经理|主管|总监|负责人/]],
    signed_exit_doc: [['no', /没签|不签|拒绝|没有签|没同意/]],
    ...((!window.LA.flags || window.LA.flags.on('P34')) ? { signed_contract: [['yes', /^(签的是|是)?电子(劳动)?合同|在(钉钉|企业微信|飞书|手机|网上|App|APP)上签(的|了)/]] } : {}),   // 第 179 轮：电子合同也是书面合同   // 第 145 轮：「让我签我没签」
    labor_proof: [['social', /社保|五险|公积金/], ['payroll', /流水|转账|银行|对公/], ['badge', /工牌|工作证|考勤|打卡/], ['chat', /群|聊天/], ['none', /都没有|什么都没有|没有/]],
  };
  function spokenChoice(slot, text) {
    const t = text.replace(/\s+/g, '');
    if (/^(不知道|不清楚|不记得|忘了|记不清|有点|有些|是不是|有没有|不确定|说不清)/.test(t)) return null;
    if ((!window.LA.flags || window.LA.flags.on('P34')) && slot.key === 'separation' && /(让|叫|逼|要|劝|要求|暗示)我[^，。]{0,4}(主动|自己)?(离职|辞职)/.test(t) && !/我[就也只]?(自己)?(写了|提了|交了|签了|就辞|还是辞)/.test(t)) return null;   // 第 182 轮：「公司让我自己辞职」是劝退，不当成自己辞职，换个问法再问
    if (slot.key === 'signed_contract' && /没(给|发|留)(我)?[^签]{0,2}(合同|一份|副本)|合同(都)?在公司/.test(t) && !/没签|签了|签过/.test(t)) return null;   // 第 144 轮：「没给我合同」可能是签了但公司没给副本，不当成没签，换个问法再问
    const vals = slot.options.map(o => o.value);
    const hit = (CHOICE_WORDS[slot.key] || []).find(([v, re]) => vals.includes(v) && re.test(t));
    if (hit) return hit[0];
    const byLabel = slot.options.find(o => t.length >= 2 && (o.label.includes(t) || t.includes(o.label)));
    if (byLabel) return byLabel.value;
    if (vals.includes('yes') && vals.includes('no')) {
      if (/^(没|没有|无|不是|不|否|从没|从来没|一直没)/.test(t)) return 'no';
      if (/^(有|是|签了|签过|对|嗯|交了|欠了|欠)/.test(t)) return 'yes';
    }
    return null;
  }
  function parseDate(s) {
    const m = s.match(/(\d{4})\s*[年\-./]\s*(\d{1,2})(?:\s*[月\-./]\s*(\d{1,2}))?/);
    if (!m || +m[2] < 1 || +m[2] > 12 || (m[3] && (+m[3] < 1 || +m[3] > 31))) return null;   // 模型或用户给出 13 月、32 日这类日期时不收
    if (m[3] && (!window.LA.flags || window.LA.flags.on('P34')) && new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).getUTCDate() !== +m[3]) return null;   // P34：2 月 30 日这类不存在的日期不收
    const p = n => String(n).padStart(2, '0');
    return `${m[1]}-${p(m[2])}-${p(m[3] || 1)}`;
  }

  // 在一句话里找城市名：先找完整的地级市名，再去掉「市」「地区」等后缀比
  const CITY_NAMES = G.PROVINCES.flatMap(p => p.cities).sort((a, b) => b.length - a.length);
  const short = c => c.replace(/(市|地区|盟|林区)$/, '').replace(/(土家族|苗族|藏族|羌族|彝族|朝鲜族|蒙古族|哈尼族|壮族|傣族|白族|景颇族|傈僳族|布依族|侗族|回族|柯尔克孜|哈萨克|蒙古|自治州|自治)+$/, '');
  function findCity(text) {
    if (F.cityText) text = F.cityText(text);
    // 变量 P27：区县名认城市（F.cityAlias）。直接说了地级市的以地级市为准；只匹配到「朝阳」且有「朝阳区」这类区名时用区名对应的城市
    const alias = F.cityAlias ? F.cityAlias(text) : null;
    if (alias) { const named = CITY_NAMES.find(c => text.includes(c) && !(c === '朝阳' && /朝阳区/.test(text)) && !/(注册|总部|老板|老家|户口|籍贯)[^，。]{0,3}$/.test(text.slice(Math.max(0, text.indexOf(c) - 5), text.indexOf(c)))); return named || alias; }
    // 同属 P27：话里有几个城市名时（「在深圳一家叫北京华联的公司」），紧跟「在、到、去」的优先，其次取最先出现的；原来按省份顺序取第一个
    if (F.cityText && (!window.LA.flags || window.LA.flags.on('P27'))) {
      const hits = [];
      for (const c of CITY_NAMES) for (let i = text.indexOf(c); i >= 0; i = text.indexOf(c, i + 1)) {
        const pre = text.slice(Math.max(0, i - 3), i);
        const pre5 = text.slice(Math.max(0, i - 5), i);   // 第 128 轮：「我一直在合肥」算本人工作地；「公司注册在上海」「老板在北京」「老家」不算
        hits.push({ c, i, score: /(注册|总部|老板|老家|户口|籍贯)[^，。]{0,3}$/.test(pre5) ? 0 : /(我|现在|目前|现|一直|都|还)在$/.test(pre) ? 3 : /[在到去于]$/.test(pre) ? 2 : 1 });
      }
      if (new Set(hits.map(h => h.c)).size > 1) {
        const top = Math.max(...hits.map(h => h.score)), best = hits.filter(h => h.score === top).sort((a, b) => a.i - b.i);
        return (top === 3 ? best[best.length - 1] : best[0]).c;   // 「我在、现在在」取最后说的那个，其余取最先出现的
      }
    }
    for (const c of CITY_NAMES) if (text.includes(c)) return c;
    for (const c of CITY_NAMES) { const s = short(c); if (s.length >= 2 && text.includes(s)) return c; }
    return null;
  }

  function directAnswer(slot, text) {
    if (slot.type === 'city') { const c = findCity(text); return c ? { city: c } : {}; }
    if (slot.type === 'number') {
      // 变量 P34：问欠多少时答「欠了两个月」，记月数，金额由 derive 用月工资乘（原来会把「2个月」当成 2 元）
      const mo = slot.key === 'wages_owed_amount' && (!window.LA.flags || window.LA.flags.on('P34')) && !/元|块|万|千|\d{3,}/.test(text) && text.match(/(\d+|[一两二三四五六七八九十])\s*个(?:半)?月/);
      if (mo) return { wages_owed_months: ({ 一: 1, 两: 2, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 }[mo[1]] || +mo[1]) + (/个半月/.test(mo[0]) ? 0.5 : 0) };
      // 同属 P34（第 177 轮）：问欠多少答「10月8000，11月4000」原来记成 10 元，按月相加；答「半个月」记 0.5 个月
      if (slot.key === 'wages_owed_amount' && (!window.LA.flags || window.LA.flags.on('P34'))) {
        if (/\d{1,2}月(份)?(的)?(工资)?[^\d，。]{0,3}\d{3,}/.test(text)) { const k = F.keywordExtract('公司拖欠工资，' + text); if (k.wages_owed_amount) return { wages_owed_amount: k.wages_owed_amount, ...(k.wages_owed_months ? { wages_owed_months: k.wages_owed_months } : {}) }; }
        if (/^[^\d元块万千]*半个月/.test(text)) return { wages_owed_months: 0.5 };
      }
      // 同属 P34（第 176 轮）：「3到4千」取小的（原来记成 3 元）；「不到8000」不当金额，再问一次
      if (!window.LA.flags || window.LA.flags.on('P34')) { text = text.replace(/(\d)\s*(?:到|至|-|~|～|、)\s*\d(千|万|k|K|w|W)/g, '$1$2'); if (/(不到|不足|没到|低于)\s*\d/.test(text)) return {}; }
      const m = (!window.LA.flags || window.LA.flags.on('P34')) ? [...text.replace(/,/g, '').matchAll(/(\d+(?:\.\d+)?)\s*(万|千|k|K|w|W)?(\d)?(?!\d)/g)].find(x => !/^\s*(个|月|号|日|年|天|岁|小时)/.test(text.replace(/,/g, '').slice(x.index + x[0].length))) : text.replace(/,/g, '').match(/(\d+(?:\.\d+)?)\s*(万)?/);   // 同属 P34（第 177 轮）：「10月的8000和11月的一半」不把 10 当金额   // P34：「6k」「1.2w」不再认成 6 元、1.2 元；「1w2」「1万2」是 12000
      if (m) return { [slot.key]: parseFloat(m[1]) * (/万|w/i.test(m[2] || '') ? 10000 : /千|k/i.test(m[2] || '') ? 1000 : 1) + (m[3] && /万|w/i.test(m[2] || '') ? +m[3] * 1000 : m[3] && /千|k/i.test(m[2] || '') ? +m[3] * 100 : 0) };
      // 同属 P34：「欠了两个月，一共一万一」——中文金额交给关键词识别的欠薪总数
      if (slot.key === 'wages_owed_amount' && (!window.LA.flags || window.LA.flags.on('P34'))) { const k = F.keywordExtract('公司拖欠工资，' + text); if (k.wages_owed_amount) return { wages_owed_amount: k.wages_owed_amount }; }
      const cn = F.keywordExtract('每月' + text).monthly_wage;   // 「八千左右」「七八千」这类口语金额
      return cn ? { [slot.key]: cn } : {};
    }
    const p34 = !window.LA.flags || window.LA.flags.on('P34');
    if (slot.type === 'date') { const d = (p34 && /旬|春节|过年|年中/.test(text) ? parseDate(spokenDate(text)) : null) || parseDate(text) || (p34 ? parseDate(spokenDate(text)) : null); return d ? { [slot.key]: d } : {}; }
    if (slot.type === 'text') {
      if (p34 && /^(不知道|不清楚|不记得|忘了|记不清|没有|没|不确定)[。！!.]?$/.test(text.trim())) return {};   // P34：答「不知道」不当成公司名
      // 同属 P34：问公司全称时答了别的事（「有社保」「签了」「8000」），不当公司名；像名字的（带公司、厂、店或 4 个字以上没有这些词）才收
      if (p34 && slot.key === 'company_name' && ((/社保|合同|工资|签了|没签|辞退|欠|^\d+$|^(有|是|对|好|嗯)|每月|月薪|\d{3,}|元$|块$/.test(text.trim()) && !/公司|厂|店|集团|有限|中心|医院|学校|酒店/.test(text)) || /^(就是|是|一个|一家|是个|是家)?(一个|一家|个|家)?(小|大|私人|民营|外地)?的?(厂|公司|店|工厂|作坊|工地)(子)?[。！!.]?$/.test(text.trim()))) return {};   /* 第 170 轮：「每月6500」「就是一个小厂」不当公司名 */
      return { [slot.key]: text.trim() };
    }
    if (p34 && slot.type === 'choice' && slot.options) {
      const v = spokenChoice(slot, text); if (!v) return {};
      const mo = slot.key === 'wages_owed' && v === 'yes' && text.match(/(\d+|[一两二三四五六七八九十])\s*个月/);   // 「欠了三个月」顺带记月数，金额由 derive 用月工资乘
      return mo ? { wages_owed: 'yes', wages_owed_months: { 一: 1, 两: 2, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 }[mo[1]] || +mo[1] } : { [slot.key]: v };
    }
    if (slot.type === 'multi' && (/^(都)?(没有|没|无|不是|都不是)[。！!.]?$/.test(text.trim()) || (p34 && /^(都|全都|一个都)?(不符合|没有符合的|不是|没有)[的。！!.]?$/.test(text.trim())))) return Object.fromEntries(slot.keys.map(k => [k, 'no']));   // P34：按钮上写的「都不符合」打出来也认
    return {};
  }

  // 事实与理由：把对话、补正、材料识别、证据、请求合并成一份记录（flow.buildRecord，不含金额和待确认参数），交模型总结
  async function draftReasons(st, claims, record, evidenceList) {
    const fallback = templateReasons(st, claims);
    const sample = await samplePromise;
    if (!sample) return fallback;
    const prompt = `请根据下面这份劳动争议案件记录，为劳动仲裁申请书总结「事实与理由」部分。
要求：第三人称称「申请人」「被申请人」；把对话、补充细节、材料里的事实合并去重，按时间顺序陈述；只使用记录里有的事实，不要补充任何记录里没有的事实、日期或数字；不要写任何金额；不要做法律定性，不要写法条；关键事实后用括号标出能证明它的证据编号，如「（见证据 2：辞退聊天记录）」，只能用下面证据目录里的编号；最后一段写「为维护申请人的合法权益，特依法申请仲裁，请求支持申请人的仲裁请求。」；400 字以内；只输出正文。
案件记录：${JSON.stringify(record)}
证据目录：${(evidenceList || []).map((t, i) => `证据 ${i + 1}：${t}`).join('；') || '暂无'}`;
    try {
      const r = await sample(prompt, { cache: false });
      const text = (r.text || '').trim();
      // 代码校验：出现金额或记录里没有的日期，就不用模型稿，退回代码模板
      return text && !W.checkReasons(text, st.facts, record.user_words).length ? text : fallback;
    } catch (e) { return fallback; }
  }

  function templateReasons(st, claims) {
    const f = st.facts, L = labelOf;
    const parts = [];
    parts.push(`申请人于 ${f.start_date || '____'} 入职被申请人${f.company_name ? '（' + f.company_name + '）' : ''}，月工资约 ${f.monthly_wage ? E.yuan(f.monthly_wage) : '____'} 元。`);
    if (f.signed_contract) parts.push(`双方${f.signed_contract === 'yes' ? '签订了' : f.signed_contract === 'later' ? '于 ' + (f.contract_signed_date || '____') + ' 补签了' : '未签订'}书面劳动合同。`);
    if (f.separation === 'company_terminated') parts.push(`${f.end_date || '____'}，被申请人以${{ written: '书面', chat: '微信或短信', oral: '口头' }[f.termination_form] || '____'}方式通知申请人解除劳动关系，${f.termination_reason === 'none' ? '未说明任何理由' : '理由为' + (L('termination_reason', f.termination_reason) || '____')}。`);
    for (const t of (st.supplements || []).map(x => x.text)) parts.push('申请人补充：' + (/[。！？]$/.test(t) ? t : t + '。'));
    if (f.wages_owed === 'yes') parts.push(`被申请人尚欠申请人工资 ${f.wages_owed_amount ? E.yuan(f.wages_owed_amount) : '____'} 元未支付。`);
    parts.push('为维护申请人的合法权益，特依法申请仲裁，请求支持申请人的仲裁请求。');
    return parts.join('\n');
  }

  function labelOf(key, value) {
    const s = F.SLOTS[key];
    if (!s || value == null) return '';
    if (s.options) { const o = s.options.find(o => o.value === value); return o ? o.label : value; }
    return String(value);
  }

  // ---------- 状态 ----------
  const STORE = 'la-cases-v1';
  function loadCases() { try { return JSON.parse(localStorage.getItem(STORE) || '[]'); } catch (e) { return []; } }
  function saveCases(list) { try { localStorage.setItem(STORE, JSON.stringify(list)); } catch (e) { } }

  function blankCase() {
    return {
      id: 'c' + Date.now(), title: '', updated: null, page: 'P1', facts: {}, manual: {}, uncertain: {}, pending: {}, supplements: [], evPurpose: {}, sources: {}, autoTicked: [], asks: [], archive: [], confirmed: false, userClaims: {},
      chat: [{ role: 'ai', text: GREETING }], evidence: { labor_relation: [], wage: [], termination: [] }, selected: [], recognized: [], avgWage: null, minWage: null, regAvgWage: null, regMinWage: null,
      app: { applicant: { name: '', gender: '', ethnicity: '', birth: '', hukou: '', id_type: '居民身份证', id_no: '', address: '', phone: '', service_address: '', email: '' },
        respondent: { name: '', company_type: '', credit_code: '', legal_rep: '', legal_rep_title: '', address: '', office_address: '', contact: '', contact_title: '', phone: '' }, reasons: '', step: 1,
        agent: { on: false, type: 'general', name: '', gender: '', age: '', work: '', residence: '', phone: '' } },
      cloud: null, qa: [], hashes: [], recordings: [], aiRisks: null, hearing: null, negotiation: null, claimSnap: null, claimLog: [], lastTrigger: '', exported: {}, notice: null, defense: null, outline: null,
      checked: {}, submission: { preApplied: '', reviewPassed: '', sentOrChecked: '', submitted: '', receiptNo: '', accepted: '', evidenceDeadline: '', hearing: '', awardReceived: '', finalAward: false },
      outcome: { kind: '', caseNo: '', payDays: '', awarded: {}, extra: [], paid: '', sued: false, read: false, notAccepted: [], companyArgs: '', court: '' },
    };
  }

  const GREETING = '你好，我是劳动仲裁助手。请先说说你的情况：在哪个城市上班、做了多久、每月工资多少、公司做了什么。说不全没关系，缺的我再问。\n如果你已经算过想要多少，也可以直接告诉我，我来核对。合同、聊天截图、录音可以点输入框右侧的「＋」一起发过来。';
  const PAGES = [
    { id: 'P1', name: '对话' }, { id: 'P2', name: '分析' }, { id: 'P5', name: '准备材料' },
    { id: 'P8', name: '怎么交' }, { id: 'P9', name: '开庭' }, { id: 'P10', name: '结果' },
  ];
  // 旧页面合并：测算、报告并入分析；申请书、提交包并入准备材料（按步骤设计第 2、4 步）
  const PAGE_ALIAS = { P3: 'P2', P4: 'P2', P6: 'P5', P7: 'P5' };
  const pageName = p => (PAGES.find(x => x.id === (PAGE_ALIAS[p] || p)) || {}).name || '对话';

  createApp({
    setup() {
      const st = reactive(blankCase());
      // 变量开关（web/flags.js）：关掉的变量页面回到改动前的样子
      const flagOn = id => !window.LA.flags || window.LA.flags.on(id);
      // 用户自己说过的请求：劳动关系以外的要件都已满足（P1 粗估和 P6 默认勾选共用）
      const heardClaim = c => (c.elements || []).every(e => e.key === 'labor_relation' || e.key === 'no_lawful_reason' || e.status === '已满足');   // 解除理由由公司举证，不算用户要说的
      const ui = reactive({ reply: '', busy: false, prepOpen: '', drawer: false, cases: loadCases(), tab: 'detail', missing: [], focusQ: '', supp: '', evBusy: false, exportText: '', editing: false, toast: '', qaOpen: false, qaInput: '', qaBusy: false, recText: '', recBusy: false, recQuotes: [], recPick: {}, dictating: false, dictPartial: '', canDictate: false, riskBusy: false, hearBusy: false, awardBusy: false, multi: {}, negoBusy: false, delId: '', renameId: '', renameText: '', dictTarget: 'rec', attachOpen: false, addClaims: {}, outlineBusy: false, docBusy: '', privacyOpen: false, shareImg: '', cloudImprove: false, cloudErr: false, hasCloud: !!window.LA_API_BASE, bigText: document.documentElement.classList.contains('big') });
      let dictObj = null;
      dictationPromise.then(d => { dictObj = d; ui.canDictate = !!d; });

      const allCities = G.PROVINCES.flatMap(p => p.cities.map(c => ({ city: c, province: p.province })));
      // 社平工资按「用人单位所在」城市取，最低工资同；年度取解除时的上年度（校准文档 L-04、4.1）
      // 社平工资和最低工资按劳动合同履行地（工作城市）取；注册地标准更高且合同约定按注册地执行时，才取注册地（实施条例第 14 条）
      function stdOf(city, avg, min) {
        const s = city && G.provinceOf(city) ? G.standardsFor(city, st.facts.end_date || today()) : null;
        if (!s) return null;
        const out = { ...s, origin: { ...s.origin } };
        if (avg) { out.avg_wage = +avg; out.origin.avg_wage = '你填写'; }
        if (min) { out.min_wage = +min; out.origin.min_wage = '你填写'; }
        return out;
      }
      const std = computed(() => {
        const work = stdOf(st.facts.city, st.avgWage, st.minWage);
        if (!st.facts.agreed_registered_std) return work;
        const reg = stdOf(st.facts.company_city, st.regAvgWage, st.regMinWage);
        return reg && reg.avg_wage && (!work || !work.avg_wage || reg.avg_wage > work.avg_wage) ? reg : work;
      });
      const stdCity = computed(() => std.value ? std.value.city : st.facts.city);
      const analysis = computed(() => E.analyze(st.facts, std.value, st.evidence, today()));
      const chosen = computed(() => analysis.value.claims.filter(c => st.selected.includes(c.id)));
      const conflicts = computed(() => E.conflicts(st.selected));
      const totals = computed(() => E.totals(chosen.value));
      const next = computed(() => F.nextSlot(st.facts, st.uncertain));
      const prog = computed(() => F.progress(st.facts));
      const factRows = computed(() => F.neededSlots(st.facts).map(({ key }) => ({ key, ...F.SLOTS[key], value: st.facts[key] })));
      // 事实摘要分两块：关键事实（决定能主张什么、金额多少，要用户确认）和其他信息（只展示）
      const KEY_FACTS = ['separation', 'start_date', 'end_date', 'monthly_wage', 'signed_contract', 'contract_signed_date', 'termination_form', 'termination_reason', 'wages_owed_amount'];
      const factKey = computed(() => factRows.value.filter(r => KEY_FACTS.includes(r.key)));
      const factOther = computed(() => factRows.value.filter(r => !KEY_FACTS.includes(r.key)));
      const evidenceGroups = computed(() => {
        const groups = new Set(chosen.value.flatMap(c => R.CLAIMS[c.id].key_evidence));
        return R.EVIDENCE.filter(g => groups.has(g.group));
      });
      // 有区级数据的城市（目前是北京）按工作地所在区推荐仲裁委
      const districtName = d => d === '经开区' ? `${st.facts.city}经济技术开发区劳动人事争议仲裁委员会` : `${st.facts.city}市${d}${/[区县市]$/.test(d) ? '' : '区'}劳动人事争议仲裁委员会`;
      // 分流题是否适用：有的城市只对部分区问（广州、深圳），其余区一律归区
      const triageOn = computed(() => {
        const t = (std.value && std.value.application_format || {}).triage;
        return !!t && (!t.districts || t.districts.includes(st.facts.district));
      });
      const arbitration = computed(() => {
        if (!st.facts.city) return '';
        const fmt = std.value && std.value.application_format || {}, ds = fmt.districts;
        if (triageOn.value && st.facts.city_level === 'yes') return fmt.triage.yes.name;
        if (ds && st.facts.district && st.facts.district in ds) return districtName(st.facts.district);
        return `${st.facts.city}${/(市|自治州|盟|地区|林区)$/.test(st.facts.city) ? '' : '市'}劳动人事争议仲裁委员会`;
      });
      const institution = computed(() => {
        const f = std.value && std.value.application_format || {};
        if (triageOn.value && st.facts.city_level === 'yes') return f.triage.yes;
        return f.districts && st.facts.district ? f.districts[st.facts.district] : f.institution;
      });
      // 区县：从对话或公司住所里认出来（工作地优先，用户可在提交指引页改）
      watch(() => [st.facts.city, st.app.respondent.address, st.chat.length], () => {
        const ds = (std.value && std.value.application_format || {}).districts;
        if (!ds || st.facts.district) return;
        const find = text => Object.keys(ds).find(d => d === '经开区' ? /经开区|亦庄|经济技术开发区/.test(text) : text.includes(/[区县市]$/.test(d) ? d : d + '区'));
        const said = find(st.chat.filter(m => m.role === 'user').map(m => m.text).join(' '));
        const addr = find(st.app.respondent.address || '');
        if (said || addr) { st.facts.district = said || addr; st.sources.district = said ? '你在对话里说的' : '公司住所（如果工作地在别的区，请改）'; }
      });

      // 保存到本机：合并 0.5 秒内的改动再写一次（以前每按一个键都把全部案件读写一遍，案件多了会卡）
      let persistTimer = null;
      function persist() {
        clearTimeout(persistTimer);
        persistTimer = setTimeout(() => {
          persistTimer = null;
          if (!st.chat.some(m => m.role === 'user') && !st.recognized.length) return;   // 还没开始的空案件不进历史
          st.updated = new Date().toISOString();
          const list = loadCases().filter(c => c.id !== st.id);
          list.unshift(JSON.parse(JSON.stringify(st)));
          const next = list.slice(0, 20);
          saveCases(next);
          ui.cases = next;
        }, 500);
      }
      watch(st, persist, { deep: true });
      // 保存到云端（可选，见 web/sync.js）：只有配置了后端地址才出现
      const cloud = window.LA.sync && window.LA.sync.attach({
        st, watch, base: window.LA_API_BASE || '',
        getModel: () => serverModel ? serverModel.info.last : '',
        getOutcome: () => outcomeEvent.value,
        getCalc: () => chosen.value.length && !Object.keys(st.pending).length ? {
          ruleVersion: R.VERSION, total: totals.value.total,
          claims: chosen.value.map(c => ({ id: c.id, tier: c.tier, amount: c.calc ? c.calc.amount : null, formula: c.calc ? c.calc.formula || null : null })),
        } : null,
        onError: e => { ui.cloudErr = true; console.warn('云端同步失败', e); },
      });
      async function cloudOn() { ui.cloudErr = false; await cloud.enable(ui.cloudImprove); if (!ui.cloudErr) flash('已保存到云端，可随时删除'); }
      function cloudImprove() { if (st.cloud) cloud.setImprove(st.cloud.improve); }
      window.addEventListener('pagehide', () => { if (persistTimer && st.chat.some(m => m.role === 'user')) { clearTimeout(persistTimer); const list = loadCases().filter(c => c.id !== st.id); list.unshift(JSON.parse(JSON.stringify(st))); saveCases(list.slice(0, 20)); } });

      // ---------- 信息链：所有来源（对话、补正、照片、点选、手改）都写进同一份案件数据，并记下来源 ----------
      const ALL_EVIDENCE = R.EVIDENCE.flatMap(g => g.options);
      const ISSUE_SAY = { over_age: '已过法定退休年龄', pregnancy: '在孕期、产期或哺乳期', medical_leave: '生病或受伤在治疗', part_time: '做的是兼职或按小时计的工作', domestic: '是家庭直接雇的保姆或月嫂', deposit: '公司收了押金或扣了证件' };
      // 变量 P34（第 133 轮）：补充时说了加班、社保、工伤这类新情况，也在补充记录里复述一句（原来没反应，像没听见）
      const ISSUE_MORE = { overtime: '提到加班', annual_leave: '提到年假', social_insurance: '提到社保', work_injury: '提到工伤', platform_work: '提到平台接单或外包', dispatch: '提到劳务派遣', subcontract: '提到挂靠或包工头' };
      const sayIssue = x => ISSUE_SAY[x] || (flagOn('P34') && ISSUE_MORE[x]);
      let newIssues = [];   // 同属 P34：补充记录只复述这次新提到的
      // 同属 P45–P47：用户说「我没怀孕」「不是退休返聘」时，把之前认出的去掉（原来认错了只能清空记录重来）
      const ISSUE_NEG = { domestic: ['P50', /家政公司[^，。]{0,8}(签|发工资|员工|派)|(不是|并不是)[^，。]{0,2}(保姆|月嫂|育儿嫂)/], part_time: ['P49', /(不是|并不是|不算)[^，。]{0,2}(兼职|小时工|钟点工|非全日制)|全职|每天[^，。]{0,4}(8|八|9|九|10|十|7|七|6|六|5|五)个?(半)?小时/], over_age: ['P45', /(没|没有|不是|并不是|还没)[^，。]{0,3}(退休|超龄|返聘|到退休年龄|领养老金)/], pregnancy: ['P46', /(没|没有|不是|并没有?)[^，。]{0,3}(怀孕|怀孕的|在孕期|哺乳期|休产假)/], medical_leave: ['P47', /(没|没有|不是)[^，。]{0,3}(生病|住院|病假|做手术)/] };
      function dropIssues(text) {
        const had = st.facts.other_issues || [];
        const drop = had.filter(x => ISSUE_NEG[x] && flagOn(ISSUE_NEG[x][0]) && ISSUE_NEG[x][1].test(text));
        if (drop.length) st.facts.other_issues = had.filter(x => !drop.includes(x));
        return drop.map(x => ISSUE_SAY[x]);
      }
      function merge(found, source) {
        source = source || '你在对话里说的';
        const changed = [];
        for (const [k, v] of Object.entries(found)) {
          if (st.manual[k] || k === 'company_offer_note') continue;
          if (k === 'other_issues') {
            const had = st.facts.other_issues || [];
            st.facts.other_issues = [...new Set([...had, ...v])];
            newIssues = v.filter(x => !had.includes(x));
            if (v.some(x => !had.includes(x) && sayIssue(x))) changed.push('other_issues');   // 变量 P45–P47 认出的身份情形要复述给用户
            continue;
          }
          if (st.facts[k] === v) continue;
          // 用户确认过事实以后，AI 不能直接改影响请求或金额的字段，只能提出来让用户选
          const old = st.facts[k];
          if (st.confirmed && old != null && old !== '' && (D.DECISIVE.includes(k) || W.CALC_KEYS.includes(k))) {
            addAsk({ key: k, label: (F.SLOTS[k] || {}).label || k, values: [{ v: old, source: st.sources[k] || '你之前说的' }, { v, source }] });
            continue;
          }
          st.facts[k] = v; st.sources[k] = k === 'company_offer' && found.company_offer_note || source; changed.push(k); if (W.CALC_KEYS.includes(k)) st.pending[k] = true;
        }
        return changed;
      }
      // 由已知事实推出的值（如按月数算欠薪合计），代码算，标「待确认」
      function applyDerived() {
        const d = F.derive(st.facts), keys = [];
        for (const [k, v] of Object.entries(d)) if (!st.manual[k] && st.facts[k] !== v) { st.facts[k] = v; st.sources[k] = '按你说的月数和金额计算'; keys.push(k); if (W.CALC_KEYS.includes(k)) st.pending[k] = true; }
        return keys;
      }
      // 来源之间对不上、又会影响请求或金额时，弹卡问用户以哪个为准；选完两个值都留档
      function addAsk(a) {
        if (st.asks.some(x => x.key === a.key && x.values.some(y => y.v === a.values[1].v))) return;
        st.asks.push(a);
      }
      function resolveAsk(i, val) {
        const a = st.asks[i];
        st.facts[a.key] = val.v; st.manual[a.key] = true; st.sources[a.key] = '你确认的';
        delete st.pending[a.key];
        st.archive.push({ ...a, chosen: val.v, at: new Date().toISOString() });
        st.asks.splice(i, 1);
      }
      // 抽取结果整体入链：事实、当事人信息、提到的证据
      function ingest(r, source) {
        const changed = merge(r.facts, source);
        if (changed.length) st.lastTrigger = source;
        changed.push(...applyDerived());
        const party = D.apply('chat', r.parties || {}, { facts: st.facts, manual: st.manual, applicant: st.app.applicant, respondent: st.app.respondent, sources: st.sources }, source);
        (party.asks || []).forEach(addAsk);
        const ticked = tickEvidence(r.evidence || []);
        const claims = Object.keys(r.claims || {});
        for (const id of claims) st.userClaims[id] = r.claims[id] != null ? r.claims[id] : (st.userClaims[id] != null ? st.userClaims[id] : null);
        return { changed, party: party.filled, ticked, claims };
      }
      function tickEvidence(tags) {
        const ticked = [];
        for (const tag of tags) {
          const g = R.EVIDENCE.find(g => g.options.includes(tag));
          if (g && !st.evidence[g.group].includes(tag)) { st.evidence[g.group].push(tag); ticked.push(tag); }
        }
        return ticked;
      }
      // 对话里说过的材料（如「有社保」「微信上通知的」）对应的证据，自动勾上一次；用户取消后不再勾
      watch(() => D.impliedEvidence(st.facts).map(x => x[1]).join(), () => {
        const tags = D.impliedEvidence(st.facts).map(x => x[1]).filter(t => !st.autoTicked.includes(t));
        st.autoTicked.push(...tags); tickEvidence(tags);
      }, { immediate: true });
      // 营业执照、合同上读到公司住所后，带出注册地城市（用于注册地标准）
      watch(() => st.app.respondent.address, a => {
        const c = a && findCity(a);
        if (c && !st.facts.company_city && !st.manual.company_city) { st.facts.company_city = c; st.sources.company_city = st.sources['respondent.address'] || '公司住所'; }
      }, { immediate: true });

      function recapOf(keys) {
        return keys.filter(k => F.SLOTS[k] || F.PARAM_SLOTS[k] || k === 'other_issues').map(k => k === 'other_issues' ? (flagOn('P34') ? newIssues : st.facts.other_issues || []).filter(x => sayIssue(x)).map(x => sayIssue(x)).join('；') : `${(F.SLOTS[k] || F.PARAM_SLOTS[k]).label}：${display(k, st.facts[k])}`).filter(Boolean).join('；');
      }
      function display(k, v) {
        if (v == null || v === '') return '未填';
        const s = F.SLOTS[k] || F.PARAM_SLOTS[k];
        if (s && s.type === 'number') return /months$/.test(k) ? `${+v} 个月` : E.yuan(+v) + ' 元';   // 欠薪月数不是金额（原来显示成「2 元」）
        return labelOf(k, v);
      }

      const routed = new Set();
      function askNext() {
        for (const r of analysis.value.routes) if (!routed.has(r.id)) {
          routed.add(r.id);
          st.chat.push({ role: 'ai', text: `提醒：你说的情况涉及「${r.title}」。${r.why}我先把其他事实问完，分析页会单独列出建议。` });
        }
        const n = next.value;
        if (!n) { st.chat.push({ role: 'ai', text: '主要事实都了解了。下面是我记下的事实，请核对一下，有不对的可以直接改。', summary: true }); return; }
        st.chat.push({ role: 'ai', text: (q => flagOn('P35') && st.facts.separation === 'still_employed' ? q.replace('离职前 12 个月', '最近 12 个月') : q)(n.useAlt ? n.alt : n.ask), slot: n.key, options: n.options || null, type: n.type, usedBy: n.usedBy, ...(n.keys ? { keys: n.keys } : {}) });
      }

      async function answer(text) {
        text = (text || ui.reply).trim();
        if (!text || ui.busy) return;
        const first = !st.chat.some(m => m.role === 'user');
        const slot = first ? null : next.value;
        st.chat.push({ role: 'user', text }); ui.reply = '';
        ui.busy = true; scrollChat();
        const r = await extract(text, st.facts, slot, ALL_EVIDENCE);
        // 已有城市时，只有在问城市这一步才改（避免公司名里的地名把城市覆盖掉）
        if (st.facts.city && !(slot && slot.key === 'city')) delete r.facts.city;
        const { changed, party, ticked, claims } = ingest(r, '你在对话里说的');
        const dropped = dropIssues(text);
        ui.busy = false;
        const extra = (dropped.length ? `已去掉「${dropped.join('、')}」。` : '') + (party.length ? `申请书里的${party.join('、')}已帮你填上。` : '') + (ticked.length ? `证据清单已勾上：${ticked.join('、')}。` : '')
          + (claims.length ? `你提到要主张：${claims.map(id => R.CLAIMS[id].title + (st.userClaims[id] != null ? `（你算的 ${E.yuan(st.userClaims[id])} 元）` : '')).join('、')}。我会按你的事实逐项核对能不能主张，金额按法定公式重算后和你的对照。` : '');
        const heard = first && F.restate(st.facts, changed);
        if (first) st.chat.push({ role: 'ai', text: heard ? `我听到的是：${heard}。说得不对的直接告诉我，我来改。${extra}` : extra || '好的，我们一个个来。' });
        else if (changed.length || extra) st.chat.push({ role: 'ai', text: (changed.length ? `记下了：${recapOf(changed)}。` : '') + extra });
        else if (slot) { for (const k of slot.keys || [slot.key]) st.uncertain[k] = (st.uncertain[k] || 0) + 1; st.chat.push({ role: 'ai', text: '这句话我没有读出答案。请点上面的选项，或换种说法再发一次。' }); }
        // 变量 P36：事实都问完了、这句话又没读出要改的，不再把整张核对卡重发一遍
        // 同属 P36（第 170 轮）：核对卡出来后直接打「没问题」「都对」，就当点了「关键事实没问题，确认」，不再回「没读出要改哪项」
        else if (flagOn('P36') && /^(没问题|没有问题|没错|都对|全对|对的?|是的|确认|确定|可以|好的?|行|嗯+|ok|OK|核对无误|都没问题)[了的啊呀吧哈]?[，,。.！!～~ ]*(没问题|都对|确认|可以)?[。.！!～~ ]*$/.test(text)) { st.chat.push({ role: 'ai', text: '好的，按这些事实给你做分析。' }); toAnalysis(true); return; }
        else if (flagOn('P36')) { st.chat.push({ role: 'ai', text: '这句我没读出要改哪项事实，已经记在对话里，写事实与理由时会参考。要改某一项，直接说新的内容（比如「入职是 2023 年 9 月」）；都对的话，点「先看分析 →」。' }); scrollChat(); return; }
        // 变量 P15：说的是还算不了的事（加班费、年假、社保），第一句就讲清楚，不让用户答完一串问题才在页面底部看到「暂不支持」
        const uns = analysis.value.unsupported;
        if (first && flagOn('P15') && uns.length) st.chat.push({ role: 'ai', text: `你提到的「${uns.map(u => u.title).join('、')}」我现在还算不了金额。可以先把能证明的材料存好（考勤、打卡、加班审批、工资条、社保缴费记录），时效紧的先申请仲裁保住时效。下面我再问几句，看看有没有被辞退、欠薪、没签合同这类我能算的。` });
        askNext(); scrollChat();
      }

      function pick(slotKey, opt) {
        st.chat.push({ role: 'user', text: opt.label });
        st.facts[slotKey] = opt.value; st.sources[slotKey] = '你选的'; delete st.pending[slotKey];
        askNext(); scrollChat();
      }
      // 多选题（争议点排查）：选中的记「是」，其余记「否」
      function pickMulti(m) {
        const on = ui.multi[m.slot] || [];
        st.chat.push({ role: 'user', text: on.length ? m.options.filter(o => on.includes(o.value)).map(o => o.label).join('；') : '都没有' });
        for (const k of m.keys) { st.facts[k] = on.includes(k) ? 'yes' : 'no'; st.sources[k] = '你选的'; }
        delete ui.multi[m.slot];
        askNext(); scrollChat();
      }
      function toggleMulti(slot, v) { const a = ui.multi[slot] || (ui.multi[slot] = []); const i = a.indexOf(v); if (i >= 0) a.splice(i, 1); else a.push(v); }
      function notSure(slotKey) {
        st.chat.push({ role: 'user', text: '不确定，跳过' });
        const keys = (next.value && next.value.key === slotKey && next.value.keys) || [slotKey];
        for (const k of keys) st.uncertain[k] = 2;   // 点「不确定」直接跳过，不再换问法（以前要点两次，容易以为卡住）
        // 金额相关的题跳过时说清：不会按 0 算，告诉她去哪查、说个大概也行
        const HINT = {
          monthly_wage: '这一题先跳过，不会按 0 算：先按当地最低工资给你算一个保底数。说个大概也行，比如「每月到手七八千」；工资条、银行卡流水、「个人所得税」App 的收入纳税明细里都能查到，截图发给我也可以。',
          wages_owed_amount: '这一题先跳过，不会按 0 算。说个大概也行，比如「三个月没发，每月八千左右」，我来算合计；工资条或银行流水截图发给我也可以。',
        };
        st.chat.push({ role: 'ai', text: keys.map(k => HINT[k]).find(Boolean) || '这一题先跳过，之后可以在事实摘要里补充。' });
        askNext(); scrollChat();
      }
      function scrollChat() { nextTick(() => { const el = document.getElementById('chat-end'); if (el) el.scrollIntoView({ block: 'end', behavior: 'smooth' }); }); }

      function editFact(k, v) {
        const s = F.SLOTS[k] || F.PARAM_SLOTS[k];
        delete st.pending[k];
        if (v === '' || v == null) { delete st.facts[k]; delete st.manual[k]; return; }
        if (flagOn('P39') && s.type === 'number' && !(+v >= 0)) { flash('请填 0 或正数'); return; }   // 同属 P39（第 146 轮随机测试）：负数、非数字原来照存，算出负的赔偿金
        st.facts[k] = s.type === 'number' ? +v : v;
        st.manual[k] = true; st.sources[k] = '你改的'; st.lastTrigger = '你改了「' + s.label + '」';
      }
      // 用户核对后确认：模型读出的计算参数从「待确认」转为「已确认」，之后才出金额
      const pendingKeys = computed(() => W.unconfirmed(st.facts, st.pending));
      function confirmParams() { st.pending = {}; st.confirmed = true; }
      const gate = computed(() => {
        const g = baseGate.value;
        const miss = W.requiredMissing(st.app, chosen.value);
        const lock = { open: g.P6.open && !miss.length, why: g.P6.open ? (miss.length ? ['申请书还缺：' + miss.join('、')] : []) : ['先完成上一步'] };
        return { ...g, P7: lock, P8: lock, P9: lock, P10: lock };
      });
      const baseGate = computed(() => W.gates({ facts: st.facts, pending: st.pending, selected: st.selected, conflicts: conflicts.value, chosen: chosen.value, started: st.chat.some(m => m.role === 'user') }));

      // ---------- 请求清单：贯穿全程的变量（步骤设计「定量和变量」）----------
      // 快照 = 用户最近一次确认的请求清单；事实或证据变化后和快照比，有变化在页面顶部提示，用户确认后才生效，每一版留记录
      const claimNow = () => Object.fromEntries(analysis.value.claims.map(c => [c.id, { tier: c.tier, amount: pendingKeys.value.length || !c.calc ? null : c.calc.amount }]));
      function takeSnap() { st.claimSnap = { claims: claimNow(), at: new Date().toISOString() }; }
      function logClaims(lines) {
        st.claimLog.push({ v: st.claimLog.length + 1, at: new Date().toISOString(), page: pageName(st.page), trigger: st.lastTrigger || '', lines, selected: chosen.value.map(c => c.title) });
      }
      const claimDiff = computed(() => {
        const s = st.claimSnap;
        if (!s) return null;
        const now = analysis.value.claims, out = { added: [], removed: [], lines: [] };
        for (const c of now) {
          const b = s.claims[c.id];
          if (!b) { out.added.push(c); out.lines.push(`新出现可以主张的请求：${c.title}`); continue; }
          if (b.tier !== c.tier) out.lines.push(`${c.title}：把握从「${b.tier}」变为「${c.tier}」`);
          const a = c.calc && c.calc.amount;
          if (!pendingKeys.value.length && st.selected.includes(c.id) && b.amount != null && a != null && b.amount !== a) out.lines.push(`${c.title}：金额 ${E.yuan(b.amount)} 元 → ${E.yuan(a)} 元`);
        }
        for (const id of Object.keys(s.claims)) if (!now.some(c => c.id === id)) { out.removed.push(id); out.lines.push(`${R.CLAIMS[id].title}：按现在的事实已不成立，确认后取消勾选`); }
        return out.lines.length ? out : null;
      });
      // 快照时金额还没确认的，确认后静默补上，不算变化
      watch(() => pendingKeys.value.length, n => {
        if (n || !st.claimSnap) return;
        const now = claimNow();
        for (const [id, b] of Object.entries(st.claimSnap.claims)) if (b.amount == null && now[id]) b.amount = now[id].amount;
      });
      function confirmClaimDiff() {
        const d = claimDiff.value;
        if (!d) return;
        st.selected = st.selected.filter(id => !d.removed.includes(id));
        for (const c of d.added) if ((ui.addClaims || {})[c.id] && !E.conflicts([...st.selected, c.id]).length) st.selected.push(c.id);
        ui.addClaims = {};
        logClaims(d.lines);
        takeSnap();
      }

      function toAnalysis(confirm) {
        if (confirm === true) confirmParams();
        // 默认勾选：先按离职方式对应的补偿类型（2N / N / N+代通知金），再补上不互斥的其他请求；恢复劳动关系不默认勾
        const mine = Object.keys(st.userClaims).filter(id => analysis.value.claims.some(c => c.id === id));
        if (!st.selected.length && mine.length) { for (const id of mine) if (!E.conflicts([...st.selected, id]).length) st.selected.push(id); }
        if (!st.selected.length) {
          const pref = { '2N': ['illegal_termination'], N: ['economic_compensation'], 'N+notice': ['economic_compensation', 'notice_pay'] }[(analysis.value.severance || {}).type] || [];
          // 变量 P6：只默认勾选用户自己说过的请求（劳动关系以外的要件都已满足）。否则没提过的「拖欠工资」会被勾上又因缺金额卡住下一步，
          // 没说过没签合同的也会被算进二倍工资。其余请求仍在清单里，用户可以自己勾
          const ids = analysis.value.claims.filter(c => !flagOn('P6') || heardClaim(c)).map(c => c.id).filter(id => id !== 'reinstatement')
            .filter(id => !(flagOn('P45') && (st.facts.other_issues || []).includes('over_age')) || id === 'unpaid_wages')
            .filter(id => !(flagOn('P49') && (st.facts.other_issues || []).includes('part_time')) || id === 'unpaid_wages')
            .filter(() => !(flagOn('P50') && (st.facts.other_issues || []).includes('domestic')));   // 变量 P50：家庭雇的保姆不走仲裁，一项都不默认勾   // 同属 P49：非全日制只默认勾拖欠工资   // 同属 P45：超龄的只默认勾拖欠工资（能仲裁的那项），其余留给用户自己勾
          const pick = [];
          for (const id of [...pref.filter(id => ids.includes(id)), ...ids]) if (!pick.includes(id) && !E.conflicts([...pick, id]).length) pick.push(id);
          st.selected = pick;
        }
        if (!st.claimSnap) { takeSnap(); st.lastTrigger = '对话和事实摘要'; logClaims(['第一版请求清单']); }
        st.page = 'P2';
        window.scrollTo(0, 0);
      }
      function toggleClaim(id) {
        const i = st.selected.indexOf(id);
        const title = R.CLAIMS[id].title;
        if (i >= 0) st.selected.splice(i, 1); else st.selected.push(id);
        st.lastTrigger = '你调整了勾选';
        logClaims([`${i >= 0 ? '取消' : '勾选'}：${title}`]);
      }
      // 点证据标签：没勾的勾上并请用户上传照片（取消上传也保持勾选）；已勾的再点取消
      function toggleEvidence(group, opt) {
        const arr = st.evidence[group];
        const i = arr.indexOf(opt);
        if (i >= 0) { arr.splice(i, 1); return; }
        arr.push(opt);
        upload(D.kindOfTag(opt), opt, group + '|' + opt);
      }

      // ---------- 上传与识别 ----------
      const files = reactive({});          // 本次打开页面上传的文件，只在内存里，刷新后不保留
      function upload(kind, tag, slot) {
        const inp = document.createElement('input');
        inp.type = 'file'; inp.multiple = true;
        inp.accept = imgCaps.ok ? imgCaps.accept + ',application/pdf' : 'image/*,application/pdf';
        inp.onchange = () => { const list = [...inp.files]; if (list.length) recognize(kind, tag, slot || tag, list); };
        inp.click();
      }
      // 第一轮对话里直接传材料：每张单独识别类型，读到的写进信息链、勾上证据，在对话里回报
      // mode：camera 拍照 / album 相册 / file 文件（合同、身份证、聊天截图、PDF…）
      function uploadInChat(mode) {
        ui.attachOpen = false;
        pickFiles(mode, async list => {
          const first = !st.chat.some(m => m.role === 'user'), before = { ...st.facts };
          st.chat.push({ role: 'user', text: `上传了 ${list.length} 份材料：${list.map(f => f.name).join('、')}` });
          ui.busy = true; scrollChat();
          const lines = await intakeFiles(list);
          ui.busy = false; ui.busyText = '';
          // 一上来就发材料的，也先复述读到了什么，再问第一个缺的
          const heard = first && F.restate(st.facts, Object.keys(st.facts).filter(k => st.facts[k] !== before[k]));
          if (heard) lines.push(`我从材料里读到的是：${heard}。不对的直接告诉我，我来改。`);
          st.chat.push({ role: 'ai', text: lines.join('\n') + (st.asks.length ? '\n有和你说的对不上的地方，请在上方选以哪个为准。' : '') + (W.CALC_KEYS.some(k => st.pending[k]) ? '\n读到的日期和工资在测算页核对一下就行。' : '') });
          askNext(); scrollChat();
        });
      }
      // 选文件：camera 拍照 / album 相册 / file 文件（合同、截图、PDF、录音都行）/ audio 录音
      function pickFiles(mode, done) {
        const inp = document.createElement('input');
        inp.type = 'file'; inp.multiple = mode !== 'camera';
        const docs = imgCaps.ok ? imgCaps.accept + ',application/pdf' : 'image/*,application/pdf';
        inp.accept = mode === 'camera' || mode === 'album' ? 'image/*' : mode === 'audio' ? 'audio/*,.m4a,.amr,.mp3,.wav,.aac' : docs + ',audio/*,.m4a,.amr';
        if (mode === 'camera') inp.setAttribute('capture', 'environment');
        inp.onchange = () => { const list = [...inp.files]; if (list.length) done(list); };
        inp.click();
      }
      // 一股脑传进来的材料：录音走转写，照片和文件由 AI 判断类型、读字段、放进对应的证据组（分组只在后台）
      async function intakeFiles(list) {
        const lines = [];
        for (const f of list) {
          if (AU && AU.isAudio(f)) { lines.push(await handleRecording(f)); continue; }
          const r = await recognize('auto', '', 'chat|' + f.name, [f]);
          lines.push(`「${r.tag}」` + (r.filled.length ? `：记下了${r.filled.join('、')}` : '') + (r.ticked ? '，已放进证据清单' : '') + (r.note ? `（${r.note}）` : ''));
        }
        return lines;
      }
      // 录音：浏览器切段 → 后端语音识别转文字 → 文字模型抽事实、摘原话（代码核对每句都在文字稿里）→ 写进信息链
      // 不依赖聊天模型会不会听音频；录音本身不保存，只留文字稿在这台设备上
      async function handleRecording(f) {
        const h = await hashOf(f);
        if (st.hashes.includes(h)) return `「${f.name}」和之前传过的一模一样，已跳过`;
        if (!serverModel || !AU) return `「${f.name}」是录音。这个测试环境还不能直接转写：可以在微信里长按语音选「转文字」，或用手机录音机自带的转写，把文字直接发给我。正式版部署到服务器后，录音可以直接传。`;
        st.hashes.push(h);
        ui.busyText = `正在转写录音「${f.name}」…`;
        let r;
        try { r = await AU.transcribe(window.LA_API_BASE, f, (i, n) => { ui.busyText = `正在转写录音「${f.name}」（${i}/${n} 段）…`; }); }
        catch (e) {
          st.hashes.splice(st.hashes.indexOf(h), 1);
          return `「${f.name}」${{ decode: '这个格式读不了（微信语音要先「转文字」，或用录音机 App 导出成 m4a、mp3）', too_long: '超过 2 小时，请截取有用的部分再传', no_asr: '服务器还没配置语音识别，可以先把转写好的文字发给我', rate: '转写太频繁了，过一会儿再传' }[e && e.code] || '转写没有成功，可以再传一次，或把文字稿发给我'}。`;
        }
        return useTranscript(r.text, { name: f.name, seconds: r.seconds });
      }
      async function useTranscript(text, meta) {
        if (!text.trim()) return `「${meta.name}」里没识别出说话内容。`;
        ui.busyText = `正在整理录音「${meta.name}」…`;
        const ex = await extract('以下是一段录音的文字稿，可能有劳动者和公司的人等多人说话：\n' + text, st.facts, null, ALL_EVIDENCE);
        if (st.facts.city) delete ex.facts.city;
        const { changed } = ingest(ex, `录音「${meta.name}」`);
        let quotes = [];
        try {
          const sample = await samplePromise;
          if (sample) { const masked = W.maskPII(text, [[st.app.applicant.name, '申请人']]); quotes = A.checkQuotes(await sample.json(A.transcriptPrompt(masked, record.value.confirmed_facts), { modelTier: 'quick' }), masked); }
        } catch (e) { /* 摘不出原话不影响事实抽取 */ }
        st.recordings.push({ transcript: text, quotes, at: new Date().toISOString(), name: meta.name, seconds: meta.seconds, auto: true });
        tickEvidence(['通话录音']);
        const len = meta.seconds ? `（${Math.floor(meta.seconds / 60)} 分 ${meta.seconds % 60} 秒）` : '';
        return `录音「${meta.name}」${len}转好了，约 ${text.length} 字。` + (changed.length ? `记下了：${recapOf(changed)}。` : '')
          + (quotes.length ? `\n摘出 ${quotes.length} 句关键原话：\n` + quotes.map(q => `· ${q.speaker}：「${q.quote}」`).join('\n') : '')
          + '\n已放进证据「通话录音」，原始录音请保留好，开庭要用。';
      }
      // 同一个文件传两次只算一次：按文件内容的 SHA-256 去重
      async function hashOf(f) {
        try { const b = await crypto.subtle.digest('SHA-256', await f.arrayBuffer()); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join(''); } catch (e) { return f.name + f.size; }
      }
      async function recognize(kind, tag, slot, list) {
        const fresh = [];
        for (const f of list) { const h = await hashOf(f); if (!st.hashes.includes(h)) { st.hashes.push(h); fresh.push(f); } }
        if (!fresh.length) {
          const dup = { tag: tag || '材料', kind, ticked: false, at: new Date().toISOString(), filled: [], conflicts: [], keys: [], confirmed: false, note: `和之前传过的文件一模一样，已跳过：${list.map(f => f.name).join('、')}`, busy: false, dup: true, file: list.map(f => f.name).join('、') };
          st.recognized.unshift(dup);
          return st.recognized[0];
        }
        list = fresh;
        files[slot] = [...(files[slot] || []), ...list.map(f => ({ name: f.name, type: f.type, url: URL.createObjectURL(f) }))];
        const imgs = imgCaps.ok ? list.filter(f => imgCaps.accept.split(',').includes(f.type)).slice(0, imgCaps.max) : [];
        const rec = { tag: tag || '材料', kind, ticked: false, at: new Date().toISOString(), filled: [], conflicts: [], keys: [], confirmed: false, note: '', busy: true, file: list.map(f => f.name).join('、'), doc_date: null };
        st.recognized.unshift(rec);
        const r = st.recognized[0];
        if (!imgs.length) {
          r.busy = false;
          r.note = imgCaps.ok ? '已附上。PDF 暂时不能识别，请上传照片或截图。' : '已附上。当前环境不能识别图片，相关信息请手动填写。';
          return r;
        }
        try {
          const sample = await samplePromise;
          const data = await sample.json(D.prompt(kind, tag, ALL_EVIDENCE), { images: imgs });
          if (kind === 'auto') {
            kind = D.KINDS[data && data.kind] ? data.kind : 'other';
            tag = ALL_EVIDENCE.includes(data && data.tag) ? data.tag : D.KINDS[kind].title;
            r.kind = kind; r.tag = tag;
            if (ALL_EVIDENCE.includes(tag)) r.ticked = tickEvidence([tag]).length > 0;
            // 对话里传的文件按识别结果归到对应证据下，证据目录和复印件才数得到
            const g = R.EVIDENCE.find(g => g.options.includes(tag));
            const to = g ? g.group + '|' + tag : kind === 'id_card' ? 'party|身份证' : '';
            if (to && to !== slot) { files[to] = [...(files[to] || []), ...(files[slot] || [])]; delete files[slot]; }
            if (data && data.summary && !/元/.test(data.summary)) r.note = String(data.summary);
          }
          if (data && typeof data.doc_date === 'string' && /^\d{4}-\d{2}(-\d{2})?$/.test(data.doc_date)) r.doc_date = data.doc_date;
          else if (data && typeof data.doc_date === 'string' && flagOn('P39')) { const d = parseDate(data.doc_date); if (d) r.doc_date = d; }   // P39：「2025年3月1日」这类写法也收
          if (kind !== 'auto' && data && data.summary && !r.note && !/元/.test(data.summary)) r.note = String(data.summary);
          if (data && data.doc_ok === false) r.note = `这张看起来不像「${tag}」，请确认上传的文件。`;
          const before = Object.fromEntries(W.CALC_KEYS.map(k => [k, st.facts[k]]));
          const out = D.apply(kind, data, { facts: st.facts, manual: st.manual, applicant: st.app.applicant, respondent: st.app.respondent, sources: st.sources }, `${tag}照片`);
          r.keys = W.CALC_KEYS.filter(k => st.facts[k] !== before[k]);
          for (const k of r.keys) st.pending[k] = true;
          out.asks.forEach(addAsk);
          r.filled = out.filled; r.conflicts = out.conflicts;
          if (out.wage) r.note = `按 ${out.wage.from} 至 ${out.wage.to} 共 ${out.wage.months} 个月的应发工资，平均月工资 ${E.yuan(out.wage.value)} 元（代码计算）。`;
          if (out.asks.length) r.note = (r.note ? r.note + ' ' : '') + '有和之前不一致的地方，请在页面上方选以哪个为准。';
          if (out.reason) r.note = (r.note ? r.note + ' ' : '') + `材料上写的解除理由：「${out.reason}」`;
          if (!out.filled.length && !out.conflicts.length && !r.note) r.note = '没有读到新的信息。';
          if (kind === 'id_card' && out.filled.length) r.note = (r.note ? r.note + ' ' : '') + '身份证信息只用来填写申请书，只存在这台设备上，可随时删除。';
        } catch (e) {
          r.note = e && e.code === 'not_granted' ? '你没有授权使用 Claude，没法识别，相关信息请手动填写。' : '识别没有成功，可以换一张清楚点的照片再试。';
        }
        r.busy = false;
        return r;
      }
      // ---------- 补正：报告之后，用户想到什么说什么（质证、补充细节、手上有什么证据） ----------
      // 照样走「模型抽事实 → 代码合并（计算参数待确认）→ 代码重算」，前后变化由代码列出；提到的证据自动勾上
      const record = computed(() => W.buildRecord({ ...st, chosen: chosen.value }));
      async function supplement() {
        const text = ui.supp.trim();
        if (!text || ui.busy) return;
        if (st.evAsked && /^(没有|没|无|暂时没有|找不到)[。！!.]?$/.test(text)) {
          st.evNone = { ...(st.evNone || {}), [st.evAsked]: true }; ui.supp = '';
          st.supplements.push({ kind: 'none', text, reply: '好，这项先不放。后面找到了随时发给我。', at: new Date().toISOString(), recap: '', ticked: [], diffs: [] });
          askMissingEvidence(); return;
        }
        const before = Object.fromEntries(chosen.value.map(c => [c.id, { tier: c.tier, amount: c.calc && c.calc.amount }]));
        const beforeIds = analysis.value.claims.map(c => c.id);
        const options = ALL_EVIDENCE, asksBefore = st.asks.length;
        ui.supp = ''; ui.busy = true;
        const r = await extract(text, st.facts, null, options);
        if (st.facts.city) delete r.facts.city;
        const { changed, party, ticked } = ingest(r, '你补充的');
        const dropped = dropIssues(text);
        ui.busy = false;
        const diffs = [];
        const now = analysis.value.claims;
        for (const c of now) {
          const b = before[c.id];
          if (!b) { if (!beforeIds.includes(c.id)) diffs.push(`新出现可主张的请求：${c.title}`); continue; }
          if (b.tier !== c.tier) diffs.push(`${c.title}：${b.tier} → ${c.tier}`);
          if (!pendingKeys.value.length && c.calc && b.amount !== c.calc.amount) diffs.push(`${c.title}：金额 ${b.amount != null ? E.yuan(b.amount) : '—'} → ${c.calc.amount != null ? E.yuan(c.calc.amount) : '—'} 元`);
        }
        for (const id of Object.keys(before)) if (!now.some(c => c.id === id)) diffs.push(`${R.CLAIMS[id].title}：按补充的事实已不成立`);
        if (claimDiff.value) diffs.push('请求清单的变化请在页面顶部确认');
        if (dropped.length) diffs.push(`已去掉「${dropped.join('、')}」`);
        if (party.length) diffs.push(`申请书里的${party.join('、')}已帮你填上`);
        // 变量 P42：补充的话和已确认的事实不一致时，原来只在页面顶部多一张选择卡，这条补充下面什么都不说
        if (flagOn('P42') && st.asks.length > asksBefore) diffs.push(`${st.asks.slice(asksBefore).map(a => a.label).join('、')}和之前确认的不一致，请在页面顶部选以哪个为准`);
        st.supplements.push({ text, at: new Date().toISOString(), recap: recapOf(changed), ticked, diffs });
        st.evPurpose = {};   // 事实变了，证明内容要重新整理
        if (st.page === 'P5') askMissingEvidence();
      }

      // 证据页：照片、文件、录音、补充的话都从一个入口进来，AI 归类，代码对照「每项请求要证明什么」给核对清单
      function evidenceDrop(mode) {
        ui.attachOpen = false;
        pickFiles(mode, async list => {
          ui.busy = true;
          const lines = await intakeFiles(list);
          ui.busy = false; ui.busyText = '';
          st.supplements.push({ kind: 'upload', text: `上传了 ${list.length} 份：${list.map(f => f.name).join('、')}`, reply: lines.join('\n'), at: new Date().toISOString(), recap: '', ticked: [], diffs: [] });
          askMissingEvidence();
        });
      }
      // 按案情挑最可能有的材料放前面（纯代码）：没签合同不建议劳动合同，口头辞退先建议录音和聊天记录
      function suggestFor(g) {
        const f = st.facts, first = [], skip = [];
        if (g.group === 'labor_relation' && f.signed_contract === 'no') skip.push('劳动合同');
        if (g.group === 'termination') {
          if (f.termination_form === 'written') first.push('解除通知书');
          else { skip.push('解除通知书'); first.push(f.termination_form === 'chat' ? '辞退聊天记录' : '通话录音', '辞退聊天记录'); }
        }
        if (g.group === 'wage' && f.wages_owed === 'yes') first.push('银行流水', '欠条或欠薪承诺');
        const opts = g.options.filter(o => !skip.includes(o));
        return [...new Set([...first.filter(o => opts.includes(o)), ...opts])].slice(0, 3);
      }
      // 收到文件才算「已收到」；对话里只是提到有的，算「还没发」。录音转写过的算收到（录音本身不保存，开庭带原始录音）
      const received = (group, tag) => (files[group + '|' + tag] || []).length > 0 || (tag === '通话录音' && st.recordings.some(r => r.auto));
      // 证据清单：上传前按案情列出该准备什么，上传后标出已收到、提到但还没发、还缺；用户说「没有」的不再追问
      const evChecklist = computed(() => evidenceGroups.value.map(g => {
        const tags = st.evidence[g.group], suggest = suggestFor(g);
        const got = tags.filter(t => received(g.group, t)), told = tags.filter(t => !received(g.group, t));
        const forClaims = chosen.value.filter(c => R.CLAIMS[c.id].key_evidence.includes(g.group)).map(c => c.title);
        return { group: g.group, title: g.title, purpose: g.purpose, forClaims, have: got, told, none: !tags.length && (st.evNone || {})[g.group], suggest, hint: suggest.join('、') };
      }));
      // 缺什么用对话追问：一次只问一项
      function askMissingEvidence() {
        const miss = evChecklist.value.find(x => !x.have.length && !x.told.length && !x.none);
        const told = !miss && evChecklist.value.find(x => x.told.length && !(st.evToldAsked || {})[x.group]);
        st.evAsked = miss ? miss.group : '';
        if (told) st.evToldAsked = { ...(st.evToldAsked || {}), [told.group]: true };   // 每组只催一次
        const reply = miss ? `还缺能证明「${miss.title}」的材料，比如${miss.hint}。有的话直接发给我；没有就说「没有」。`
          : told ? `你提到有${told.told.map(t => '「' + t + '」').join('、')}，我还没收到文件。做证据目录和复印件要用，请拍照或截图发给我。` : '';
        if (reply) st.supplements.push({ kind: 'ask', text: '', reply, at: new Date().toISOString(), recap: '', ticked: [], diffs: [] });
      }
      // 证据目录的「证明内容」：模型根据合并记录逐项总结，代码校验（不许有金额和记录外日期），不合格用通用说明
      // 证据目录只收真正收到的文件（以勾选的请求为导向）；前面对话里提到的材料只用于判断请求、写申请书，和证据目录分开
      const evItems = computed(() => evidenceGroups.value.flatMap(g => st.evidence[g.group].filter(tag => received(g.group, tag)).map(tag => ({ tag, group: g, purpose: st.evPurpose[tag] || g.purpose }))));
      async function organizeEvidence() {
        const items = evItems.value;
        if (!items.length) { flash('还没有收到证据文件'); return; }
        const sample = await samplePromise;
        if (!sample) { flash('当前环境用不了模型，证明内容先用通用说明'); return; }
        ui.evBusy = true;
        try {
          const r = await sample.json(`请为劳动仲裁证据目录逐项写「证明内容」：结合案件记录，说明每份证据能证明哪件具体的事、支持哪项请求，每项 50 字以内；只用记录里有的事实，不写金额，不做法律定性。
证据：${items.map(i => i.tag).join('、')}
案件记录：${JSON.stringify(record.value)}
只输出 JSON：{"items": [{"name": "证据名称", "purpose": "证明内容"}]}`, { modelTier: 'quick' });
          for (const it of (r && r.items) || []) {
            if (items.some(i => i.tag === it.name) && it.purpose && !W.checkReasons(it.purpose, st.facts, record.value.user_words).length) st.evPurpose[it.name] = String(it.purpose).trim();
          }
        } catch (e) { flash('整理没有成功，先用通用说明'); }
        ui.evBusy = false;
      }

      // 页面跳转由 flow.gates 决定，卡住时说明缺什么
      // 用户自己带来的结论 vs 代码结论：能不能主张、金额差多少（全由代码判断）
      const claimCheck = computed(() => {
        const out = { notApplicable: [], amounts: {} };
        for (const [id, amt] of Object.entries(st.userClaims)) {
          const c = analysis.value.claims.find(x => x.id === id);
          if (!c) {
            const why = Object.entries(R.CLAIMS[id].ruled_out_when || {}).filter(([k, vals]) => vals.includes(st.facts[k])).map(([k]) => `${F.SLOTS[k].label}：${labelOf(k, st.facts[k])}`);
            out.notApplicable.push({ title: R.CLAIMS[id].title, why: why.join('；') });
            continue;
          }
          if (amt != null) out.amounts[id] = { mine: amt, code: c.calc && c.calc.amount, same: c.calc && c.calc.amount != null && Math.abs(c.calc.amount - amt) < 1 };
        }
        return out;
      });
      // ---------- 行动链：能不能申请、提交包、提交指引、时间线（全部由 engine/procedure.js 的代码给出） ----------
      // 变量 P1：对话中途就给粗估。按已说的事实由代码算（不经模型），有待确认的参数时不出数
      const chatEstimate = computed(() => {
        // 有待核对的参数时也先算（cheryl 12-04：先算好再请她核对，并说明怎么算的），但写明用的是「我听到的」哪几个数
        if (!st.chat.some(m => m.role === 'user')) return null;
        // 只算用户说过的请求，互斥的只留前一个（12-08 第 8 轮：原来会把没提过的代通知金、二倍工资也算进粗估）
        const cs = [];
        const pt = flagOn('P49') && (st.facts.other_issues || []).includes('part_time');
        const sc = flagOn('P52') && (st.facts.other_issues || []).includes('subcontract');   // 变量 P52：包工头、挂靠、转包的只算欠的工资
        if (flagOn('P50') && (st.facts.other_issues || []).includes('domestic')) return null;   // 变量 P50：家庭雇的保姆不能申请劳动仲裁，不给粗估，看提示卡   // 变量 P49：兼职、小时工只算欠的工资，辞退赔偿、二倍工资不进粗估
        for (const c of analysis.value.claims) if (c.calc && c.calc.amount > 0 && heardClaim(c) && !((pt || sc) && c.id !== 'unpaid_wages') && !E.conflicts([...cs.map(x => x.id), c.id]).length) cs.push(c);
        if (!cs.length) return null;
        const heard = pendingKeys.value.map(k => (F.SLOTS[k] ? F.SLOTS[k].label.replace(/（元）/, '') : k) + ' ' + (/^\d+(\.\d+)?$/.test(String(st.facts[k])) ? E.yuan(+st.facts[k]) + ' 元' : st.facts[k])).join('、');
        // 变量 P26：月薪高、当地社平工资又没数时，提醒可能封顶（3 倍社平、最多 12 年），粗估可能偏高
        const capWarn = flagOn('P26') && +st.facts.monthly_wage >= 20000 && cs.some(c => (c.calc.notes || []).some(n => /未核对高收入封顶/.test(n)));
        return { total: cs.reduce((a, c) => a + c.calc.amount, 0), parts: cs.map(c => `${c.title} ${E.yuan(c.calc.amount)} 元`).join(' + '), formulas: cs.map(c => c.title + '：' + c.calc.formula), heard, capWarn, ptNote: pt, scNote: sc && !pt,
          // 同属 P33（第 183 轮）：协商解除协议已经签了、公司也给了钱，粗估不是「还能再要」的数，写明
          signedNote: flagOn('P33') && st.facts.signed_exit_doc === 'yes' && +st.facts.company_offer > 0 ? { offer: +st.facts.company_offer, more: +st.facts.company_offer >= cs.reduce((a, c) => a + c.calc.amount, 0) } : null };
      });
      // 变量 P4：分析页顶部的一句话结论（都由代码从已有结果拼出来，不调用模型）
      const answerSplit = computed(() => ['基本稳', '需补证', '有争议'].filter(k => totals.value[k]).map(k => `${k} ${E.yuan(totals.value[k])} 元`).join(' · '));
      const answerLines = computed(() => {
        const out = [], e = eligible.value;
        const lim = e.items.find(i => i.label === '时效');
        out.push({ ok: '可以申请劳动仲裁，不收费', risk: '可以申请，但有几点要注意（展开下方「能不能申请」）', route: '部分事项不走仲裁，见下方说明' }[e.level] + (lim && lim.note && /截止/.test(lim.note) ? '；' + (lim.note.match(/截止 ?[\d-]+/) || [''])[0] : ''));
        const weak = chosen.value.find(c => c.tier !== '基本稳' && c.toSolid && c.toSolid.length);
        if (weak) out.push('最该先补：' + weak.toSolid[0].replace(/^补上/, ''));
        if (totals.value.lacking && totals.value.lacking.length) out.push('还算不出：' + totals.value.lacking.map(l => l.title).join('、') + '（在下面补个大概数就能算）');
        return out;
      });
      const eligible = computed(() => P.eligibility({ facts: st.facts, routes: analysis.value.routes, limitation: analysis.value.limitation, today: today(), arbitration: arbitration.value }));
      const respondents = computed(() => (st.facts.other_issues || []).includes('dispatch') ? 2 : 1);   // 劳务派遣：派遣单位和用工单位
      const copyCount = computed(() => P.copies(appFormat.value.copy_rule, respondents.value));
      const hasRecording = computed(() => Object.values(st.evidence).flat().some(t => /录音/.test(t)));
      const evPages = computed(() => evItems.value.reduce((n, it) => n + ((files[it.group.group + '|' + it.tag] || []).length), 0));
      const materialList = computed(() => P.materials({ copies: copyCount.value, hasAgent: st.app.agent.on, evidenceCount: evItems.value.length, evidencePages: evPages.value }));
      const checkItems = computed(() => P.checklist({ copies: copyCount.value, hasAgent: st.app.agent.on, hasRecording: hasRecording.value }));
      const events = computed(() => P.timeline(st.submission, route.value.type));
      // 断点续办：新开的空案件，如果本机有没办完的案子，提示上次停在哪、下一步、离截止几天（全部代码算）
      const resumeCard = computed(() => {
        if (ui.resumeHidden || st.chat.some(m => m.role === 'user')) return null;
        const c = ui.cases.find(x => x.id !== st.id);
        if (!c) return null;
        const r = P.resume(c, { today: today(), limitation: E.analyze(c.facts || {}, null, c.evidence || {}, today()).limitation });
        if (!r) return null;
        const label = c.title || ((c.facts && c.facts.city) || '未选城市') + ' · ' + ((c.chat.find(m => m.role === 'user') || {}).text || '').slice(0, 18);
        return { ...r, c, label, pageName: pageName(r.page) };
      });
      // 求助摘要：带去法律援助、工会、律师，不用重讲（金额只取代码算好的结果）
      const helpBlocks = computed(() => P.helpSummary({
        today: today(), city: st.facts.city, company: st.app.respondent.name || st.facts.company_name, arbitration: arbitration.value,
        facts: factRows.value.map(r => [r.label, display(r.key, r.value)]),
        claims: chosen.value.map(c => ({ title: c.title, tier: c.tier, amount: c.calc && c.calc.amount != null ? E.yuan(c.calc.amount) : null, formula: c.calc && c.calc.formula, toSolid: c.tier === '基本稳' ? [] : c.toSolid, disputes: c.disputes })),
        pending: pendingKeys.value.length > 0, total: E.yuan(totals.value.total), ruleVersion: R.VERSION,
        evidence: evItems.value.map(i => i.tag), eligibility: eligible.value.items, events: events.value,
      }));
      const blocksText = blocks => blocks.map(b => b.table ? b.table.map(r => r.join('\t')).join('\n') : (b.label || '') + (b.text || '')).join('\n');
      function copyHelp() { copyText(blocksText(helpBlocks.value)); }
      function saveHelp() { save('案情摘要（带去咨询用）.docx', helpBlocks.value); }
      // ---------- 结果与执行（P10）：裁决/调解金额由用户填或从文书照片读出后确认，比对、期限、执行全部由代码给出 ----------
      const hearingSteps = computed(() => P.hearingSteps({ evidence: evItems.value.map(i => i.tag) }));
      const outcomeRows = computed(() => [
        ...chosen.value.map(c => ({ id: c.id, title: c.title, claimed: c.calc ? c.calc.amount : null, awarded: st.outcome.awarded[c.id] })),
        ...st.outcome.extra.map((x, i) => ({ id: 'extra' + i, title: x.title, claimed: null, awarded: x.awarded })),
      ]);
      const outcomeView = computed(() => P.outcome({ kind: st.outcome.kind, received: st.submission.awardReceived, finalAward: st.outcome.kind === 'award' && st.submission.finalAward, payDays: st.outcome.payDays, items: outcomeRows.value, paid: st.outcome.paid, sued: st.outcome.sued }, today()));
      const enforceList = computed(() => P.enforceMaterials({ kind: st.outcome.kind, finalAward: st.submission.finalAward }));
      const RESULT_LABEL = { full: '全部支持', partial: '部分支持', rejected: '驳回' };
      function setAwarded(row, v) {
        const n = v === '' ? '' : +String(v).replace(/[,，元\s]/g, '');
        if (row.id.startsWith('extra')) st.outcome.extra[+row.id.slice(5)].awarded = n; else st.outcome.awarded[row.id] = n;
      }
      // 结果回填（数据池第三条：用真实结果校准规则）：不含案号和姓名
      const outcomeEvent = computed(() => {
        const v = outcomeView.value;
        if (!st.outcome.kind || !st.submission.awardReceived) return null;
        return { kind: st.outcome.kind, final: !!(st.outcome.kind === 'award' && st.submission.finalAward), stage: v.stage, paid: v.paid, unpaid: v.unpaid,
          items: v.items.map(i => ({ id: i.id.startsWith('extra') ? 'other' : i.id, claimed: i.claimed, awarded: i.awarded === '' ? null : i.awarded, result: i.result })),
          not_accepted_evidence: st.outcome.notAccepted, company_args: st.outcome.companyArgs.slice(0, 500) };
      });
      function toggleNotAccepted(tag) { const a = st.outcome.notAccepted, i = a.indexOf(tag); if (i >= 0) a.splice(i, 1); else a.push(tag); }
      // 裁决书/调解书照片：模型只抄文书上的字，读出的结果标「待确认」，用户点对了才算数
      function uploadAward() {
        const inp = document.createElement('input');
        inp.type = 'file'; inp.accept = imgCaps.ok ? imgCaps.accept : 'image/*'; inp.multiple = true;
        inp.onchange = async () => {
          const fs = [...inp.files].slice(0, imgCaps.max || 4); if (!fs.length) return;
          const sample = await samplePromise;
          if (!sample || !imgCaps.ok) { flash('当前环境不能识别图片，请手动填写'); return; }
          ui.awardBusy = true;
          try {
            const r = await sample.json(P.awardPrompt(), { images: fs, modelTier: 'default' });
            const got = P.readAward(r, chosen.value.map(c => ({ id: c.id, title: c.title })));
            if (!got) throw { code: 'empty' };
            if (got.kind) st.outcome.kind = got.kind;
            if (got.date) st.submission.awardReceived = got.date;
            if (got.final != null) st.submission.finalAward = got.final;
            if (got.caseNo) st.outcome.caseNo = got.caseNo;
            if (got.payDays) st.outcome.payDays = got.payDays;
            Object.assign(st.outcome.awarded, got.awarded);
            st.outcome.extra.push(...got.extra.filter(x => !st.outcome.extra.some(y => y.title === x.title)));
            st.outcome.read = true;
            flash('已读出结果，请逐项核对');
          } catch (e) { flash(e && e.code === 'not_granted' ? '没有授权使用 Claude' : '没读出来，请手动填写'); }
          ui.awardBusy = false;
        };
        inp.click();
      }
      // 强制执行申请书：全部由代码按信息链和确认过的结果填写，不经过模型
      function enforcementDoc() {
        const a = st.app.applicant, r = st.app.respondent, v = outcomeView.value, o = st.outcome;
        const docName = o.kind === 'mediation' ? '调解书' : '裁决书';
        const yuan = n => E.yuan(n) + ' 元';
        const due = v.items.filter(i => +i.awarded > 0);
        return [
          { text: '强制执行申请书', bold: true, size: 36, align: 'center' },
          { label: '申请执行人：', text: `${a.name}，${a.gender}，${a.birth ? a.birth + ' 出生，' : ''}身份证号 ${a.id_no}，住 ${a.address}，联系电话 ${a.phone}。` },
          { label: '被执行人：', text: `${r.name}，统一社会信用代码 ${r.credit_code || '____'}，住所地 ${r.address}，法定代表人 ${r.legal_rep}${r.legal_rep_title ? '（' + r.legal_rep_title + '）' : ''}。` },
          { label: '执行依据：', text: `${arbitration.value}${o.caseNo ? ' ' + o.caseNo + ' 号' : ''}仲裁${docName}。` },
          { label: '执行请求：', text: '' },
          { text: `1. 强制被执行人支付${due.map(i => i.title + ' ' + yuan(+i.awarded)).join('、')}，合计 ${yuan(v.awarded)}${v.paid ? `，扣除已支付的 ${yuan(v.paid)}，尚欠 ${yuan(v.unpaid)}` : ''}；` },
          { text: '2. 被执行人加倍支付迟延履行期间的债务利息；' },
          { text: '3. 本案执行费用由被执行人负担。' },
          { label: '事实与理由：', text: '' },
          { text: `申请执行人与被执行人劳动争议一案，${arbitration.value}作出${o.caseNo ? ' ' + o.caseNo + ' 号' : ''}仲裁${docName}，申请执行人于 ${st.submission.awardReceived} ${o.kind === 'mediation' ? '签收' : '收到'}，该${docName}已于 ${v.effective} 发生法律效力。被执行人应于 ${v.payBy} 前履行上述付款义务，但至今${v.paid ? `仅支付 ${yuan(v.paid)}，尚欠 ${yuan(v.unpaid)}` : '分文未付'}。` },
          { text: '为维护申请执行人的合法权益，根据《中华人民共和国劳动争议调解仲裁法》第五十一条及《中华人民共和国民事诉讼法》的有关规定，特向贵院申请强制执行。' },
          { text: '此致' }, { text: `${o.court || '__________'}人民法院` },
          { text: '申请执行人（签名）：____________', align: 'right' }, { text: '____年____月____日', align: 'right' },
          { text: `附：1. 仲裁${docName}复印件 1 份${o.kind === 'award' && !st.submission.finalAward ? '及生效证明' : ''}；2. 申请执行人身份证复印件 1 份；3. 被执行人企业登记信息 1 份；4. 财产线索（如有）。` },
        ];
      }
      function saveEnforceIcs() { const v = outcomeView.value; saveIcs([{ key: 'pay', date: v.payBy, title: '公司付款期限', note: '到期没付就申请强制执行' }, { key: 'enforce', date: v.enforceBy, title: '申请强制执行最后一天', note: '过了这天法院可能不再受理执行申请' }, ...(v.sueBy && v.stage === 'wait_effective' ? [{ key: 'sue', date: v.sueBy, title: '不服裁决起诉的最后一天', note: '服裁决就不用管' }] : [])], '执行期限提醒.ics'); }
      // 时效不到 30 天不推荐邮寄：邮寄日算不算申请日没有明确规定（律师线程校准文档 7.9）
      const mailRisky = computed(() => eligible.value.items.some(i => i.label === '时效' && i.daysLeft != null && i.daysLeft < 30));
      const limitNear = computed(() => eligible.value.items.some(i => i.label === '时效' && i.status === 'risk'));
      // 回执拍照：模型只读日期和编号，写进时间线
      function uploadReceipt() {
        const inp = document.createElement('input');
        inp.type = 'file'; inp.accept = imgCaps.ok ? imgCaps.accept : 'image/*';
        inp.onchange = async () => {
          const f = inp.files[0]; if (!f) return;
          const sample = await samplePromise;
          if (!sample || !imgCaps.ok) { flash('当前环境不能识别图片，请手动填写提交日期'); return; }
          try {
            const r = await sample.json('这是劳动仲裁委出具的收件回执或受理通知书照片。只读照片上写着的：date（收件或受理日期 YYYY-MM-DD）、number（案号或收件编号）、kind（receipt 收件回执 | accepted 受理通知）。看不清的不要输出。只输出 JSON。', { images: [f] });
            if (r && /^\d{4}-\d{2}-\d{2}$/.test(r.date)) { if (r.kind === 'accepted') st.submission.accepted = r.date; else st.submission.submitted = r.date; }
            if (r && r.number) st.submission.receiptNo = String(r.number);
            flash(r && r.date ? '已读出日期，请核对' : '没读到日期，请手动填写');
          } catch (e) { flash('识别没有成功，请手动填写'); }
        };
        inp.click();
      }
      // 线上平台填写对照表（目前是北京平台，按平台七步顺序；字段全部取自信息链和代码结果）
      const cut = (t, n) => String(t || '').slice(0, n);
      const platformSteps = computed(() => {
        const a = st.app.applicant, r = st.app.respondent, n = (appFormat.value.online && appFormat.value.online.upload || {}).nameMax || 30;
        return [
          { title: '申请人信息', note: '京通会自动带出，核对一下', rows: [['姓名', a.name], ['身份证号', a.id_no], ['联系电话', a.phone], ['住址', a.address]] },
          { title: '被申请人', note: '输入单位全称后，要从下拉列表里选中', rows: [['单位全称', r.name], ['统一社会信用代码', r.credit_code], ['住所', r.address], ['法定代表人', r.legal_rep]] },
          { title: '请求事项', note: '逐项添加：名称 + 金额 + 明细', rows: chosen.value.flatMap((c, i) => [[`第 ${i + 1} 项名称`, c.title], [`第 ${i + 1} 项金额（元）`, c.calc && c.calc.amount != null ? String(c.calc.amount) : '不涉及金额'], [`第 ${i + 1} 项明细`, c.calc && c.calc.formula || requestLines()[i]]]) },
          { title: '事实与理由', note: '单独一段，整段粘贴', rows: [['事实与理由', st.app.reasons]] },
          { title: '送达地址确认书', note: '选是否同意电子送达', rows: [['送达地址', a.service_address || a.address], ['电子邮箱', a.email], ['是否同意电子送达', a.email ? '同意' : '按你的意愿选']] },
          { title: '上传证据', note: `名称和证明事项各不超过 ${n} 字；一次只能传同一种格式`, rows: evItems.value.flatMap((it, i) => [[`证据 ${i + 1} 名称`, cut(it.tag, n)], [`证据 ${i + 1} 证明事项`, cut(it.purpose, n)], [`证据 ${i + 1} 页数`, String((files[it.group.group + '|' + it.tag] || []).length || '按实际张数')]]) },
          { title: '提交', note: '选仲裁委，选是否同意调解', rows: [['仲裁委', arbitration.value], ['是否同意调解', '按你的意愿选；同意调解不影响仲裁']] },
        ];
      });
      // 变量 T9：打包和导出 Word 用的 JSZip 等到第一次导出时再加载，首屏少下载约 28KB（压缩后）
      function needZip() {
        if (window.JSZip) return Promise.resolve();
        return new Promise((ok, no) => { const el = document.createElement('script'); el.src = 'web/vendor/jszip.min.js'; el.onload = ok; el.onerror = no; document.head.appendChild(el); });
      }
      async function copyText(t) {
        try { await navigator.clipboard.writeText(String(t || '')); flash('已复制'); }
        catch (e) { flash('这里不能自动复制，请长按文字选择复制'); }
      }
      // 证据文件按清单顺序命名后打包（01-劳动合同-1.jpg …），线上上传或打印都用这个顺序
      // 变量 T13：部署到自己服务器后没有 artifact 的下载能力，改用浏览器自带的下载；
      // 微信内置浏览器不让网页下载文件，提示换浏览器打开（Word、日历再给一份可复制的文字）
      const inWeChat = /MicroMessenger/i.test(navigator.userAgent);
      async function downloader() {
        const dl = window.claude && window.claude.use ? await window.claude.use('downloads').catch(() => null) : null;
        if (dl || !flagOn('T13')) return dl;
        return { save: async ({ filename, data }) => {
          if (inWeChat) { flash('微信里不能直接下载文件：点右上角「···」选「在浏览器打开」，再点一次'); const e = new Error('wechat'); e.code = 'wechat'; throw e; }
          const a = document.createElement('a'); a.href = URL.createObjectURL(data); a.download = filename;
          document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
        } };
      }
      async function saveEvidenceZip() {
        await needZip();
        const zip = new JSZip(); let n = 0;
        for (const [i, it] of evItems.value.entries()) {
          for (const [j, f] of (files[it.group.group + '|' + it.tag] || []).entries()) {
            const ext = (f.name.match(/\.[a-z0-9]+$/i) || [''])[0];
            zip.file(`${String(i + 1).padStart(2, '0')}-${it.tag}-${j + 1}${ext}`, await (await fetch(f.url)).blob()); n++;
          }
        }
        if (!n) { flash('还没有上传证据文件。刷新页面后，之前上传的文件不会保留，需要重新上传'); return; }
        const dl = await downloader();
        if (!dl) { flash('当前环境不能下载文件'); return; }
        try { await dl.save({ filename: '证据文件（按清单顺序）.zip', data: await zip.generateAsync({ type: 'blob' }) }); flash('已交给浏览器保存'); }
        catch (e) { if (!(e && (e.code === 'declined' || e.code === 'wechat'))) flash('打包下载没有成功'); }
      }
      async function saveIcs(list, filename) {
        const text = P.ics(Array.isArray(list) ? list : events.value, '劳动仲裁');
        const dl = await downloader();
        if (dl) { try { await dl.save({ filename: typeof filename === 'string' ? filename : '劳动仲裁时间线.ics', data: new Blob([text], { type: 'text/calendar' }) }); flash('已交给浏览器保存，用手机日历打开即可提醒'); return; } catch (e) { if (e && e.code === 'declined') return; } }
        ui.exportText = text;
      }
      // 当事人信息是否已齐（证据页传身份证、营业执照后自动填）
      const partyMissing = computed(() => W.requiredMissing(st.app, [{}]).filter(m => /^(申请人|被申请人)/.test(m)));
      const partyDone = computed(() => ({ applicant: !partyMissing.value.some(m => /^申请人(姓名|性别|身份证号|住址)$/.test(m)), respondent: !partyMissing.value.some(m => /^被申请人/.test(m)) }));
      const suggestMiss = computed(() => W.suggestedMissing(st.app));
      // 补正引导问题：来自报告里「对方可能怎么说」，只帮用户想起来，不要求逐条回答
      // 变量 P21：手机上 4 个长按钮占满一屏，先只给 2 个
      const guideQs = computed(() => chosen.value.flatMap(c => c.defenses).slice(0, flagOn('P21') ? 2 : 4).map(d => `对方可能说「${d.says}」，当时是什么情况？`));
      // 申请书缺项时，告诉用户哪份材料能自动补上
      const fillHint = m => /^申请人(姓名|性别|身份证号|住址)$/.test(m) ? '在证据页传身份证可自动填写' : /^被申请人/.test(m) ? '在证据页传营业执照或劳动合同可自动填写' : '';
      // 识别卡上点「对」：这份材料读出的参数转为已确认
      function confirmRec(r) { for (const k of r.keys || []) delete st.pending[k]; r.confirmed = true; }


      function setOffer(v) { const n = +String(v).replace(/[,，元\s]/g, ''); if (n > 0) { st.facts.company_offer = n; st.sources.company_offer = '你在测算页填的'; st.manual.company_offer = true; } else { delete st.facts.company_offer; delete st.manual.company_offer; } }
      // 公司开价 vs 法定金额：差额由代码算
      const offerCmp = computed(() => {
        const o = +st.facts.company_offer;
        if (!(o > 0) || pendingKeys.value.length || !totals.value.total) return null;
        return { offer: o, legal: totals.value.total, conservative: totals.value.conservative !== totals.value.total ? totals.value.conservative : null, gap: totals.value.total - o };
      });
      // 变量 T12：部署在自己服务器上时，分享出去的是本站地址，不是测试预览链接
      const SHARE_URL = flagOn('T12') && window.LA_API_BASE ? location.origin + '/' : 'https://claude.ai/artifact/JrxuKu61QJL81aLoFQqM44';
      const SHARE_TEXT = '帮一个朋友，少走一次弯路：劳动仲裁助手，说说发生了什么，就能算出能要多少钱、帮你写好仲裁申请书。';
      // 变量 P2：分享图（web/share.js 画图，只用代码算出的金额，不含个人信息）
      async function shareCard() {
        if (!window.LA.share) return;
        const items = chosen.value.filter(c => c.calc && c.calc.amount != null).map(c => [c.title.replace(/劳动合同|书面劳动合同/g, '').slice(0, 14), c.calc.amount]);
        // 变量 P24：大字总额不含「有争议」的部分，单列「另有争议（未计入）」，免得分享出去的数看着比能稳拿的大
        const t = totals.value, cut = flagOn('P24') && t['有争议'] && t.total - t['有争议'] > 0;
        const canvas = window.LA.share.draw({ city: st.facts.city, total: cut ? t.total - t['有争议'] : t.total, split: ['基本稳', '需补证', '有争议'].filter(k => t[k]).map(k => [cut && k === '有争议' ? '另有争议（未计入）' : k, t[k]]), items, version: R.VERSION, url: SHARE_URL });
        ui.shareImg = canvas.toDataURL('image/png');
        const dl = window.claude && window.claude.use ? await window.claude.use('downloads').catch(() => null) : null;
        if (dl) { try { await dl.save({ filename: '劳动仲裁测算.png', data: await window.LA.share.toBlob(canvas) }); flash('已交给浏览器保存'); } catch (e) { /* 下方弹层可长按保存 */ } }
      }
      async function shareApp() {
        if (navigator.share) { try { await navigator.share({ title: '劳动仲裁助手', text: SHARE_TEXT, url: SHARE_URL }); return; } catch (e) { if (e && e.name === 'AbortError') return; } }
        copyText(SHARE_TEXT + ' ' + SHARE_URL);
      }
      function saveDeadlineIcs() { saveIcs([{ key: 'limit', date: negoDeadline.value, title: '仲裁时效最后一天', note: '谈不拢也要在这天之前向仲裁委申请仲裁' }], '仲裁时效提醒.ics'); }

      watch(() => st.page, p => { if (PAGE_ALIAS[p]) st.page = PAGE_ALIAS[p]; }, { immediate: true });
      function go(p) {
        p = PAGE_ALIAS[p] || p;
        const g = gate.value[p];
        if (g && !g.open) { flash(g.why.join('；')); return; }
        st.page = p; window.scrollTo(0, 0);
      }

      function newCase() { Object.assign(st, blankCase()); ui.drawer = false; ui.resumeHidden = true; }
      // 重命名历史案件：名字存进案件本身（title）
      function startRename(c) { ui.delId = ''; ui.renameId = c.id; ui.renameText = c.title || ''; nextTick(() => { const el = document.querySelector('.case-rename'); if (el) el.focus(); }); }
      function renameCase(id) {
        if (ui.renameId !== id) return;
        const title = ui.renameText.trim().slice(0, 30);
        ui.renameId = '';
        if (id === st.id) { st.title = title; return; }   // 当前案件走自动保存
        const list = loadCases().map(c => c.id === id ? { ...c, title } : c);
        saveCases(list); ui.cases = list;
      }
      // 删除历史案件（只删这台设备上的）；删的是当前案件就换成一个新的空案件
      function deleteCase(id) {
        clearTimeout(persistTimer); persistTimer = null;
        const all = loadCases();
        if (cloud) for (const c of [...all, st]) if ((id === 'all' || c.id === id) && c.cloud) cloud.remove(c.cloud);
        const list = id === 'all' ? [] : all.filter(c => c.id !== id);
        saveCases(list); ui.cases = list; ui.delId = '';
        if (id === 'all' || id === st.id) Object.assign(st, blankCase());
        flash(id === 'all' ? '已清空全部历史案件' : '已删除');
      }
      function openCase(c) { Object.assign(st, blankCase(), JSON.parse(JSON.stringify(c))); if (st.page === 'P0') st.page = 'P1'; ui.drawer = false; }

      // ---------- P6 校验 ----------
      // 只有法定必填项（当事人、请求、事实与理由）缺了才不让往下走；证据不足不拦，只在请求上标「需补证」
      function validate(step) {
        const all = W.requiredMissing(st.app, chosen.value);
        const roleLabels = role => Object.values(W.REQUIRED[role]);
        const miss = step === 1 ? all.filter(m => roleLabels('applicant').includes(m) || roleLabels('respondent').includes(m))
          : step === 2 ? all.filter(m => m === '至少一项仲裁请求') : all;
        ui.missing = miss;
        return !miss.length;
      }
      const reasonProblems = computed(() => W.checkReasons(st.app.reasons, st.facts, record.value.user_words));
      const appFormat = computed(() => (std.value && std.value.application_format) || {});
      // 提交路线：按城市定，第 5 步只显示这条路线的小动作（rules/regions.js ROUTES）
      const route = computed(() => G.routeOf(appFormat.value, triageOn.value && st.facts.city_level === 'yes'));
      function appNext() {
        if (!validate(st.app.step)) return;
        if (st.app.step === 1 && !st.app.respondent.name && st.facts.company_name) st.app.respondent.name = st.facts.company_name;
        st.app.step++;
        if (st.app.step === 3 && !st.app.reasons) draft();
      }
      function exportApp() { if (validate(3)) { save('劳动人事争议仲裁申请书.docx', applicationDoc()); st.exported.app = appKey.value; } }
      function exportEvidence() { save('证据目录.docx', evidenceDoc()); st.exported.ev = evKey.value; }
      // 准备提交材料的总清单：申请书、证据、其他材料三块，先做哪块都行；内容变了提示重新导出
      const appKey = computed(() => JSON.stringify([requestLines(), st.app.reasons, st.app.applicant, st.app.respondent]));
      const evKey = computed(() => JSON.stringify(evItems.value.map(i => [i.tag, i.purpose])));
      const prepRows = computed(() => {
        const miss = W.requiredMissing(st.app, chosen.value);
        const stale = (k, key) => !!st.exported[k] && st.exported[k] !== key;
        const noReasons = !String(st.app.reasons || '').trim();
        const appS = miss.length ? `还缺 ${miss.length} 项` : noReasons ? '事实与理由还没写' : stale('app', appKey.value) ? '内容有变化，请重新导出' : st.exported.app ? '已导出' : '可以导出';
        const groups = evChecklist.value, got = groups.filter(x => x.have.length).length;
        const evS = `已收到 ${got} / ${groups.length} 件要证明的事的材料` + (stale('ev', evKey.value) ? '；目录有变化，请重新导出' : '');
        return [
          { id: 'sec-app', title: '申请书', status: appS, ok: !miss.length && !noReasons && !stale('app', appKey.value) },
          { id: 'sec-ev', title: '证据', status: evS, ok: groups.length > 0 && got === groups.length },
          { id: 'sec-other', title: '其他材料和份数', status: `共 ${materialList.value.length} 样，按清单打印`, ok: false },
        ];
      });
      // 变量 P43：准备材料页三块（申请书、证据、其他材料）一次只展开一块，点总清单或标题切换；默认展开第一块没做完的（原来三块全铺开，手机上 6 屏）
      const prepDefault = () => (prepRows.value.find(r => !r.ok) || prepRows.value[0]).id;
      watch(() => st.page, p => { if (p === 'P5' && !ui.prepOpen) ui.prepOpen = prepDefault(); });
      function prepShow(id) { return !flagOn('P43') || (ui.prepOpen || prepDefault()) === id; }
      function jump(id) {
        if (flagOn('P43') && /^sec-(app|ev|other)$/.test(id)) ui.prepOpen = id;
        nextTick(() => { const el = document.getElementById(id); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
      }
      function exportMediation() { if (validate(3)) save('劳动人事争议调解申请书.docx', mediationDoc()); }
      async function draft() {
        ui.busy = true;
        st.app.reasons = await draftReasons(st, chosen.value, record.value, evItems.value.map(i => i.tag));
        ui.busy = false;
      }
      // 身份证号推出生日期和性别（纯代码，已填的不覆盖）
      watch(() => st.app.applicant.id_no, id => {
        const r = W.fromIdNo(id);
        for (const k of ['birth', 'gender']) if (r[k] && !st.app.applicant[k]) { st.app.applicant[k] = r[k]; st.sources['applicant.' + k] = '按身份证号推算'; }
      }, { immediate: true });
      // 对话里说的公司名称随时同步到被申请人名称（已填的不覆盖）
      watch(() => st.facts.company_name, n => { if (n && !st.app.respondent.name) { st.app.respondent.name = n; st.sources['respondent.name'] = st.sources.company_name || '你在对话里说的'; } }, { immediate: true });
      const src = path => st.sources[path] ? '来自' + st.sources[path] : '';

      function requestLines() { return W.requestLines(chosen.value, E.yuan); }

      // ---------- 导出 Word（.docx，用 JSZip 在浏览器里拼） ----------
      function xmlEsc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
      // 排版：A4，宋体（西文 Times New Roman），正文四号、固定行距 28 磅；表格固定列宽、单元格留边距、垂直居中
      function run(text, bold, size, font) {
        const f = font || '宋体';
        return `<w:r><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="${f}" w:hint="eastAsia"/>${bold ? '<w:b/>' : ''}<w:sz w:val="${size || 28}"/><w:szCs w:val="${size || 28}"/></w:rPr><w:t xml:space="preserve">${xmlEsc(text)}</w:t></w:r>`;
      }
      // b = { text, label, bold, size, align, indent（首行缩进两字）, sign（落款：左缩进到页面右半边，几行左对齐）, before（段前磅数）, keep（和下一段同页） }
      function para(b) {
        const jc = `<w:jc w:val="${b.align || (b.indent ? 'both' : 'left')}"/>`;
        const ind = b.sign ? '<w:ind w:left="4800"/>' : b.indent ? '<w:ind w:firstLineChars="200" w:firstLine="560"/>' : '';
        const big = (b.size || 28) > 30;
        const spacing = `<w:spacing w:before="${(b.before || 0) * 20}" w:after="${big ? 360 : 0}" w:line="${big ? 240 : 560}" w:lineRule="${big ? 'auto' : 'exact'}"/>`;
        return `<w:p><w:pPr>${b.keep ? '<w:keepNext/>' : ''}${spacing}${ind}${jc}</w:pPr>${b.label ? run(b.label, true, b.size) : ''}${run(b.text, b.bold, b.size, big ? '黑体' : null)}</w:p>`;
      }
      // rows：二维数组；widths：各列占比（加起来 100），不给就平均分；plain：第一行不加粗；labels：第一列加粗（表单式）；center：居中的列
      function table(rows, plain, widths, labels, center) {
        const total = 9000;   // 页面可用宽度约 15.9cm = 9000 twip
        const cols = rows.reduce((m, r) => Math.max(m, r.length), 0);
        const w = (widths && widths.length === cols ? widths : Array(cols).fill(100 / cols)).map(x => Math.round(total * x / 100));
        const border = '<w:tblBorders>' + ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(e => `<w:${e} w:val="single" w:sz="4" w:color="000000"/>`).join('') + '</w:tblBorders>';
        const mar = '<w:tblCellMar><w:top w:w="60" w:type="dxa"/><w:left w:w="100" w:type="dxa"/><w:bottom w:w="60" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar>';
        const cell = (c, j, head) => `<w:tc><w:tcPr><w:tcW w:w="${w[j]}" w:type="dxa"/><w:vAlign w:val="center"/>${head ? '<w:shd w:val="clear" w:color="auto" w:fill="EDEDED"/>' : ''}</w:tcPr><w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="300" w:lineRule="auto"/>${head || (center && center.includes(j)) ? '<w:jc w:val="center"/>' : ''}</w:pPr>${run(c, head || (labels && j === 0), 24)}</w:p></w:tc>`;
        return `<w:tbl><w:tblPr><w:tblW w:w="${total}" w:type="dxa"/><w:jc w:val="center"/>${border}<w:tblLayout w:type="fixed"/>${mar}</w:tblPr><w:tblGrid>${w.map(x => `<w:gridCol w:w="${x}"/>`).join('')}</w:tblGrid>`
          + rows.map((r, i) => `<w:tr><w:trPr><w:cantSplit/></w:trPr>${r.map((c, j) => cell(c, j, !plain && i === 0)).join('')}</w:tr>`).join('') + '</w:tbl>';
      }
      // 图片转成 JPEG（Word 都认），按页面可用宽高等比缩放；单位 EMU（1 英寸 = 914400）
      async function toJpeg(url) {
        const bmp = await createImageBitmap(await (await fetch(url)).blob());
        const k = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
        const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
        const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
        const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.85));
        return { blob, w: c.width, h: c.height };
      }
      function drawing(n, w, h) {
        const maxW = 5.9 * 914400, maxH = 8.3 * 914400, k = Math.min(maxW / w, maxH / h);
        const cx = Math.round(w * k), cy = Math.round(h * k);
        return `<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:drawing><wp:inline><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${n}" name="img${n}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${n}" name="img${n}.jpg"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdImg${n}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
      }
      async function docx(blocks) {
        await needZip();
        const zip = new JSZip();
        const rels = [];
        let n = 0;
        const parts = [];
        for (const b of blocks) {
          if (b.image) {
            try { const im = await toJpeg(b.image); n++; zip.file(`word/media/img${n}.jpg`, im.blob); rels.push(`<Relationship Id="rIdImg${n}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/img${n}.jpg"/>`); parts.push(drawing(n, im.w, im.h)); }
            catch (e) { parts.push(para({ text: '（这张图片读不出来，请单独打印原图）' })); }
            continue;
          }
          parts.push(b.pageBreak ? '<w:p><w:r><w:br w:type="page"/></w:r></w:p>' : b.table ? table(b.table, b.plain, b.widths, b.labels, b.center) : para(b));
        }
        // 变量 T2：AI 生成内容标识（人工智能生成合成内容标识办法第 4、5 条，2025-09-01 施行）：导出文件末尾加一行显式提示，元数据里加隐式标识
        const aigc = flagOn('T2');
        if (aigc) parts.push(para({ text: '（本文件部分文字由 AI 辅助整理，金额由程序按法定公式计算，内容已由本人核对。）' }));
        const body = parts.join('');
        zip.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpg" ContentType="image/jpeg"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
        zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
        zip.file('word/_rels/document.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.join('')}</Relationships>`);
        zip.file('word/document.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1418" w:bottom="1440" w:left="1588" w:header="851" w:footer="992" w:gutter="0"/></w:sectPr></w:body></w:document>`);
        if (aigc) {
          const meta = JSON.stringify({ Label: '1', ContentProducer: '劳动仲裁助手（生成式人工智能服务登记号待填）', ProduceID: st.id + '-' + Date.now(), ReservedCode1: '', ContentPropagator: '', PropagateID: '', ReservedCode2: '' }).replace(/&/g, '&amp;').replace(/</g, '&lt;');
          zip.file('docProps/custom.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/custom-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"><property fmtid="{D5CDD505-2E9C-101B-9397-08002B2CF9AE}" pid="2" name="AIGC"><vt:lpwstr>${meta}</vt:lpwstr></property></Properties>`);
          const ct = await zip.file('[Content_Types].xml').async('string');
          zip.file('[Content_Types].xml', ct.replace('</Types>', '<Override PartName="/docProps/custom.xml" ContentType="application/vnd.openxmlformats-officedocument.custom-properties+xml"/></Types>'));
          const rr = await zip.file('_rels/.rels').async('string');
          zip.file('_rels/.rels', rr.replace('</Relationships>', '<Relationship Id="rIdAigc" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/custom-properties" Target="docProps/custom.xml"/></Relationships>'));
        }
        return zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
      }
      function evidenceDoc() {
        // 证据清单：序号、证据名称、证明目的、页数、备注；身份证、企业信息、送达地址确认书不列入
        const rows = [['序号', '证据名称', '证明目的', '页数', '备注']];
        evItems.value.forEach((it, i) => { const n = (files[it.group.group + '|' + it.tag] || []).length; rows.push([String(i + 1), it.tag, it.purpose, n ? String(n) : '', /录音/.test(it.tag) ? '附光盘及文字稿' : n ? '复印件，原件开庭出示' : '复印件待补']); });
        return [{ text: '证据目录', size: 44, align: 'center' }, { table: rows, widths: [8, 22, 46, 8, 16], center: [0, 3] }, { text: '提交人：' + st.app.applicant.name, sign: true, before: 24 }, { text: today().replace(/^(\d{4})-(\d{2})-(\d{2})$/, (m, y, mo, d) => `${y}年${+mo}月${+d}日`), sign: true }];
      }
      // 申请书排版：法律没有规定必须用哪种表格（调解仲裁法第 28 条、办案规则第 29 条只规定必须写明的事项），
      // 默认用通用的分段格式：标题、当事人、请求、事实与理由、证据、此致、落款。当地要求用官方表格的（appFormat.template_required），才用表格版
      const placeOf = f => [f.city && f.city + (/(市|州|盟|地区)$/.test(f.city) ? '' : '市'), f.district && (f.district === '经开区' ? '经济技术开发区' : f.district + (/[区县市]$/.test(f.district) ? '' : '区'))].filter(Boolean).join('');
      const join = parts => parts.filter(p => p && !/：$/.test(p)).join('，');
      function partyBlocks() {
        const a = st.app.applicant, r = st.app.respondent, g = st.app.agent, f = st.facts;
        const out = [
          { label: '申请人：', text: join([a.name, a.gender, a.ethnicity, a.birth && `${a.birth.replace(/^(\d{4})-(\d{2})-(\d{2})$/, (m, y, mo, d) => `${y}年${+mo}月${+d}日`)}出生`, a.hukou && `户口性质：${a.hukou}`, a.id_no && `${a.id_type || '居民身份证'}号码：${a.id_no}`, a.address && `住址：${a.address}`, a.phone && `联系电话：${a.phone}`]) + '。' },
        ];
        if (a.service_address && a.service_address !== a.address) out.push({ text: `送达地址：${a.service_address}。`, indent: true });
        if (g.on && g.name) out.push({ label: '委托代理人：', text: join([g.name, g.work, g.phone && `联系电话：${g.phone}`]) + '。' });
        out.push({ label: '被申请人：', text: join([r.name, r.credit_code && `统一社会信用代码：${r.credit_code}`, r.company_type && `企业类型：${r.company_type}`, r.address && `住所地：${r.address}`, r.office_address && r.office_address !== r.address && `经营地：${r.office_address}`]) + '。' });
        if (r.legal_rep) out.push({ label: '法定代表人：', text: join([r.legal_rep, r.legal_rep_title && `职务：${r.legal_rep_title}`]) + '。' });
        if (r.contact || r.phone) out.push({ label: '联系人：', text: join([r.contact, r.contact_title, r.phone && `联系电话：${r.phone}`]) + '。' });
        const place = placeOf(f);
        if (place) out.push({ label: '劳动合同履行地：', text: place + '。' });
        return out;
      }
      function reasonBlocks() { return st.app.reasons.split('\n').map(t => t.trim()).filter(Boolean).map(t => ({ text: t, indent: true })); }
      // 调解申请书里不写「请求裁决」，改成「请求」
      function requestBlocks(mediation) { const ls = requestLines().map(l => mediation ? l.replace(/^请求裁决/, '请求') : l); return ls.map((l, i) => ({ text: `${i + 1}. ${l.replace(/[；;。]$/, '')}${i === ls.length - 1 ? '。' : '；'}`, indent: true })); }
      function applicationDoc() {
        if (appFormat.value.template_required) return applicationTableDoc();
        const n = evItems.value.length, c = copyCount.value || {};
        return [
          { text: '劳动人事争议仲裁申请书', size: 44, align: 'center' },
          ...partyBlocks(),
          { label: '仲裁请求：', text: '', before: 6, keep: true },
          ...requestBlocks(),
          { label: '事实与理由：', text: '', before: 6, keep: true },
          ...reasonBlocks(),
          { label: '证据和证据来源：', text: '', before: 6, keep: true },
          { text: n ? `见所附证据清单（共 ${n} 项），均由申请人提供；无证人。` : '开庭前补充提交。', indent: true },
          { text: '此致', indent: true, before: 12 },
          { text: arbitration.value || '____________劳动人事争议仲裁委员会' },
          { text: '申请人（签名）：', sign: true, before: 24 },
          { text: '____年____月____日', sign: true },
          { text: `附：1. 本申请书副本 ${c.submit ? Math.max(1, c.submit - 1) : '____'} 份；2. 证据清单及证据复印件 ____ 份。`, before: 12 },
          ...(appFormat.value.print_note ? [{ text: '注：' + appFormat.value.print_note, size: 21 }] : []),
        ];
      }
      // 表格版（当地要求用官方表格时才用）：两栏「项目 | 内容」，列宽固定、对齐整齐
      function applicationTableDoc() {
        const a = st.app.applicant, r = st.app.respondent, f = st.facts;
        const signed = { yes: '是', later: `是（${f.contract_signed_date || ''}补签）`, no: '否' }[f.signed_contract] || '';
        const rows = [
          ['申请人', ''], ['姓名', a.name], ['性别', a.gender], ['民族', a.ethnicity], ['出生日期', a.birth], ['户口性质', a.hukou], ['身份证件类型及号码', `${a.id_type || '居民身份证'} ${a.id_no}`],
          ['通讯地址', a.service_address || a.address], ['联系电话', a.phone],
          ['被申请人', ''], ['单位名称', r.name], ['企业性质', r.company_type], ['统一社会信用代码', r.credit_code], ['法定代表人（负责人）', [r.legal_rep, r.legal_rep_title].filter(Boolean).join('，')],
          ['住所地', r.address], ['办公地或经营地', r.office_address], ['单位联系人及职务', [r.contact, r.contact_title].filter(Boolean).join('，')], ['联系电话', r.phone],
          ['劳动合同履行地', placeOf(f)], ['是否签订劳动合同', signed],
        ];
        return [
          { text: '劳动人事争议仲裁申请书', size: 44, align: 'center' },
          { text: `${arbitration.value}：` },
          { table: rows, plain: true, widths: [30, 70], labels: true },
          { label: '请求事项：', text: '', before: 6, keep: true }, ...requestBlocks(),
          { label: '事实和理由：', text: '', before: 6, keep: true }, ...reasonBlocks(),
          { label: '证据和证据来源：', text: evItems.value.length ? `见所附证据材料清单（共 ${evItems.value.length} 项），均由申请人提供；无证人。` : '开庭前补充提交。', before: 6 },
          { text: '申请人（签名或盖章）：', sign: true, before: 24 }, { text: '____年____月____日', sign: true },
          ...(appFormat.value.print_note ? [{ text: '注：' + appFormat.value.print_note, size: 21 }] : []),
        ];
      }
      // 调解申请书：和仲裁申请书同一份信息，不用重填；格式同上（北京官方调解模板的要素都在：双方信息、请求事项、事实和理由、签字）
      function mediationDoc() {
        return [
          { text: '劳动人事争议调解申请书', size: 44, align: 'center' },
          ...partyBlocks(),
          { label: '请求事项：', text: '', before: 6, keep: true },
          ...requestBlocks(true),
          { label: '事实和理由：', text: '', before: 6, keep: true },
          ...reasonBlocks(),
          { text: '此致', indent: true, before: 12 },
          { text: '____________（调解组织名称）' },
          { text: '申请人（签字）：', sign: true, before: 24 },
          { text: '____年____月____日', sign: true },
        ];
      }
      function serviceAddressDoc() {
        const a = st.app.applicant;
        return [
          { text: '送达地址确认书', bold: true, size: 36, align: 'center' },
          { table: [['当事人', a.name], ['身份证号', a.id_no], ['送达地址', a.service_address || a.address], ['收件人', a.name], ['联系电话', a.phone], ['电子邮箱', a.email || ''],
            ['是否同意电子送达', a.email ? '同意，以上述邮箱接收' : '□ 同意  □ 不同意']] },
          { text: '本人确认以上送达地址真实有效。仲裁委按上述地址送达的文书，即视为送达；地址变更的，本人将及时书面告知。' },
          { text: '确认人（签名）：____________', align: 'right' }, { text: '____年____月____日', align: 'right' },
        ];
      }
      // 授权委托书：北京官方模板（一般代理 / 特别代理二选一勾选）
      function powerOfAttorneyDoc() {
        const a = st.app.applicant, g = st.app.agent;
        const box = on => on ? '☑' : '□';
        return [
          { text: '授 权 委 托 书', bold: true, size: 36, align: 'center' },
          { text: `${arbitration.value}：` },
          { text: `你委受理的关于${a.name}与${st.app.respondent.name}的劳动（人事）争议一案，依照法律规定，现委托${g.name}为我的代理人，参加本案仲裁活动。` },
          { label: '委托代理人：', text: '' },
          { text: `姓名：${g.name}　性别：${g.gender}　年龄：${g.age}` },
          { text: `工作单位及职务：${g.work}` }, { text: `经常居住地：${g.residence}` }, { text: `联系电话：${g.phone}` },
          { text: '委托事项和代理权限如下（请在以下两项中选择其一进行勾选）：' },
          { text: `${box(g.type !== 'special')} 1.一般代理：代为提出仲裁申请、提交证据材料、申请回避、参加仲裁庭审活动、签署相关法律文书及庭审笔录等。` },
          { text: `${box(g.type === 'special')} 2.特别代理：除享有一般代理权外，可另代为承认、放弃、变更仲裁请求，进行和解，提起反申请。` },
          { text: '委托代理人在委托权限范围内签署的有关文书我方均予以承认，并承担法律责任。' },
          { text: '委托人（签名或盖章）：____________　　委托代理人（签名或盖章）：____________' },
          { text: '____年____月____日　　　　　　　　____年____月____日' },
        ];
      }
      function printListDoc() {
        return [
          { text: '打印与提交清单', bold: true, size: 36, align: 'center' },
          { text: `交到：${arbitration.value}。A4 纸单面打印；每套材料左上角订一个钉。` },
          { table: [['材料', '交仲裁委', '自留', '签名位置'], ...materialList.value.map(m => [m.name, String(m.count), String(m.keep || ''), m.sign || '—'])] },
          { text: `份数说明：${copyCount.value.note}。各地要求不同，多交不会被拒。` },
          { label: '开庭带原件：', text: evItems.value.map(i => i.tag).join('、') || '（还没有收到证据文件）' },
          { label: '出门前自查：', text: '' },
          ...checkItems.value.map(t => ({ text: '□ ' + t })),
        ];
      }
      // 证据复印件：按证据清单顺序，一张照片一页，页眉写「证据 N：名称（第 j 页）」，页码连续；PDF 原件单独打印
      const evImages = computed(() => evItems.value.flatMap((it, i) => (files[it.group.group + '|' + it.tag] || []).map((f, j, all) => ({ no: i + 1, tag: it.tag, j: j + 1, of: all.length, f }))));
      const idImages = computed(() => (files['party|身份证'] || []).filter(f => /^image\//.test(f.type || '')));
      function evidenceCopiesDoc() {
        const imgs = evImages.value.filter(x => /^image\//.test(x.f.type || ''));
        const pdfs = evImages.value.filter(x => !/^image\//.test(x.f.type || ''));
        const out = [];
        imgs.forEach((x, k) => {
          if (k) out.push({ pageBreak: true });
          out.push({ text: `证据 ${x.no}：${x.tag}${x.of > 1 ? `（第 ${x.j}/${x.of} 张）` : ''}`, bold: true }, { image: x.f.url }, { text: `第 ${k + 1} 页`, align: 'right' });
        });
        if (idImages.value.length) { if (out.length) out.push({ pageBreak: true }); out.push({ text: '申请人身份证复印件', bold: true }, ...idImages.value.map(f => ({ image: f.url }))); }
        if (pdfs.length) { if (out.length) out.push({ pageBreak: true }); out.push({ text: '以下文件是 PDF，请单独打印后按顺序插入：' }, ...pdfs.map(x => ({ text: `证据 ${x.no}：${x.tag}（${x.f.name}）` }))); }
        return out;
      }
      async function saveEvidenceCopies() {
        if (!evImages.value.length && !idImages.value.length) { flash('还没有上传证据照片。刷新页面后，之前上传的文件不会保留，需要重新上传'); return; }
        save('证据复印件（按清单顺序）.docx', evidenceCopiesDoc());
      }
      // 打印包：一个 Word 文件，按清单顺序分页
      function printPackage() {
        const parts = [printListDoc(), applicationDoc(), evidenceDoc(), serviceAddressDoc(), ...(st.app.agent.on ? [powerOfAttorneyDoc()] : [])];
        return parts.flatMap((p, i) => i ? [{ pageBreak: true }, ...p] : p);
      }
      async function save(filename, blocks) {
        const dl = await downloader();
        if (dl) await needZip().catch(() => {});
        if (dl && window.JSZip) {
          try { await dl.save({ filename, data: await docx(blocks) }); flash('已交给浏览器保存'); return; }
          catch (e) { if (e && (e.code === 'declined' || e.code === 'rate_limited')) return; }
        }
        ui.exportText = blocks.map(b => b.pageBreak ? '\n——————————\n' : b.table ? b.table.map(r => r.join('\t')).join('\n') : (b.label || '') + (b.text || '')).join('\n');
      }
      // ---------- 应用层 AI：问答助手 / 证据时间线 / 录音关键句 / 风险提醒（engine/assist.js 校验输出） ----------
      const kbEntries = computed(() => A.kb(std.value));
      const qaContext = computed(() => ({
        city: st.facts.city || '还没说', page: pageName(st.page),
        claims: pendingKeys.value.length ? '金额待用户确认参数后才有' : chosen.value.map(c => ({ title: c.title, tier: c.tier, amount: c.calc && c.calc.amount != null ? E.yuan(c.calc.amount) + ' 元' : '暂无' })),
        total: pendingKeys.value.length ? null : E.yuan(totals.value.total) + ' 元',
        eligibility: eligible.value.items.map(i => `${i.label}：${i.note}`),
        arbitration: arbitration.value,
        // 拿到结果以后，生效日、付款期限、执行期限由代码算好给问答引用（问答不自己算天数）
        ...(outcomeView.value.stage !== 'none' ? { outcome: { effective: outcomeView.value.effective, pay_by: outcomeView.value.payBy, enforce_by: outcomeView.value.enforceBy, sue_by: outcomeView.value.sueBy || null, unpaid: E.yuan(outcomeView.value.unpaid) + ' 元' } } : {}),
      }));
      // 变量 P37：常见问法先按意图词找（「打仲裁要钱吗」原来按字面像「仲裁要多久」，答非所问），找不到再按字面相似度，且不把「仲裁」「公司」这类每题都有的词算进去
      const FAQ_INTENT = [
        ['FAQ-resignletter', /辞职信|辞职报告|写[^。]{0,4}辞职|主动离职申请/], ['FAQ-injury', /(工伤|受伤|生病|住院|医疗期)[^。]{0,10}(辞退|开除|解除|不要我|被开|裁)|(辞退|开除|解除)[^。]{0,10}(工伤|受伤|生病|住院|医疗期)/], ['FAQ-change', /调岗|降薪|降工资|减薪|调到[^。]{0,6}(去|外地)|换岗/], ['FAQ-ncalc', /N[^。]{0,4}(怎么|如何)算|补偿[^。]{0,4}(怎么|如何)算|封顶|三倍|3倍|基本工资算|按[^。]{0,4}基本工资/],   // 同属 P37（第 232 轮）
        ['FAQ-sue-fee', /(起诉|法院)[^。]*(钱|费)|(钱|费)[^。]*(起诉|法院)/], ['FAQ-enforce-deadline', /执行[^。]*(期限|多久|时间|过期)/],
        ['FAQ-probation', /试用期[^。]{0,8}(辞退|开除|解除|不要我|被开|补偿|赔)/], ['FAQ-pregnant', /(怀孕|孕期|产假|哺乳期)[^。]{0,8}(辞退|开除|解除|不要我|被开|裁)|(辞退|开除|解除)[^。]{0,6}(怀孕|孕期)/], ['FAQ-parttime', /(兼职|小时工|钟点工|非全日制)[^。]{0,8}(辞退|开除|赔|补偿|不要我|被开)/], ['FAQ-overtime', /加班费|加班[^。]{0,4}(钱|工资|能要|怎么算)/], ['FAQ-deposit', /押金|保证金|扣[^。]{0,4}(身份证|证件|毕业证)/], ['FAQ-social', /放弃社保|社保补贴|(没|不)(给我?)?(交|缴|买)社保|社保[^。]{0,4}(没交|没缴|断缴|不交|没买)/],
        ['FAQ-cert', /(不给|不开|不出具|没给|没开|拒绝)[^。]{0,6}(离职|解除)证明|(离职|解除)证明[^。]{0,6}(不给|不开|没给|没开|拒绝)/], ['FAQ-nocontract', /没(签|有)[^。]{0,4}合同/], ['FAQ-venue', /去哪|哪里(申请|仲裁|交)|哪个(仲裁委|地方)|在外地|管辖|网上(申请|交|提交)|线上/], ['FAQ-reject', /不受理|不予受理|不立案/], ['FAQ-absent', /(公司|对方)[^。]{0,4}(不来|不到|缺席)/], ['FAQ-overdue', /(仲裁|裁决|结案|开庭)[^。]{0,8}((拖|太)[^。]{0,4}(久|长)|催|超(过)?期|还没(结果|出|判))/],   // 第 138 轮
        ['FAQ-enforce', /不给钱|不执行|不履行|不付钱|赖账|不赔|拿不到钱/], ['FAQ-effective', /生效/],
        ['FAQ-appeal', /不服|输了|败诉|还能起诉|再起诉|上诉/], ['FAQ-fee', /要钱|花钱|收费|费用|多少钱|交钱/], ['FAQ-lawyer', /律师/],
        ['FAQ-limit', /多久内|多久之内|时效|过期|超过一年|还来得及|多久可以申请|多长时间内|多久前/], ['FAQ-employed', /在职|还在上班|没离职/],
        ['FAQ-duration', /多久|多长时间|几天|几个月/], ['FAQ-evidence-company', /证据[^。]*(公司|拿不到)/],
        ['FAQ-hearing', /开庭[^。]*(不去|去不了|没空|没时间|缺席)|不去开庭/], ['FAQ-advance', /先(拿|给|付)|先予执行|生活困难/],
        ['FAQ-recording', /录音|偷录/], ['FAQ-mediation', /调解/], ['FAQ-newjob', /(入职|去|上班|找)[^。]*新(公司|单位|工作)/],
        ['FAQ-background', /找工作|背调|黑名单|影响[^。]*(工作|入职)/], ['FAQ-notify', /公司[^。]*(知道|通知)|什么时候[^。]*知道/], ['FAQ-negotiate', /(先|和|跟)公司谈|私了|协商/],
      ];
      function faqMatch(q) {
        const p37 = flagOn('P37'), list = kbEntries.value.filter(e => /^FAQ-/.test(e.id));
        if (p37) { const hit = FAQ_INTENT.find(([id, re]) => re.test(q) && list.some(e => e.id === id)); if (hit) return list.find(e => e.id === hit[0]); }
        const grams = t => { const g = new Set(); let x = String(t).replace(/[\s，。？?！!、]/g, ''); if (p37) x = x.replace(/劳动仲裁|仲裁|公司|怎么办|怎么|吗|呢/g, '|'); for (let i = 0; i < x.length - 1; i++) if (!x.slice(i, i + 2).includes('|')) g.add(x.slice(i, i + 2)); return g; };
        const qg = grams(q);
        let best = null, score = 0;
        for (const e of list) {
          const tg = grams(e.title); let n = 0; for (const g of tg) if (qg.has(g)) n++;
          const sc = tg.size ? n / tg.size : 0;
          if (sc > score) { score = sc; best = e; }
        }
        return score >= 0.5 ? best : null;
      }
      async function askQA(q) {
        const question = String(q || ui.qaInput).trim();
        if (!question || ui.qaBusy) return;
        ui.qaInput = ''; ui.qaBusy = true;
        const item = { q: question, a: '', sources: [], pending: [], at: new Date().toISOString() };
        st.qa.push(item);
        const it = st.qa[st.qa.length - 1];
        try {
          const sample = await samplePromise;
          if (!sample) throw { code: 'no_sample' };
          const ctx = qaContext.value, entries = kbEntries.value;
          let res = A.checkAnswer(await sample.json(A.qaPrompt(W.maskPII(question, [[st.app.applicant.name, '申请人']]), entries, ctx, st.qa.slice(0, -1).map(x => ({ q: W.maskPII(x.q, [[st.app.applicant.name, '申请人']]), a: x.a }))), { modelTier: 'quick', cache: false }), entries, ctx);
          if (!res.ok) res = { ok: true, answer: '这个我这里没有可靠的依据，建议拨打当地 12333 或咨询律师。金额以测算页代码算出的为准。', sources: [], pending: [] };
          Object.assign(it, { a: res.answer, sources: res.sources.map(id => (entries.find(e => e.id === id) || {}).title).filter(Boolean), pending: res.pending });
        } catch (e) {
          it.a = e && e.code === 'not_granted' ? '你没有授权使用 Claude，问答用不了。' : '当前环境用不了问答，可以拨打当地 12333 咨询。';
          // 变量 P10：模型用不了时，按字面相似度从常见问题里找现成回答原样给出（不经模型，不会编数字）
          const hit = flagOn('P10') && faqMatch(question);
          if (hit) Object.assign(it, { a: '（问答模型暂时用不了，下面是常见问题里的现成回答）' + hit.text, sources: [hit.title], pending: hit.review === 'pending' ? [hit.title] : [] });
        }
        ui.qaBusy = false;
      }
      // 推荐问题跟着所在环节走：交完申请以后问的是开庭、裁决和执行
      const QA_CHIPS = computed(() => ['P9', 'P10'].includes(st.page) ? ['开庭不去会怎样', '裁决书什么时候生效', '不服裁决怎么办', '强制执行有期限吗'] : ['仲裁要花钱吗', '要不要请律师', '仲裁要多久', ...(flagOn('P5') ? ['会影响以后找工作吗'] : []), ...(flagOn('P17') ? ['申请仲裁公司什么时候知道'] : []), '证据都在公司手里怎么办', '赢了公司不给钱怎么办']);

      const evTimeline = computed(() => A.evidenceTimeline(st.recognized));

      // 录音：手机/微信转好的文字稿粘贴进来，或边放录音边听写；模型只摘原话，代码核对每句都在文字稿里
      let dict = null;
      // 听写：对话框语音输入（target='reply'）和录音整理（target='rec'）共用；start() 必须在点击里直接调用
      function toggleDictation(target) {
        if (ui.dictating) { if (dict) dict.stop().catch(() => {}); return; }
        const d = dictObj;
        if (!d) { flash('当前环境不支持语音输入，可以用手机键盘上的话筒'); return; }
        ui.dictTarget = target || 'rec';
        if (!dict) {
          dict = d;
          d.onPartial(({ text }) => { ui.dictPartial = text; });
          d.onFinal(({ text }) => { if (ui.dictTarget === 'reply') ui.reply += text; else ui.recText += text; ui.dictPartial = ''; });
          d.onState(({ state }) => { ui.dictating = state === 'listening'; if (!ui.dictating) ui.dictPartial = ''; });
          if (d.onError) d.onError(() => flash('语音没转成文字，可以再说一次或直接打字'));
        }
        d.start().catch(e => { ui.dictating = false; flash(e && e.code === 'not_granted' ? '没有授权语音输入，可以打字或用手机键盘的话筒' : '语音输入没有启动，请再点一次'); });
      }
      async function extractQuotes() {
        const text = ui.recText.trim();
        if (text.length < 4 || ui.recBusy) return;
        ui.recBusy = true; ui.recQuotes = []; ui.recPick = {};
        try {
          const sample = await samplePromise;
          if (!sample) throw { code: 'no_sample' };
          const masked = W.maskPII(text, [[st.app.applicant.name, '申请人']]);   // 录音稿里的电话、身份证号、本人姓名不交给模型
          ui.recQuotes = A.checkQuotes(await sample.json(A.transcriptPrompt(masked, record.value.confirmed_facts), { modelTier: 'quick' }), masked);
          ui.recQuotes.forEach((q, i) => { ui.recPick[i] = true; });
          if (!ui.recQuotes.length) flash('没有找到和仲裁有关的原话');
        } catch (e) { flash(e && e.code === 'not_granted' ? '没有授权使用 Claude' : '摘取没有成功，可以直接在下面的补充框里说'); }
        ui.recBusy = false;
      }
      async function confirmQuotes() {
        const picked = ui.recQuotes.filter((q, i) => ui.recPick[i]);
        if (!picked.length) return;
        st.recordings.push({ transcript: ui.recText.trim(), quotes: picked, at: new Date().toISOString() });
        tickEvidence(['通话录音']);
        ui.supp = '录音里：' + picked.map(q => `${q.speaker === '不确定' ? '' : q.speaker}说「${q.quote}」`).join('；');
        await supplement();
        ui.recText = ''; ui.recQuotes = []; ui.recPick = {};
      }

      // 风险提醒：代码算的（时效、冲突、证据档位）+ 模型找的前后矛盾（两处原话都要在记录里）
      const codeRiskList = computed(() => A.codeRisks({ eligibility: eligible.value, asks: st.asks, claims: chosen.value, display, facts: st.facts }));
      const recordKey = computed(() => JSON.stringify([record.value.user_words, record.value.materials, record.value.confirmed_facts]));
      async function checkRisks() {
        if (ui.riskBusy) return;
        ui.riskBusy = true;
        try {
          const sample = await samplePromise;
          if (!sample) throw { code: 'no_sample' };
          const rec = { user_words: record.value.user_words, materials: record.value.materials, confirmed_facts: record.value.confirmed_facts };
          st.aiRisks = { key: recordKey.value, list: A.checkRisks(await sample.json(A.riskPrompt(rec), { modelTier: 'quick' }), rec), at: new Date().toISOString() };
        } catch (e) { flash(e && e.code === 'not_granted' ? '没有授权使用 Claude' : '检查没有成功，稍后再试'); }
        ui.riskBusy = false;
      }
      const risksStale = computed(() => !st.aiRisks || st.aiRisks.key !== recordKey.value);
      // 只在第一次进报告页时自动查一次；之后有变化显示按钮，由用户决定要不要再查（少一次等待）
      watch(() => st.page, p => { if (p === 'P4' && !st.aiRisks && record.value.user_words.length) checkRisks(); });

      // 开庭准备：仲裁员可能问的问题 + 回答要点（不含金额，日期必须是记录里有的，证据只能从清单里选）
      async function genHearing() {
        if (ui.hearBusy) return;
        ui.hearBusy = true;
        try {
          const sample = await samplePromise;
          if (!sample) throw { code: 'no_sample' };
          const ev = evItems.value.map(i => i.tag);
          const defenses = chosen.value.flatMap(c => c.defenses.map(d => d.says));
          const r = await sample.json(A.hearingPrompt(record.value, defenses, ev), { modelTier: 'default' });
          const items = A.checkHearing(r, ev, t => !W.checkReasons(t, st.facts, record.value.user_words).length);
          if (!items.length) throw { code: 'empty' };
          st.hearing = { key: recordKey.value, items, at: new Date().toISOString() };
        } catch (e) { flash(e && e.code === 'not_granted' ? '没有授权使用 Claude' : '生成没有成功，稍后再试'); }
        ui.hearBusy = false;
      }
      const hearingStale = computed(() => st.hearing && st.hearing.key !== recordKey.value);

      // 开庭陈述提纲和反驳回应：金额由代码填，模型只组织文字；证据只能引用证据目录里的（带序号）
      async function genOutline() {
        if (ui.outlineBusy) return;
        ui.outlineBusy = true;
        try {
          const sample = await samplePromise;
          if (!sample) throw { code: 'no_sample' };
          const ev = evItems.value.map((i, n) => `证据${n + 1}：${i.tag}`);
          const claims = chosen.value.map(c => ({ id: c.id, title: c.title }));
          const defenses = (st.defense && st.defense.points.length) ? st.defense.points : chosen.value.flatMap(c => c.defenses.map(d => d.says));
          const r = await sample.json(A.outlinePrompt(record.value, claims, defenses, ev), { modelTier: 'default' });
          const out = A.checkOutline(r, claims.map(c => c.id), ev, t => !W.checkReasons(t, st.facts, record.value.user_words).length);
          if (!out.outline.length && !out.rebuttals.length) throw { code: 'empty' };
          st.outline = { key: recordKey.value, ...out, at: new Date().toISOString() };
        } catch (e) { flash(e && e.code === 'not_granted' ? '没有授权使用 Claude' : '生成没有成功，稍后再试'); }
        ui.outlineBusy = false;
      }
      const outlineStale = computed(() => st.outline && st.outline.key !== recordKey.value);
      const claimAmount = id => { const c = chosen.value.find(x => x.id === id); return c && c.calc && c.calc.amount != null && !pendingKeys.value.length ? E.yuan(c.calc.amount) + ' 元' : ''; };
      // 读开庭通知（开庭日期、地点）和对方答辩书（主要观点）：模型只照抄，日期由用户核对
      function readHearingDoc(kind) {
        const inp = document.createElement('input');
        inp.type = 'file'; inp.accept = imgCaps.ok ? imgCaps.accept : 'image/*'; inp.multiple = kind === 'defense';
        inp.onchange = async () => {
          const fs = [...inp.files].slice(0, imgCaps.max || 4); if (!fs.length) return;
          const sample = await samplePromise;
          if (!sample || !imgCaps.ok) { flash('当前环境不能识别图片，请手动填写'); return; }
          ui.docBusy = kind;
          try {
            if (kind === 'notice') {
              const r = await sample.json('这是劳动仲裁的开庭通知书照片。只抄照片上写着的：date（开庭日期 YYYY-MM-DD）、time（开庭时间，如 09:30）、place（开庭地点）。看不清的不要输出。只输出 JSON。', { images: fs });
              if (r && /^\d{4}-\d{2}-\d{2}$/.test(r.date)) st.submission.hearing = r.date;
              st.notice = { time: r && r.time ? String(r.time).slice(0, 20) : '', place: r && r.place ? String(r.place).slice(0, 80) : '' };
              flash(r && r.date ? '已读出开庭日期，请核对' : '没读到日期，请手动填写');
            } else {
              const r = await sample.json('这是用人单位在劳动仲裁中提交的答辩书照片。摘出对方的主要观点，最多 6 条，每条 40 字以内，用对方的意思概括，不要评价，不要写金额。只输出 JSON：{"points": ["..."]}', { images: fs });
              const pts = (r && Array.isArray(r.points) ? r.points : []).map(String).filter(t => t.trim() && !/\d\s*(元|万|块)/.test(t)).slice(0, 6).map(t => t.slice(0, 60));
              st.defense = { points: pts, at: new Date().toISOString() };
              if (pts.length) { st.lastTrigger = '对方答辩书'; flash('已摘出对方的观点。说法和你的事实对不上的，可以在「补充事实」里说明'); } else flash('没读出观点，可以换张清楚的照片');
            }
          } catch (e) { flash('识别没有成功，请手动填写'); }
          ui.docBusy = '';
        };
        inp.click();
      }

      // 一裁终局提示（调解仲裁法第 47 条）：追索劳动报酬、经济补偿或赔偿金，不超过当地月最低工资 12 个月金额的；最低工资缺数据时不提示
      function finalHint(r) {
        const w = stdOf(st.facts.city, st.avgWage, st.minWage), min = w && +w.min_wage;
        const amt = r.awarded != null && r.awarded !== '' ? +r.awarded : r.claimed;
        return !!(min && amt != null && amt > 0 && r.id !== 'reinstatement' && amt <= min * 12);
      }

      // 协商参考：金额全部来自代码（主张值、保守值、各项），模型只写怎么说；时效提醒由代码给
      const negoMoney = computed(() => pendingKeys.value.length ? null : ({
        total: E.yuan(totals.value.total) + ' 元',
        conservative: totals.value.conservative !== totals.value.total ? E.yuan(totals.value.conservative) + ' 元' : null,
        items: chosen.value.filter(c => c.calc && c.calc.amount != null).map(c => ({ title: c.title, amount: E.yuan(c.calc.amount) + ' 元', tier: c.tier })),
        ...(offerCmp.value ? { company_offer: E.yuan(offerCmp.value.offer) + ' 元', gap: offerCmp.value.gap > 0 ? '比法定少 ' + E.yuan(offerCmp.value.gap) + ' 元' : '不少于法定金额' } : {}),
      }));
      const negoDeadline = computed(() => { const l = analysis.value.limitation; return l && l.deadline && !l.expired ? l.deadline : null; });
      async function genNegotiation() {
        if (ui.negoBusy || !negoMoney.value) return;
        ui.negoBusy = true;
        try {
          const sample = await samplePromise;
          if (!sample) throw { code: 'no_sample' };
          const money = negoMoney.value;
          const r = A.checkNegotiation(await sample.json(A.negotiationPrompt(record.value, money), { modelTier: 'default' }), money);
          if (!r) throw { code: 'empty' };
          st.negotiation = { key: recordKey.value + JSON.stringify(money), ...r, at: new Date().toISOString() };
        } catch (e) { flash(e && e.code === 'not_granted' ? '没有授权使用 Claude' : '生成没有成功，稍后再试'); }
        ui.negoBusy = false;
      }
      const negoStale = computed(() => st.negotiation && negoMoney.value && st.negotiation.key !== recordKey.value + JSON.stringify(negoMoney.value));

      function flash(t) { ui.toast = t; setTimeout(() => { ui.toast = ''; }, 2500); }

      // 变量 P15：首屏不再放「加班没给钱」「没交社保」两个还算不了的入口
      const examples = flagOn('P15') ? ['被辞退', '公司让签协议', '拖欠工资', '没签合同'] : ['被辞退', '公司让签协议', '拖欠工资', '没签合同', '加班没给钱', '没交社保'];
      const EXAMPLE_TEXT = { 被辞退: '我被公司辞退了，', 公司让签协议: '公司让我签离职协议，给的补偿是', 拖欠工资: '公司拖欠我工资，', 没签合同: '公司一直没和我签劳动合同，', 加班没给钱: '经常加班但公司没给加班费，', 没交社保: '公司没给我交社保，' };
      function useExample(k) { ui.reply += EXAMPLE_TEXT[k]; }
      function fillSample() { ui.reply = '在苏州做了3年4个月仓库主管，月薪9000，上个月被口头通知明天别来了，没给理由，没签过劳动合同，工资每月微信转账'; }

      const tierClass = t => ({ 基本稳: 'solid', 需补证: 'need', 有争议: 'dispute' }[t]);
      const statusClass = s => ({ 已满足: 'ok', 初步满足: 'partial', 还需证据: 'need', 不满足: 'no' }[s]);
      // 输入框提示写地区表里的数和来源，避免有数据时还显示「待补」（变量 D1）
      const stdHint = k => { const w = stdOf(st.facts.city); if (!w || !w[k]) return flagOn('D4') && k === 'avg_wage' && w ? `待补：搜「${w.city} ${w.year} 年城镇非私营单位平均工资」（市统计局每年 6–7 月公布），填年数 ÷ 12` : '该地标准待补，可自行填写'; return `地区表：${w[k]} 元${k === 'min_wage' && w.min_wage_tier ? '，' + w.min_wage_tier : ''}；不对就改`; };
      const stdOrigin = k => { const w = stdOf(st.facts.city, st.avgWage, st.minWage); return w ? w.origin[k] : '待补'; };
      const pct = k => totals.value.total ? (totals.value[k] / totals.value.total * 100) + '%' : '0%';

      // 变量 P14：大字模式
      function setBigText(v) { ui.bigText = v; document.documentElement.classList.toggle('big', v); try { localStorage.setItem('la_big', v ? '1' : '0'); } catch (e) { /* ignore */ } }
      return { setBigText, flagList: window.LA.flags ? window.LA.flags.LIST : {}, setFlag: (id, v) => { window.LA.flags.set(id, v); location.reload(); }, setAllFlags: v => { for (const id of Object.keys(window.LA.flags.LIST)) if (id !== 'T1' && id !== 'P11') window.LA.flags.set(id, v); location.reload(); }, modelFiling: window.LA_MODEL_FILING ? '生成式人工智能服务上线编号：' + window.LA_MODEL_FILING : '正式上线前：所用境内模型名称和登记编号会公示在这里', chatEstimate, shareCard, answerSplit, answerLines, flag: flagOn, stdHint, cloudOn, cloudImprove, setOffer, offerCmp, shareApp, saveDeadlineIcs, genHearing, hearingStale, negoMoney, negoDeadline, genNegotiation, negoStale, record, kbEntries, askQA, QA_CHIPS, evTimeline, toggleDictation, extractQuotes, confirmQuotes, codeRiskList, checkRisks, risksStale, st, ui, R, E, F, G, PAGES, model, allCities, std, stdCity, stdOrigin, imgCaps, files, upload, kindOfTag: D.kindOfTag, analysis, chosen, conflicts, totals, next, prog, factRows, evidenceGroups, arbitration,
        answer, pick, notSure, editFact, toAnalysis, pendingKeys, confirmParams, gate, supplement, organizeEvidence, evItems, src, resolveAsk, confirmRec, guideQs, fillHint, suggestMiss, partyMissing, partyDone, claimCheck, uploadInChat, eligible, institution, platformSteps, copyText, saveEvidenceZip, copyCount, materialList, checkItems, events, limitNear, mailRisky, triageOn, uploadReceipt, saveIcs, saveEvidenceCopies, evImages, pickMulti, toggleMulti, hearingSteps, outcomeRows, outcomeView, enforceList, RESULT_LABEL, setAwarded, toggleNotAccepted, uploadAward, enforcementDoc, saveEnforceIcs, serviceAddressDoc, powerOfAttorneyDoc, printListDoc, printPackage, hasRecording, reasonProblems, appFormat, route, W, toggleClaim, toggleEvidence, go, newCase, openCase, deleteCase, startRename, renameCase, appNext, exportApp, draft, requestLines,
        resumeCard, copyHelp, saveHelp, pageName, claimDiff, confirmClaimDiff, factKey, factOther, prepRows, prepShow, jump, exportEvidence, genOutline, outlineStale, claimAmount, readHearingDoc, finalHint, exportMediation, mediationDoc, evidenceDrop, evChecklist, askMissingEvidence, HELP_CHANNELS: P.HELP_CHANNELS, inWeChat,
        save, evidenceDoc, applicationDoc, examples, useExample, fillSample, tierClass, statusClass, pct, display, labelOf, today };
    },
  }).mount('#app');
})();
