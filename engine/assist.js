// 应用层 AI 辅助：问答助手、证据时间线、录音关键句、风险提醒。
// 三明治原则不变：模型只做理解和白话表达；金额、日期计算、能否主张全由代码给出，模型输出都要过这里的校验。
(function (root) {
  const isNode = typeof module !== 'undefined' && module.exports;
  const R = isNode ? require('../rules/rules.js') : root.LA.rules;

  // ---------- 问答助手的知识库 ----------
  // 只放已审校的内容：法条库（rules.js，review=已核条号）+ 程序时间线（procedure.js 同源）+ 少量常见问题。
  // 常见问题里还没经律师线程确认的标 pending，回答时会注明「待律师确认」。
  const FAQ = [
    { id: 'FAQ-fee', q: '劳动仲裁要花钱吗', a: '劳动仲裁不收费，仲裁经费由财政保障（调解仲裁法第 53 条）。打印、复印、邮寄等是自己的开销。', review: 'pending' },
    { id: 'FAQ-lawyer', q: '要不要请律师', a: '不是必须。可以自己申请，也可以委托律师或其他代理人，委托要交授权委托书，写明委托事项和权限（调解仲裁法第 24 条）。', review: 'ok' },
    { id: 'FAQ-duration', q: '仲裁要多久', a: '收到申请 5 个工作日内决定是否受理；受理之日起 45 日内结案，经批准可延长不超过 15 日（调解仲裁法第 43 条）。', review: 'ok' },
    { id: 'FAQ-appeal', q: '不服裁决怎么办', a: '非终局裁决双方都可以在收到裁决书 15 日内向法院起诉；一裁终局的，劳动者不服可以 15 日内起诉，公司只能 30 日内向中级法院申请撤销（调解仲裁法第 47–49 条）。', review: 'ok' },
    { id: 'FAQ-employed', q: '还在职能不能申请', a: '可以。在职期间追讨欠薪不受 1 年时效限制，离职后要在 1 年内申请（调解仲裁法第 27 条）。', review: 'ok' },
    { id: 'FAQ-evidence-company', q: '证据都在公司手里怎么办', a: '与争议有关、由公司掌握管理的证据，由公司提供；公司不提供的，要承担不利后果（调解仲裁法第 6 条）。辞退、减少报酬、计算工作年限的争议，由公司负举证责任（最高法劳动争议解释（一）第 44 条）。', review: 'ok' },
    { id: 'FAQ-hearing', q: '开庭不去会怎样', a: '必须到庭。无正当理由不到庭的，可以按撤回申请处理，而且不能再就同一事项申请；确实去不了，要在开庭 3 日前申请延期（办案规则第 38、39 条）。', review: 'ok' },
    { id: 'FAQ-enforce', q: '赢了公司不给钱怎么办', a: '裁决生效后公司不履行的，向法院申请强制执行（调解仲裁法第 51 条）。', review: 'ok' },
    { id: 'FAQ-enforce-deadline', q: '强制执行有期限吗', a: '申请执行的期间是二年，从裁决书或调解书写的付款期限最后一天起算（民事诉讼法）。「结果」页会按你填的日期算出最后一天。', review: 'pending' },
    { id: 'FAQ-effective', q: '裁决书什么时候生效', a: '调解书双方签收即生效（调解仲裁法第 42 条）；终局裁决作出之日生效（第 47 条）；非终局裁决收到后 15 日内双方都没起诉才生效（第 50 条）。', review: 'pending' },
    { id: 'FAQ-advance', q: '公司欠工资我生活困难，能先拿一部分吗', a: '追索劳动报酬、经济补偿或赔偿金的案件，权利义务关系明确、不先执行会严重影响生活的，可以向仲裁庭申请先予执行，劳动者申请可以不提供担保（调解仲裁法第 44 条）。', review: 'pending' },
    { id: 'FAQ-sue-fee', q: '不服裁决去法院起诉要多少钱', a: '劳动争议案件受理费每件 10 元（诉讼费用交纳办法第 13 条）。起诉后整个裁决不生效，公司也可能就其他事项一起争。', review: 'pending' },
    { id: 'FAQ-mediation', q: '一定要先调解吗', a: '调解不是必经程序，可以直接申请仲裁（调解仲裁法第 5 条）。有的地方窗口会建议先调解，可以拒绝。', review: 'ok' },
    { id: 'FAQ-recording', q: '偷偷录的音能用吗', a: '自己参与的对话录音，一般可以作为证据，但不能用侵害他人合法权益或违反法律禁止性规定的方法取得。要保留原始文件和手机，开庭时附文字稿。', review: 'pending' },
  ];

  function kb(region) {
    const out = [];
    for (const [id, l] of Object.entries(R.LAWS)) if (l.review === R.OK) out.push({ id, title: l.name, text: l.gist, review: 'ok' });
    for (const f of FAQ) out.push({ id: f.id, title: f.q, text: f.a, review: f.review });
    // 变量 P5：用户最常见的顾虑（经验贴和报道里反复出现：怕背调、怕拖太久、赢了拿不到钱），后两条已有，这里补背调
    if (!(root.LA && root.LA.flags) || root.LA.flags.on('P5')) out.push({ id: 'FAQ-background', title: '仲裁会影响以后找工作吗',
      text: '仲裁裁决书没有统一的公开平台，《裁判文书上网规定》只管法院文书；但部分仲裁院会发送达公告，进入法院诉讼或执行后会有公开信息，有背调机构会把仲裁记录标出来（中新网 2026-07-31 报道）。用人单位以依法维权的记录拒绝录用，有律师认为可能构成就业歧视（就业促进法第 3 条）。想少留痕的：能调解结案的先调解；背调授权书看清范围再签。', review: 'pending' });
    // 变量 P17：经验帖和社区里反复问到的三个问题（第 15 轮），都按程序规定写，标待律师确认
    if (!(root.LA && root.LA.flags) || root.LA.flags.on('P17')) {
      out.push({ id: 'FAQ-notify', title: '申请仲裁公司什么时候知道', text: '仲裁委受理后 5 日内把申请书副本送达公司，公司收到后 10 日内答辩（调解仲裁法第 30 条）。也就是说，交上去到公司收到通知，一般在一两周内。', review: 'pending' });
      out.push({ id: 'FAQ-newjob', title: '仲裁期间能去新公司上班吗', text: '已经离职的，可以正常入职新公司，不影响仲裁。开庭要本人或代理人到场，提前跟新公司请好假；去不了要在开庭 3 日前申请延期（办案规则第 38、39 条）。', review: 'pending' });
      out.push({ id: 'FAQ-negotiate', title: '要不要先和公司谈', text: '可以先谈，但别拖过时效：离职后 1 年内要申请仲裁（调解仲裁法第 27 条）。谈的时候留好记录，签协议前先把公司开的价和法律能要的数对一下；仲裁中也可以随时调解。', review: 'pending' });
    }
    // 变量 P37：问得最多的「多久内要申请」原来没有现成回答，模型用不了时会被答成「仲裁要多久」
    if (!(root.LA && root.LA.flags) || root.LA.flags.on('P37')) out.push({ id: 'FAQ-limit', title: '离职多久内要申请仲裁', text: '离职后 1 年内要申请，从知道或应当知道权利被侵害之日起算；在职期间被拖欠工资不受这 1 年限制，但离职后也要在 1 年内申请（调解仲裁法第 27 条）。「分析」页会按你的离职日期算出截止日。', review: 'ok' });
    // 同属 P37（第 138 轮）：模型用不了时问得多却没有现成回答的三问，条文已核（劳动合同法第 50、89 条；调解仲裁法第 21 条；劳社部发〔2005〕12号第二条）
    if (!(root.LA && root.LA.flags) || root.LA.flags.on('P37')) {
      out.push({ id: 'FAQ-cert', title: '公司不给离职证明怎么办', text: '公司应当在解除或终止劳动合同时出具证明，并在 15 日内办理档案和社保关系转移（劳动合同法第 50 条）。不出具的，可以向当地劳动监察（12333）投诉，由劳动行政部门责令改正；给你造成损害的（比如新单位因此不能入职），公司要赔偿（第 89 条），可以一并写进仲裁请求。', review: 'ok' });
      out.push({ id: 'FAQ-nocontract', title: '没签劳动合同能申请仲裁吗', text: '能。没签合同也可以用工资支付记录、社保缴费记录、工作证、考勤记录、同事证言等证明存在劳动关系（劳社部发〔2005〕12号第二条），工作群聊天可以作补充。入职满一个月还没签的，还可以主张二倍工资（劳动合同法第 82 条）。', review: 'ok' });
      out.push({ id: 'FAQ-reject', title: '仲裁委不受理怎么办', text: '仲裁委收到申请 5 日内决定受不受理；不受理的要书面通知并说明理由。不予受理或者逾期不作决定的，可以直接就这件事向法院起诉（调解仲裁法第 29 条）。', review: 'ok' });
      out.push({ id: 'FAQ-absent', title: '公司不来开庭怎么办', text: '公司收到书面通知后无正当理由不到庭，或者没经仲裁庭同意中途退庭的，可以缺席裁决（调解仲裁法第 36 条），你照常出庭陈述、举证就行。', review: 'ok' });
      out.push({ id: 'FAQ-overdue', title: '仲裁拖太久怎么办', text: '仲裁委应当在受理之日起 45 日内结案，经批准可以延长不超过 15 日；逾期没作出裁决的，可以就这件事向法院起诉（调解仲裁法第 43 条）。', review: 'ok' });
      out.push({ id: 'FAQ-venue', title: '去哪里申请仲裁', text: '可以去劳动合同履行地（你实际上班的地方），也可以去公司所在地的仲裁委；两边都申请了的，由履行地的仲裁委管（调解仲裁法第 21 条）。「怎么交」页按你的城市写了具体去哪、能不能网上交。', review: 'ok' });
      // 同属 P37（第 181 轮）：模型用不了时又一批答不上的，条文已核（劳动合同法第 21、39、42、48、68、71、87 条；劳动法第 44 条；劳动争议司法解释（一）第 42 条，最高法 2021 年超时加班典型案例页引用原文）
      out.push({ id: 'FAQ-probation', title: '试用期被辞退有补偿吗', text: '试用期里公司只有你「被证明不符合录用条件」、严重违纪等情形才能解除，而且要说明理由（劳动合同法第 21 条、第 39 条）。公司证明不了的属于违法解除，可以要 2 倍经济补偿的赔偿金（第 87 条）。', review: 'ok' });
      out.push({ id: 'FAQ-pregnant', title: '怀孕被辞退怎么办', text: '孕期、产期、哺乳期里，公司不能以不胜任、经营困难、客观情况变化等理由解除（劳动合同法第 42 条第 4 项）；只有严重违纪等过错情形例外。违法解除的，你可以要求继续上班，也可以要 2 倍经济补偿的赔偿金（第 48 条、第 87 条）。', review: 'ok' });
      out.push({ id: 'FAQ-parttime', title: '兼职被辞退能赔吗', text: '如果是非全日制用工（一般平均每天不超过 4 小时、每周不超过 24 小时），双方随时可以终止，公司不付经济补偿（劳动合同法第 68 条、第 71 条），欠的工资照样可以要。实际每天干超过 4 小时的，可以按全日制主张。', review: 'ok' });
      out.push({ id: 'FAQ-overtime', title: '加班费能要吗', text: '能。平时延长工作时间不低于工资的 150%，休息日加班又没安排补休不低于 200%，法定节假日不低于 300%（劳动法第 44 条）。加班事实要你先举证；你能证明公司掌握考勤等证据却不交的，由公司承担不利后果（劳动争议司法解释（一）第 42 条）。这里暂时算不了金额，先把打卡、排班、加班审批、工作群消息存好。', review: 'ok' });
      // 同属 P37（第 200 轮）：押金扣证件（劳动合同法第 9、84 条，原文已核）；没交社保（第 38 条第 1 款第 3 项、第 46 条第 1 项；司法解释（二）第 19 条，新京报、经济观察报转载原文）
      out.push({ id: 'FAQ-deposit', title: '公司收押金、扣身份证合法吗', text: '不合法。公司招人不得扣押身份证等证件，也不得以担保或其他名义收取财物（劳动合同法第 9 条）。可以打 12333 或找当地劳动监察投诉，劳动行政部门会责令公司限期退还，并按每人 500 至 2000 元罚款（第 84 条）。收据、转账记录先存好。', review: 'ok' });
      out.push({ id: 'FAQ-social', title: '公司没交社保怎么办', text: '公司没依法交社保，你可以以此为由解除劳动合同（劳动合同法第 38 条第 1 款第 3 项），并要求经济补偿（第 46 条第 1 项）；辞职时要写明是因为公司没交社保。签过「自愿放弃社保」的承诺或约定也无效，照样可以这样做（劳动争议司法解释（二）第 19 条，2025 年 9 月 1 日起施行）；但公司补缴后，可以要回已经按月发给你的社保补贴。补缴可以向当地社保经办机构或劳动监察投诉。', review: 'ok' });
      // 同属 P37（第 232 轮）：模型用不了时又一批答不上的，条文已核（劳动合同法第 35、37、38、42、46、47 条，国家税务总局江苏省税务局网站法规原文）
      out.push({ id: 'FAQ-ncalc', title: '经济补偿 N 怎么算', text: '按在本单位工作的年限，每满一年给一个月工资；六个月以上不满一年按一年算，不满六个月给半个月。这里的月工资是离职前 12 个月的平均工资，奖金、提成、补贴都算在内，不是只算基本工资。月工资高于当地上年度职工月平均工资 3 倍的，按 3 倍算，而且年限最多算 12 年（劳动合同法第 47 条）。分析页里的金额已经按这个算好了。' });
      out.push({ id: 'FAQ-change', title: '公司调岗、降薪我不同意可以吗', text: '可以不同意。改劳动合同约定的内容（岗位、工资、工作地点等）要双方协商一致，并且采用书面形式（劳动合同法第 35 条）。公司单方面调岗降薪、你因此被辞退的，可以主张违法解除；具体看合同怎么约定、调整是否合理，各地口径不一，最好保留通知和聊天记录。' });
      out.push({ id: 'FAQ-injury', title: '工伤或生病期间能辞退我吗', text: '因工负伤并被确认丧失或部分丧失劳动能力的，以及生病、非因工负伤还在规定医疗期内的，公司不能以不胜任、经营困难、客观情况变化等理由解除（劳动合同法第 42 条第 2、3 项）；但严重违纪等过错情形不受这个限制。工伤认定还没下来的，先申请工伤认定，结果会影响能要什么。' });
      out.push({ id: 'FAQ-resignletter', title: '公司让我写辞职信，要写吗', text: '先别写。法律规定给经济补偿的情形里不包括你自己提出辞职（劳动合同法第 37、46 条）；写了辞职信，一般就会被当成你主动走，拿不到补偿。如果是因为公司欠薪、没交社保才走，辞职通知里要写明这个理由（第 38 条）。公司让你写的，把要求你写的聊天记录或录音留好。' });
    }
    if (region) {
      const f = region.application_format || {};
      const t = [f.jurisdiction, f.online_note, f.pre_mediation, f.submit_note, f.mail, f.hearing_note, f.court_note].filter(Boolean).join(' ');
      if (t) out.push({ id: 'REGION', title: `${region.city}的提交规则`, text: t, review: 'ok' });
    }
    return out;
  }

  function qaPrompt(question, entries, ctx, history) {
    return `你是劳动仲裁助手里的问答功能，回答普通劳动者的问题。规则：
1. 只依据下面的「知识库」和「这个案子的情况」回答，用大白话，150 字以内。
2. 知识库和案子情况里都没有的，直说「这个我这里没有可靠的依据」，建议拨打当地 12333 或咨询律师，不要自己发挥。
3. 不要给出任何新的金额或天数。案子里的金额只能原样引用「这个案子的情况」里给的数字。
4. 不改案子数据，不替用户做决定。
5. 引用了哪些知识库条目，把 id 放进 sources。
知识库：${JSON.stringify(entries.map(e => ({ id: e.id, title: e.title, text: e.text })))}
这个案子的情况：${JSON.stringify(ctx)}
之前的对话：${JSON.stringify((history || []).slice(-6))}
用户的问题：${question}
只输出 JSON：{"answer": "...", "sources": ["id"]}`;
  }

  // 模型回答里出现的金额（数字 + 元/万）必须在给它的材料里出现过，否则判为编造
  const MONEY = /(\d[\d,，.]*)\s*(万元|万|元|块)/g;
  const norm = s => String(s).replace(/[,，\s]/g, '');
  // 按数值比：「3 万元」= 30000，必须等于材料里出现过的某个金额
  const valueOf = m => { const v = parseFloat(norm(m[1])); return /万/.test(m[2]) ? Math.round(v * 10000) : v; };
  function moneyOutside(text, allowed) {
    const pool = new Set([...String(allowed || '').matchAll(MONEY)].map(valueOf));
    const bad = [];
    for (const m of String(text || '').matchAll(MONEY)) if (!pool.has(valueOf(m))) bad.push(m[0]);
    return bad;
  }
  function checkAnswer(r, entries, ctx) {
    const answer = r && typeof r.answer === 'string' ? r.answer.trim() : '';
    if (!answer) return { ok: false, why: 'empty' };
    const allowed = JSON.stringify(entries) + JSON.stringify(ctx);
    if (moneyOutside(answer, allowed).length) return { ok: false, why: 'money' };
    const ids = new Set(entries.map(e => e.id));
    const sources = (Array.isArray(r.sources) ? r.sources : []).filter(id => ids.has(id));
    const pending = sources.filter(id => (entries.find(e => e.id === id) || {}).review === 'pending');
    return { ok: true, answer, sources, pending };
  }

  // ---------- 证据时间线 ----------
  // recognized：每份材料的识别结果，doc_date 由模型从材料上读出（YYYY-MM-DD 或 YYYY-MM），读不到的放最后
  function evidenceTimeline(recognized) {
    const ok = d => typeof d === 'string' && /^\d{4}-\d{2}(-\d{2})?$/.test(d);
    return (recognized || []).filter(r => !r.busy && !r.dup)
      .map(r => ({ date: ok(r.doc_date) ? r.doc_date : null, tag: r.tag, note: r.note, name: r.file }))
      .sort((a, b) => (a.date || '9999') < (b.date || '9999') ? -1 : (a.date || '9999') > (b.date || '9999') ? 1 : 0);
  }

  // ---------- 录音关键句 ----------
  function transcriptPrompt(text, facts) {
    return `下面是劳动者提供的一段录音的文字稿（可能来自手机或微信的转文字，有错字）。请摘出对劳动仲裁有用的关键句，最多 8 句，每句必须是文字稿里的原话，一个字都不要改。
每句说明：speaker（说话人，看不出写「不确定」）、shows（这句能说明什么事实，20 字以内，不写金额，不做法律定性）。
重点找：谁提出让劳动者走、怎么说的（如「明天不用来了」）、有没有给理由、工资欠付、有没有签合同、入职和离职时间。
已知事实：${JSON.stringify(facts || {})}
文字稿：${text}
只输出 JSON：{"quotes": [{"quote": "原话", "speaker": "...", "shows": "..."}]}`;
  }
  const squash = s => String(s || '').replace(/[\s，。,.!！?？、：:；;“”"「」'‘’…—-]/g, '');
  function checkQuotes(r, transcript) {
    const t = squash(transcript);
    return (r && Array.isArray(r.quotes) ? r.quotes : [])
      .filter(q => q && typeof q.quote === 'string' && squash(q.quote).length >= 2 && t.includes(squash(q.quote)))
      .slice(0, 8)
      .map(q => ({ quote: q.quote.trim(), speaker: String(q.speaker || '不确定').slice(0, 10), shows: /\d\s*(元|万|块)/.test(q.shows || '') ? '' : String(q.shows || '').slice(0, 40) }));
  }

  // ---------- 风险提醒 ----------
  // 代码风险：时效、证据档位、待确认的冲突。只用模板化的大白话，不调模型。
  function codeRisks(x) {
    const out = [];
    const lim = (x.eligibility && x.eligibility.items || []).find(i => i.label === '时效');
    if (lim && lim.status === 'risk') out.push({ level: 'high', title: lim.daysLeft != null && lim.daysLeft >= 0 ? `离申请截止只剩 ${lim.daysLeft} 天` : '可能已经过了 1 年申请期', text: lim.note });
    for (const a of x.asks || []) out.push({ level: 'high', title: `「${a.label}」有两个说法`, text: `${(a.values || []).map(v => `${x.display ? x.display(a.key, v.v) : v.v}（${v.source}）`).join(' / ')}。请在页面上方选以哪个为准，选错会影响金额或能不能主张。` });
    // 变量 P46：孕期、产期、哺乳期。依据女职工劳动保护特别规定第5条（国务院令第619号）、劳动合同法第42条第4项、第45条
    const f = x.facts || {};
    if ((f.other_issues || []).includes('pregnancy')) {
      const fired = f.separation === 'company_terminated';
      out.push({ level: fired ? 'high' : '', title: '孕期、产期、哺乳期受特别保护', text: '公司不能因为怀孕、生育、哺乳给你降工资、辞退你（女职工劳动保护特别规定第 5 条），也不能用不胜任、经营困难这类理由解除（劳动合同法第 42 条）；合同在这期间到期的，要延到哺乳期结束才终止（第 45 条）。' + (fired ? '已经被辞退的，可以要违法解除赔偿金，也可以要求恢复劳动关系、补发这期间的工资，两者选一。' : '') });
    }
    // 变量 P47：医疗期。依据劳动合同法第 42 条第 3 项；医疗期 3–24 个月见《企业职工患病或非因工负伤医疗期规定》（劳部发〔1994〕479号）第 3 条
    if ((f.other_issues || []).includes('medical_leave')) out.push({ level: f.separation === 'company_terminated' ? 'high' : '', title: '生病治疗期间有医疗期保护', text: '生病或非因工受伤停工治疗，还在医疗期内的，公司不能用不胜任、经营困难这类理由解除（劳动合同法第 42 条），合同到期也要延到医疗期满。医疗期按工龄算，3 到 24 个月。病历、病假条、请假记录要留好。' });
    // 各项请求「还差什么证据」「争议点」在报告页的请求明细里已经逐项列出，这里不再重复
    return out;
  }
  function riskPrompt(record) {
    return `你在帮劳动者检查仲裁材料里的风险。下面是他说过的话（user_words）、上传材料读到的内容（materials）和已确认的事实（confirmed_facts）。
请只找「前后说法对不上」或「证据和说法对不上」的地方，最多 5 条。每条要写出对不上的两处原话或材料内容（a 和 b，必须从下面的记录里原样摘取），以及用大白话说明为什么要紧、建议怎么处理（tip，40 字以内）。
不要写金额，不要判断能拿多少钱，没有矛盾就输出空数组，不要硬凑。
记录：${JSON.stringify(record)}
只输出 JSON：{"risks": [{"a": "...", "b": "...", "tip": "..."}]}`;
  }
  function checkRisks(r, record) {
    const pool = squash(JSON.stringify(record));
    return (r && Array.isArray(r.risks) ? r.risks : [])
      .filter(x => x && x.a && x.b && x.tip && squash(x.a) !== squash(x.b) && pool.includes(squash(x.a)) && pool.includes(squash(x.b)) && !/\d\s*(元|万|块)/.test(x.tip))
      .slice(0, 5)
      .map(x => ({ a: String(x.a).slice(0, 80), b: String(x.b).slice(0, 80), tip: String(x.tip).slice(0, 80) }));
  }

  // ---------- 开庭准备 ----------
  // 输入的记录不含金额；输出每题的回答要点也不许有金额，提到的证据必须是清单里有的
  function hearingPrompt(record, defenses, evidence) {
    return `你在帮劳动者准备劳动仲裁开庭。根据案件记录，列出仲裁员最可能问他的问题，最多 8 个，按开庭顺序（身份和入职 → 工作和工资 → 怎么离职的 → 各项请求 → 证据）。
每题写：q（问题，口语）；why（仲裁员为什么问，20 字以内）；points（回答要点 1–3 条，每条 30 字以内，只用记录里有的事实，记录里没有的写「如实说明，记不清就说记不清」）；evidence（回答时可以出示的证据，只能从证据清单里选）。
对方可能的说法也要准备：${JSON.stringify(defenses)}
不要写金额，不要编日期，不做法律定性。
证据清单：${JSON.stringify(evidence)}
案件记录：${JSON.stringify(record)}
只输出 JSON：{"items": [{"q": "...", "why": "...", "points": ["..."], "evidence": ["..."]}]}`;
  }
  const hasMoney = t => /\d\s*(元|万|块)/.test(String(t || ''));
  function checkHearing(r, evidence, okText) {
    const ev = new Set(evidence || []);
    return (r && Array.isArray(r.items) ? r.items : [])
      .filter(x => x && typeof x.q === 'string' && x.q.trim())
      .slice(0, 8)
      .map(x => ({
        q: x.q.trim().slice(0, 60),
        why: hasMoney(x.why) ? '' : String(x.why || '').slice(0, 40),
        points: (Array.isArray(x.points) ? x.points : []).map(String).filter(t => t.trim() && !hasMoney(t) && (!okText || okText(t))).slice(0, 3).map(t => t.slice(0, 60)),
        evidence: (Array.isArray(x.evidence) ? x.evidence : []).filter(e => ev.has(e)),
      }));
  }

  // ---------- 开庭陈述提纲和反驳回应 ----------
  // 提纲按请求逐项：要什么（金额由代码填，模型不写）、依据哪些事实、拿哪份证据（只能引用证据目录，带序号）
  function outlinePrompt(record, claims, defenses, evidence) {
    return `你在帮劳动者准备劳动仲裁开庭时的陈述提纲，以及对方反驳时怎么回应。
outline：按下面的请求逐项写，每项 { id（请求 id 原样抄）, facts（支持这项请求的事实 1–4 条，每条 40 字以内，只用案件记录里有的）, evidence（能证明的证据，只能从证据目录里原样选） }。
rebuttals：针对对方可能的说法逐条写，最多 6 条，每条 { says（对方的说法，原样抄）, reply（怎么回应，60 字以内，只用记录里的事实；记录里没有依据的写「没有证据，如实陈述」）, evidence（只能从证据目录里选） }。
不要写金额，不要编日期，不做法律定性。
请求：${JSON.stringify(claims)}
对方可能的说法：${JSON.stringify(defenses)}
证据目录：${JSON.stringify(evidence)}
案件记录：${JSON.stringify(record)}
只输出 JSON：{"outline": [{"id": "...", "facts": ["..."], "evidence": ["..."]}], "rebuttals": [{"says": "...", "reply": "...", "evidence": ["..."]}]}`;
  }
  function checkOutline(r, claimIds, evidence, okText) {
    const ev = new Set(evidence || []), ids = new Set(claimIds || []);
    const ok = t => typeof t === 'string' && t.trim() && !hasMoney(t) && (!okText || okText(t));
    const pickEv = a => (Array.isArray(a) ? a : []).filter(e => ev.has(e));
    const outline = (r && Array.isArray(r.outline) ? r.outline : []).filter(x => x && ids.has(x.id))
      .map(x => ({ id: x.id, facts: (Array.isArray(x.facts) ? x.facts : []).filter(ok).slice(0, 4).map(t => t.slice(0, 60)), evidence: pickEv(x.evidence) }));
    const rebuttals = (r && Array.isArray(r.rebuttals) ? r.rebuttals : []).filter(x => x && ok(x.says) && ok(x.reply)).slice(0, 6)
      .map(x => ({ says: x.says.trim().slice(0, 60), reply: x.reply.trim().slice(0, 90), evidence: pickEv(x.evidence) }));
    return { outline, rebuttals };
  }

  // ---------- 协商参考 ----------
  // 金额只能来自 money（代码算好的主张值、保守值、各项金额）；模型只写怎么说
  function negotiationPrompt(record, money) {
    return `劳动者想先和公司协商，再决定是否仲裁。请帮他准备：points（可以提的要求和理由，3–5 条，每条 40 字以内）；script（开场怎么说，100 字以内，语气平和、坚定）；cautions（谈的时候注意什么，2–3 条，30 字以内）。
金额只能原样使用下面「代码算好的金额」里的数字，不要自己算、不要给折扣比例、不要建议接受多少。
代码算好的金额：${JSON.stringify(money)}
案件记录：${JSON.stringify(record)}
只输出 JSON：{"points": ["..."], "script": "...", "cautions": ["..."]}`;
  }
  function checkNegotiation(r, money) {
    if (!r) return null;
    const allowed = JSON.stringify(money);
    const clean = t => typeof t === 'string' && t.trim() && !moneyOutside(t, allowed).length && !/[折%％]|成左右/.test(t);
    const points = (Array.isArray(r.points) ? r.points : []).filter(clean).slice(0, 5);
    const cautions = (Array.isArray(r.cautions) ? r.cautions : []).filter(clean).slice(0, 3);
    const script = clean(r.script) ? r.script.trim().slice(0, 200) : '';
    if (!points.length && !script) return null;
    return { points, script, cautions };
  }

  const api = { hearingPrompt, checkHearing, outlinePrompt, checkOutline, negotiationPrompt, checkNegotiation, FAQ, kb, qaPrompt, moneyOutside, checkAnswer, evidenceTimeline, transcriptPrompt, checkQuotes, codeRisks, riskPrompt, checkRisks };
  if (isNode) module.exports = api;
  else root.LA = Object.assign(root.LA || {}, { assist: api });
})(this);
