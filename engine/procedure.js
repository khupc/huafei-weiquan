// 行动链（纯代码）：能不能申请、提交材料与份数、提交后的时间线。
// 依据：律师线程校准文档第 7 节（调解仲裁法；《劳动人事争议仲裁办案规则》人社部令第 33 号；地方样本标「待核」）。
// 办案规则第 80 条：「三日、五日、十日」指工作日，「十五日、四十五日」指自然日。
(function (root) {
  const DAY = 86400000;
  const d = s => new Date(s + 'T00:00:00Z');
  const iso = t => new Date(t).toISOString().slice(0, 10);
  const addDays = (s, n) => iso(d(s).getTime() + n * DAY);
  // 只跳过周六周日（页面上注明）；变量 D6 打开时，2026、2027 年再扣掉法定节假日、算上调休上班日
  // 依据：国办发明电 2026 年安排（新华社 2025-11-04）、国办发明电〔2026〕10号（2027 年，中国政府网 2026-11-05）
  const range = (a, b) => { const out = []; for (let t = d(a).getTime(); t <= d(b).getTime(); t += DAY) out.push(iso(t)); return out; };
  const HOLIDAYS = new Set([
    ...range('2026-01-01', '2026-01-03'), ...range('2026-02-15', '2026-02-23'), ...range('2026-04-04', '2026-04-06'), ...range('2026-05-01', '2026-05-05'),
    ...range('2026-06-19', '2026-06-21'), ...range('2026-09-25', '2026-09-27'), ...range('2026-10-01', '2026-10-07'),
    ...range('2027-01-01', '2027-01-03'), ...range('2027-02-05', '2027-02-13'), ...range('2027-04-03', '2027-04-05'), ...range('2027-05-01', '2027-05-05'),
    '2027-06-09', '2027-09-15', ...range('2027-10-01', '2027-10-07'),
  ]);
  const MAKEUP = new Set(['2026-01-04', '2026-02-14', '2026-02-28', '2026-05-09', '2026-09-20', '2026-10-10', '2027-01-31', '2027-02-14', '2027-05-08', '2027-09-26', '2027-10-09']);
  const useHolidays = () => !(root.LA && root.LA.flags) || root.LA.flags.on('D6');
  function isWorkday(t) {
    const s = iso(t), w = new Date(t).getUTCDay();
    if (useHolidays()) { if (HOLIDAYS.has(s)) return false; if (MAKEUP.has(s)) return true; }
    return w !== 0 && w !== 6;
  }
  function addWorkdays(s, n) {
    let t = d(s).getTime(), left = n;
    while (left > 0) { t += DAY; if (isWorkday(t)) left--; }
    return iso(t);
  }

  // ① 能不能申请。input = { facts, routes, limitation, today, arbitration }
  // 返回 { level: 'ok' | 'risk' | 'route', items: [{ label, status: 'ok'|'risk'|'route'|'info', note }] }
  function eligibility(x) {
    const f = x.facts || {}, items = [];
    // 受案范围：工伤认定、补缴社保等不走仲裁（或要先办别的）
    const routed = (x.routes || []).filter(r => r.id === 'work_injury');
    // 变量 P45：超龄劳动者只有欠薪、休息休假、劳动安全卫生、工伤走仲裁（暂行规定第 19 条）
    if ((!(root.LA && root.LA.flags) || root.LA.flags.on('P50')) && (x.routes || []).some(r => r.id === 'domestic')) items.push({ label: '是不是劳动仲裁管的事', status: 'route', note: '家庭直接雇的保姆、月嫂和家庭之间的纠纷不算劳动争议，不能申请劳动仲裁，可以直接向法院起诉（劳动争议司法解释（一）第 2 条第 4 项）；家政公司派来的员工除外。' });
    else if ((x.routes || []).some(r => r.id === 'over_age')) items.push({ label: '是不是劳动仲裁管的事', status: 'route', note: '你已过法定退休年龄：拖欠工资、休息休假、劳动安全卫生、工伤可以申请仲裁；辞退赔偿、二倍工资这类要向法院起诉（超龄劳动者基本权益保障暂行规定第 19 条）。' });
    else if (routed.length) items.push({ label: '是不是劳动仲裁管的事', status: 'route', note: '工伤待遇争议一般要先有工伤认定结论：单位 30 日内申请认定，单位不申请的你本人 1 年内可以直接申请（工伤保险条例第 17 条）。其他请求仍可申请仲裁。' });
    else items.push({ label: '是不是劳动仲裁管的事', status: 'ok', note: '辞退、工资、未签合同都属于劳动仲裁受理范围（调解仲裁法第 2 条）。' });
    if ((f.other_issues || []).includes('social_insurance')) items.push({ label: '补缴社保', status: 'info', note: '要求补缴社保一般向社保经办机构或劳动监察投诉，不在仲裁里处理。' });
    // 劳动关系
    if (f.signed_contract === 'yes' || f.signed_contract === 'later') items.push({ label: '劳动关系', status: 'ok', note: '签过劳动合同，劳动关系清楚。' });
    else if (f.labor_proof === 'none') items.push({ label: '劳动关系', status: 'risk', note: '没有合同，也没有社保、工资流水等材料，要先把「确认劳动关系」作为第一项请求，整案不是一裁终局。' });
    else if (f.signed_contract === 'no') items.push({ label: '劳动关系', status: 'ok', note: '没签合同，但社保、工资流水、工牌、聊天记录等可以证明劳动关系。' });
    else items.push({ label: '劳动关系', status: 'info', note: '还没确认有没有劳动合同。' });
    // 时效
    const lim = x.limitation ? { ...x.limitation, daysLeft: x.today ? Math.round((d(x.limitation.deadline) - d(x.today)) / DAY) : null } : null;
    if (f.separation === 'still_employed') items.push({ label: '时效', status: 'ok', note: '在职期间追讨欠薪不受 1 年时效限制，离职后要在 1 年内申请（调解仲裁法第 27 条）。' });
    else if (!lim) items.push({ label: '时效', status: 'info', note: '离职日期还没确认，确认后计算。' });
    else if (lim.expired) items.push({ label: '时效', status: 'risk', daysLeft: lim.daysLeft, note: `离职已超过 1 年（截止 ${lim.deadline}）。仍可申请，但公司可能提出时效抗辩；向公司讨要过、向劳动监察投诉过的记录可以中断时效。` });
    else if (lim.daysLeft != null && lim.daysLeft <= 60) items.push({ label: '时效', status: 'risk', daysLeft: lim.daysLeft, note: `还剩 ${lim.daysLeft} 天（截止 ${lim.deadline}）。先提交保住时效，证据可以之后补。` });
    else items.push({ label: '时效', status: 'ok', note: `在 1 年时效内，截止 ${lim ? lim.deadline : ''}。` });
    // 去哪个仲裁委
    items.push({ label: '去哪个仲裁委', status: x.arbitration ? 'ok' : 'info', note: x.arbitration ? `${x.arbitration}（工作地；公司所在地的仲裁委也可以，调解仲裁法第 21 条）。区县级还是市级受理各地分工不同，待核。` : '工作城市还没确认。' });
    // 公司是否还存在：H5 查不了工商，指引用户自查
    items.push({ label: '公司还在不在', status: 'info', note: '提交前到「国家企业信用信息公示系统」（www.gsxt.gov.cn）按公司名查一下：写申请书要用工商登记的全称，公司已注销或吊销的要另作处理。' });
    const level = items.some(i => i.status === 'route') ? 'route' : items.some(i => i.status === 'risk') ? 'risk' : 'ok';
    return { level, items };
  }

  // 份数：法定为「按被申请人人数提交副本」；实务另加仲裁委留存和自留。默认按呼伦贝尔样本（待核）：
  // 申请书、证据清单、证据复印件各「被申请人数 + 2」份交仲裁委，再自留 1 份
  function copies(rule, respondents) {
    const r = rule || {};
    const n = Math.max(1, respondents || 1);
    return { submit: n + (r.plus != null ? r.plus : 2), keep: r.keep != null ? r.keep : 1, note: r.source || '依据呼伦贝尔样本，待核' };
  }

  // 提交包材料清单。input = { copies, hasAgent, evidenceCount, evidencePages }
  function materials(x) {
    const c = x.copies;
    const list = [
      { id: 'application', name: '劳动人事争议仲裁申请书', prepare: '已生成，签名处签名', count: c.submit, keep: c.keep, sign: '末页「申请人」处签名并写日期', legal: '法定' },
      { id: 'evidence_list', name: '证据清单', prepare: '已生成', count: c.submit, keep: c.keep, sign: '末页「提交人」处签名', legal: '实务普遍要求' },
      { id: 'evidence_copies', name: `证据复印件（${x.evidenceCount || 0} 项${x.evidencePages ? '，约 ' + x.evidencePages + ' 页' : ''}）`, prepare: '按证据清单顺序排好，每页右下角写页码；原件自己留着开庭带', count: c.submit, keep: 0, sign: '', legal: '实务要求' },
      { id: 'id_copy', name: '申请人身份证复印件（正反面印在一页）', prepare: '证据页上传的身份证照片打印', count: 1, keep: 0, sign: '', legal: '实务要求，部分地方要带原件' },
      { id: 'company_info', name: '被申请人企业登记信息', prepare: '到国家企业信用信息公示系统查公司，打印「基础信息」页', count: 1, keep: 0, sign: '', legal: '实务要求' },
      { id: 'service_address', name: '送达地址确认书', prepare: '已按你的地址和电话预填', count: 1, keep: 0, sign: '签名并写日期', legal: '实务要求' },
    ];
    if (x.hasAgent) list.push({ id: 'power_of_attorney', name: '授权委托书', prepare: '已生成；律师代理还要律所公函', count: 2, keep: 0, sign: '委托人签名', legal: '委托代理时需要' });
    return list;
  }

  // 出门前（或上传前）自查清单
  function checklist(x) {
    const items = [
      '申请书签名了，日期写了',
      `申请书、证据清单、证据复印件各 ${x.copies.submit} 份`,
      '证据复印件按清单顺序排好、写了页码',
      '身份证原件和复印件都带上',
      '企业登记信息打印页',
      '送达地址确认书签好名',
      '证据原件自己留好（开庭要带），不要交给仲裁委',
    ];
    if (x.hasRecording) items.push('录音证据：刻录光盘或存 U 盘，并附文字稿');
    if (x.hasAgent) items.push('授权委托书 2 份（代理人身份证复印件）');
    items.push('到窗口后索要收件回执，拍照留存');
    return items;
  }

  // 提交后的时间线。s = { preApplied, reviewPassed, sentOrChecked, submitted, accepted, evidenceDeadline, hearing, awardReceived, finalAward }
  // routeType：online_then_mail（网上预受理再邮寄）、online_then_window（网上预申请再去窗口）时，正式提交前多出审核、寄出或到窗口几个节点
  function timeline(s, routeType) {
    const out = [];
    if (!s) return out;
    const pre = routeType === 'online_then_mail' || routeType === 'online_then_window';
    if (pre && s.preApplied) {
      const mail = routeType === 'online_then_mail';
      out.push({ key: 'pre', date: s.preApplied, title: mail ? '已网上提交预受理' : '已网上提交预申请', note: '记下预受理号或申请编号，留意短信和平台消息。', law: '' });
      const reviewBy = addWorkdays(s.preApplied, 5);
      out.push({ key: 'review', date: s.reviewPassed || reviewBy, due: !s.reviewPassed, title: s.reviewPassed ? '审核通过' : `大约 ${reviewBy} 前出审核结果`, note: s.reviewPassed ? (mail ? '按通知把纸质材料寄出，没通知可以寄之前不要寄。' : '按通知带身份证原件和书面材料去窗口核对。') : '广州、福建写明 5 个工作日内审核，其他地方以通知为准。过了还没消息，打电话问。', law: '' });
      if (s.reviewPassed) {
        const by = addWorkdays(s.reviewPassed, 5);
        out.push({ key: mail ? 'mail' : 'window', date: s.sentOrChecked || by, due: !s.sentOrChecked, title: s.sentOrChecked ? (mail ? '已寄出纸质材料' : '已到窗口核对') : (mail ? `${by} 前寄出纸质材料` : `${by} 前去窗口核对`), note: mail ? '用 EMS 或顺丰，保留单号。对方签收、审核通过那天才算申请日，寄出后几天打电话确认。' : '核对通过后拿到受理通知，把日期填到「提交日期」或「受理日期」。', law: '' });
      }
    }
    // 深圳区级案件：平台选邮寄递交，提交后 5 个自然日内寄，20 天没收到自动失效（没有先审核这一步）
    if (routeType === 'online_mail' && s.preApplied) {
      out.push({ key: 'pre', date: s.preApplied, title: '已在平台提交申请（邮寄递交）', note: '记下申请编号，留意短信和平台消息。', law: '' });
      const by = addDays(s.preApplied, 5);
      out.push({ key: 'mail', date: s.sentOrChecked || by, due: !s.sentOrChecked, title: s.sentOrChecked ? '已寄出证据和证据清单' : `${by} 前寄出证据和证据清单`, note: `用 EMS 或顺丰，保留单号，不要用同城急送或跑腿。寄出后一周没消息，打电话给对应的仲裁庭确认收到没有。仲裁机构到 ${addDays(s.preApplied, 20)} 还没收到的，这次申请自动失效，要重新申请。`, law: '' });
    }
    if (!s.submitted) return out;
    out.push({ key: 'submitted', date: s.submitted, title: '已提交申请', note: '收好收件回执。材料不齐的，仲裁委会当场或 5 个工作日内一次性告诉你要补什么。', law: '办案规则第 29 条' });
    const acceptBy = addWorkdays(s.submitted, 5);
    out.push({ key: 'accept', date: s.accepted || acceptBy, due: !s.accepted, title: s.accepted ? '已受理' : `最晚 ${acceptBy} 前决定是否受理`, note: s.accepted ? '受理后 5 日内向公司送达申请书副本，公司 10 日内答辩。' : '收到申请 5 个工作日内决定（补正的从补齐之日起算）。不予受理或逾期未决定的，可以直接向法院起诉。', law: '调解仲裁法第 29 条；办案规则第 30、33 条' });
    if (s.evidenceDeadline) out.push({ key: 'evidence', date: s.evidenceDeadline, due: true, title: '举证期限截止', note: '在这天前补交证据；要增加或变更请求也要在这之前。', law: '办案规则第 15、44 条' });
    else if (s.accepted) out.push({ key: 'evidence', date: null, title: '举证期限', note: '以受理通知书上写的为准，收到后填进来。', law: '办案规则第 15 条' });
    if (s.hearing) {
      out.push({ key: 'postpone', date: shiftWorkdays(s.hearing, -3), due: true, title: '要申请延期开庭的最后一天', note: '确实去不了，要在开庭 3 日前申请延期。', law: '办案规则第 39 条' });
      out.push({ key: 'hearing', date: s.hearing, due: true, title: '开庭', note: '必须到庭，带齐证据原件。无正当理由不到庭的，可以按撤回申请处理，而且不能再就同一事项申请。', law: '办案规则第 38、39 条' });
    }
    if (s.accepted) {
      out.push({ key: 'award', date: addDays(s.accepted, 45), due: true, title: '裁决期限', note: `受理之日起 45 日内结案；经批准可延长不超过 15 日（最晚 ${addDays(s.accepted, 60)}）。补正、中止等期间不计入。逾期未裁决的可以向法院起诉。`, law: '调解仲裁法第 43 条' });
    }
    if (s.awardReceived) {
      out.push({ key: 'sue', date: addDays(s.awardReceived, 15), due: true, title: '不服裁决的起诉期限', note: s.finalAward ? '一裁终局：你不服的，收到裁决书 15 日内向法院起诉；公司只能在 30 日内向中级法院申请撤销。' : '非终局裁决：双方都可以在收到裁决书 15 日内向法院起诉，过期不起诉裁决生效。', law: '调解仲裁法第 47—50 条' });
      if (s.finalAward) out.push({ key: 'revoke', date: addDays(s.awardReceived, 30), title: '公司申请撤销的期限', note: '过了这天公司没申请撤销，裁决就稳了。', law: '调解仲裁法第 49 条' });
      out.push({ key: 'enforce', date: null, title: '申请强制执行', note: '裁决生效后公司不履行的，向法院申请强制执行。', law: '调解仲裁法第 51 条' });
    }
    return out;
  }
  // 往前或往后数工作日（负数往前）
  function shiftWorkdays(s, n) {
    if (n >= 0) return addWorkdays(s, n);
    let t = d(s).getTime(), left = -n;
    while (left > 0) { t -= DAY; if (isWorkday(t)) left--; }
    return iso(t);
  }

  // 日历文件（.ics），每个有日期的节点一个全天事件
  function ics(events, title) {
    const esc = s => String(s || '').replace(/[\\;,]/g, m => '\\' + m).replace(/\n/g, '\\n');
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//labor-arbitration-demo//CN', 'CALSCALE:GREGORIAN'];
    events.filter(e => e.date).forEach((e, i) => {
      const day = e.date.replace(/-/g, '');
      lines.push('BEGIN:VEVENT', `UID:${title || 'case'}-${e.key}-${i}@demo`, `DTSTAMP:${day}T000000Z`, `DTSTART;VALUE=DATE:${day}`, `SUMMARY:${esc((title ? title + '：' : '') + e.title)}`, `DESCRIPTION:${esc(e.note)}`, 'BEGIN:VALARM', 'TRIGGER:-P1D', 'ACTION:DISPLAY', `DESCRIPTION:${esc(e.title)}`, 'END:VALARM', 'END:VEVENT');
    });
    lines.push('END:VCALENDAR');
    return lines.join('\r\n');
  }

  // ---------- ④ 开庭当天：庭审一般顺序（固定流程，纯代码；各仲裁庭可能略有调整，待律师审校） ----------
  function hearingSteps(x) {
    const ev = (x && x.evidence) || [];
    return [
      { title: '核对身份、宣布纪律', tip: '带身份证原件。仲裁员会问你是否申请回避：没有特殊情况说「不申请」。', law: '调解仲裁法第 33 条' },
      { title: '你陈述请求和理由', tip: '照申请书念请求事项，每项金额和申请书一致。事实部分按时间顺序说：哪天入职、工资多少、哪天怎么被辞退。', law: '' },
      { title: '公司答辩', tip: '对方说的时候不要打断，把不对的地方记下来，轮到你时逐条回应。', law: '' },
      { title: '举证、质证', tip: ev.length ? `按证据清单顺序出示原件：${ev.join('、')}。对公司的证据，只回答三件事：是不是真的、和本案有没有关系、能不能证明它想证明的。看不清或没见过的，说「对真实性不认可」。` : '按证据清单顺序出示原件。对公司的证据，只回答三件事：是不是真的、和本案有没有关系、能不能证明它想证明的。', law: '调解仲裁法第 6、39 条' },
      { title: '仲裁员提问、双方辩论', tip: '如实回答，记不清就说记不清，不要猜日期和金额。开庭问答准备见上面。', law: '' },
      { title: '最后陈述', tip: '一句话就够：「坚持仲裁请求，请依法支持。」', law: '调解仲裁法第 38 条' },
      { title: '调解', tip: '仲裁员会问愿不愿调解。可以听公司开价，不当场决定也行；同意调解要看清金额和付款日期，签收调解书后就生效。', law: '调解仲裁法第 42 条' },
      { title: '核对笔录、签字', tip: '逐页看笔录，记错的要求改正再签。', law: '调解仲裁法第 40 条' },
    ];
  }

  // ---------- ⑤ 结果与执行（纯代码；依据调解仲裁法第 42、47、50、51 条，民事诉讼法申请执行期间二年；待律师审校） ----------
  function addMonths(s, n) { const x = d(s); x.setUTCMonth(x.getUTCMonth() + n); return iso(x); }
  const round2 = n => Math.round(n * 100) / 100;
  // 每项请求结果：支持 / 部分支持 / 驳回（由金额比对得出，不交给模型）
  function itemResult(claimed, awarded) {
    if (awarded == null || awarded === '') return null;
    const a = +awarded;
    if (!(a > 0)) return 'rejected';
    if (claimed == null || claimed === '' || a >= +claimed - 0.5) return 'full';
    return 'partial';
  }
  // o = { kind: 'award'|'mediation', received（收到裁决书 / 签收调解书的日期）, finalAward, payDays（文书写的「生效后 N 日内支付」）,
  //       items: [{ id, title, claimed, awarded }], paid（已收到的钱）, sued（对方或自己已起诉） }
  function outcome(o, today) {
    const items = (o.items || []).map(i => ({ ...i, result: itemResult(i.claimed, i.awarded) }));
    const awarded = round2(items.reduce((s, i) => s + (+i.awarded > 0 ? +i.awarded : 0), 0));
    const claimed = round2(items.reduce((s, i) => s + (+i.claimed > 0 ? +i.claimed : 0), 0));
    const paid = +o.paid > 0 ? +o.paid : 0;
    const unpaid = round2(Math.max(0, awarded - paid));
    const out = { items, awarded, claimed, paid, unpaid, effective: null, payBy: null, enforceBy: null, stage: 'none', steps: [] };
    if (!o.kind || !o.received) return out;
    // 什么时候生效
    if (o.kind === 'mediation') { out.effective = o.received; out.effectiveNote = '调解书双方签收后生效（调解仲裁法第 42 条）'; }
    else if (o.finalAward) { out.effective = o.received; out.effectiveNote = '终局裁决作出之日生效（调解仲裁法第 47 条），这里按你收到的日期算。你不服的仍可在 15 日内起诉；公司只能 30 日内向中级法院申请撤销'; out.sueBy = addDays(o.received, 15); }
    else { out.sueBy = addDays(o.received, 15); out.effective = addDays(o.received, 16); out.effectiveNote = `收到裁决书 15 日内双方都没起诉，${out.effective} 起生效（调解仲裁法第 50 条）`; }
    out.payBy = +o.payDays > 0 ? addDays(out.effective, +o.payDays) : out.effective;
    // 申请强制执行的期间二年，从文书规定的履行期间最后一日起算
    out.enforceBy = addMonths(out.payBy, 24);
    if (o.sued) { out.stage = 'sued'; out.steps.push('已经起诉的，裁决不生效，案子转到法院一审。收到法院传票后按传票时间到庭，仲裁阶段的证据和材料都能继续用。'); return out; }
    if (o.kind === 'award' && !o.finalAward && today < out.effective) {
      out.stage = 'wait_effective';
      out.steps.push(`看一下每项结果：不服的，${out.sueBy} 前向法院起诉（劳动争议案件受理费每件 10 元）；服的，什么都不用做，等它 ${out.effective} 生效。`);
      if (items.some(i => i.result === 'rejected' || i.result === 'partial')) out.steps.push('有请求被驳回或少判了。要不要起诉，建议拿着裁决书问一次法律援助（12348），起诉后整个裁决都不生效，公司也可能反过来多争。');
      return out;
    }
    if (awarded > 0 && unpaid === 0) { out.stage = 'done'; out.steps.push('钱已经全部到账，案子结束。保留好裁决书或调解书、转账记录。'); return out; }
    if (today <= out.payBy) { out.stage = 'wait_pay'; out.steps.push(`公司应在 ${out.payBy} 前付清。到期还没付的，回到这里一键生成强制执行申请书。`); return out; }
    out.stage = 'enforce';
    out.steps.push(`公司过了付款期限还欠 ${unpaid} 元，可以向法院申请强制执行，${out.enforceBy} 前都可以申请（两年）。`);
    return out;
  }
  // 强制执行要带的材料
  function enforceMaterials(o) {
    const list = [
      '强制执行申请书（已生成，签名）',
      o.kind === 'mediation' ? '仲裁调解书原件和复印件' : '仲裁裁决书原件和复印件',
      ...(o.kind === 'award' && !o.finalAward ? ['裁决书生效证明（向仲裁委申请开具；部分法院不要求，先电话问）'] : []),
      '你的身份证原件和复印件',
      '公司的企业登记信息打印页（国家企业信用信息公示系统查询）',
      '公司财产线索（选填）：公司开户银行和账号、名下车辆或房产、正在合作的客户',
    ];
    return list;
  }

  // 裁决书 / 调解书照片：模型只抄字（三明治架构的输入端），代码校验并对到请求上
  function awardPrompt() {
    return `这是劳动仲裁裁决书或调解书的照片（可能有多页）。只抄写文书上写着的内容，输出 JSON，看不清或没写的字段不要输出，不要计算、不要相加：
{"kind": "award"（裁决书）| "mediation"（调解书）,
 "date": 文书落款日期 YYYY-MM-DD,
 "final": 裁决书写明「终局裁决」或「本裁决为终局裁决」时 true，写明可以向法院起诉时 false,
 "case_no": 案号原文,
 "pay_days": 写明「生效之日起 N 日内支付」时的 N（数字）,
 "items": [{"title": 裁决主文或调解协议每一项的名称（如 违法解除劳动合同赔偿金、二倍工资差额、工资）, "amount": 这一项写明的金额数字；写明驳回的项 amount 为 0}]}`;
  }
  const AWARD_MATCH = [
    ['illegal_termination', /赔偿金|违法解除/], ['notice_pay', /代通知|额外.*一个月/], ['economic_compensation', /经济补偿|补偿金/],
    ['double_wage', /二倍|双倍/], ['unpaid_wages', /工资|劳动报酬/],
  ];
  function readAward(r, claims) {
    if (!r || typeof r !== 'object') return null;
    const out = { awarded: {}, extra: [] };
    if (r.kind === 'award' || r.kind === 'mediation') out.kind = r.kind;
    if (/^\d{4}-\d{2}-\d{2}$/.test(r.date || '')) out.date = r.date;
    if (typeof r.final === 'boolean') out.final = r.final;
    if (r.case_no) out.caseNo = String(r.case_no).slice(0, 60);
    if (+r.pay_days > 0 && +r.pay_days <= 90) out.payDays = Math.round(+r.pay_days);
    const ids = (claims || []).map(c => c.id);
    for (const it of Array.isArray(r.items) ? r.items : []) {
      const amt = +String(it && it.amount != null ? it.amount : '').replace(/[,，元\s]/g, '');
      const title = String((it && it.title) || '').slice(0, 40);
      if (!title || isNaN(amt) || amt < 0) continue;
      const hit = AWARD_MATCH.find(([, re]) => re.test(title));   // 先认名称，再看这项是不是你请求过的
      if (hit && ids.includes(hit[0]) && out.awarded[hit[0]] == null) out.awarded[hit[0]] = amt;
      else out.extra.push({ title, awarded: amt });
    }
    return out.kind || out.date || Object.keys(out.awarded).length || out.extra.length ? out : null;
  }

  // ---------- ⑥ 断点续办（纯代码）：打开时提示上次停在哪、下一步、离截止还有几天 ----------
  // 借鉴英国 Yerty 的数据：被驳回的劳动案件多数是当事人中途放弃，所以重新打开时主动把人接回来。
  const RESUME_NEXT = {
    P1: '把事情说完，我接着问', P2: '勾选要主张的请求', P3: '确认工资等参数，算出金额', P4: '看完报告，补正证据',
    P5: '上传证据', P6: '填完申请书并导出', P7: '打印整套材料', P8: '把材料交到仲裁委', P9: '按时间线准备开庭', P10: '登记裁决结果，跟进付款',
  };
  // c = 保存的案件；x = { today, limitation（engine.analyze 算出的 { deadline, expired }） }
  function resume(c, x) {
    if (!c || !(c.chat || []).some(m => m.role === 'user')) return null;
    const today = x && x.today;
    const out = { page: c.page || 'P1', next: RESUME_NEXT[c.page] || RESUME_NEXT.P1, daysLeft: null, deadline: null };
    const sub = c.submission || {};
    if (sub.submitted) {
      // 已提交：下一步取时间线上最近一个还没到的期限
      const due = timeline(sub).filter(e => e.due && e.date && (!today || e.date >= today)).sort((a, b) => a.date < b.date ? -1 : 1)[0];
      if (due) { out.next = due.title; out.deadline = due.date; out.daysLeft = today ? Math.round((d(due.date) - d(today)) / DAY) : null; out.kind = 'timeline'; }
      return out;
    }
    const lim = x && x.limitation;
    if (lim && !lim.expired && (c.facts || {}).separation !== 'still_employed') {
      out.deadline = lim.deadline; out.daysLeft = today ? Math.round((d(lim.deadline) - d(today)) / DAY) : null; out.kind = 'limitation';
    }
    return out;
  }

  // ---------- ⑦ 求助摘要（纯代码）：带去法律援助、工会、律师，不用把事情重讲一遍 ----------
  // 借鉴 LawTalk、典典等「交给真人」的环节。只用信息链里已有的数据；不放身份证号、手机号、住址。
  // x = { company, city, arbitration, facts: [[label, value]], claims: [{ title, tier, amount, formula, disputes, toSolid }], total,
  //       pending（参数还没确认）, evidence: [名称], eligibility: [{ label, status, note }], events: [{ date, title }], ruleVersion, today }
  const HELP_CHANNELS = [
    '法律援助：拨 12348 或到当地公共法律服务中心。经济困难的可以申请免费律师，具体条件以当地为准。',
    '工会：职工服务热线 12351，可以咨询，也可以申请工会法律援助' + (!(root.LA && root.LA.flags) || root.LA.flags.on('P19') ? '；也可以在「全总线上服务平台」的「调解·法援」模块网上申请调解或法律援助，不是工会会员也能申请（2026-11-16 全国上线）。' : '。'),   // 变量 P19
    '人社：12333，问仲裁流程、受理范围和去哪交。',
    '律师：带上这份摘要，咨询时不用从头讲。',
  ];
  function helpSummary(x) {
    const blocks = [{ text: '劳动争议案情摘要', bold: true, size: 32, align: 'center' }];
    blocks.push({ text: `整理日期 ${x.today || ''}${x.city ? ' · 工作地 ' + x.city : ''}${x.company ? ' · 对方 ' + x.company : ''}` });
    if (x.arbitration) blocks.push({ text: `管辖：${x.arbitration}` });
    blocks.push({ label: '一、基本事实', text: '' });
    (x.facts || []).filter(r => r[1] && r[1] !== '未填').forEach(r => blocks.push({ text: `${r[0]}：${r[1]}` }));
    blocks.push({ label: '二、打算主张的请求', text: '' });
    if (!(x.claims || []).length) blocks.push({ text: '还没选定请求。' });
    (x.claims || []).forEach((c, i) => {
      const money = x.pending ? '金额待确认参数' : c.amount != null ? `${c.amount} 元` : '不涉及金额';
      blocks.push({ text: `${i + 1}. ${c.title}（${c.tier}）：${money}${!x.pending && c.formula ? '；' + c.formula : ''}` });
      (c.toSolid || []).forEach(t => blocks.push({ text: `   还差：${t}` }));
      (c.disputes || []).forEach(t => blocks.push({ text: `   争议点：${t}` }));
    });
    if (!x.pending && x.total != null) blocks.push({ text: `合计 ${x.total} 元（程序按法定标准计算，规则版本 ${x.ruleVersion || ''}，以仲裁委认定为准）` });
    blocks.push({ label: '三、手上的证据：', text: (x.evidence || []).length ? (x.evidence || []).join('、') : '还没整理' });
    const watch = (x.eligibility || []).filter(i => i.status === 'risk' || i.status === 'route');
    blocks.push({ label: '四、要注意：', text: watch.length ? '' : '暂未发现时效、劳动关系方面的风险。' });
    watch.forEach(i => blocks.push({ text: `${i.label}：${i.note}` }));
    if ((x.events || []).length) {
      blocks.push({ label: '五、进度', text: '' });
      x.events.filter(e => e.date).forEach(e => blocks.push({ text: `${e.date} ${e.title}` }));
    }
    blocks.push({ label: '我想问的问题：', text: '' });
    const asks = (x.claims || []).filter(c => c.tier !== '基本稳').map(c => `「${c.title}」${c.tier === '有争议' ? '有争议，能不能主张、怎么举证？' : '还缺证据，怎么补？'}`);
    asks.forEach(t => blocks.push({ text: '□ ' + t }));
    blocks.push({ text: '□ ______________________________' });
    blocks.push({ label: '免费求助渠道', text: '' });
    HELP_CHANNELS.forEach(t => blocks.push({ text: t }));
    return blocks;
  }

  const api = { addWorkdays, shiftWorkdays, eligibility, copies, materials, checklist, timeline, ics, hearingSteps, itemResult, outcome, enforceMaterials, awardPrompt, readAward, resume, helpSummary, HELP_CHANNELS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.LA = Object.assign(root.LA || {}, { procedure: api });
})(this);
