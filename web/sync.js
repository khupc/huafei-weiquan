// 保存到云端（可选）：用户勾选后，把信息链的每一步写成事件发给后端。
// 只在页面配置了后端地址（window.LA_API_BASE）时出现；没配置就和以前一样只存在本机。
// 身份信息（当事人、对方公司）单独发到 /pii，由后端加密；事件和事实里不带这些。
(function (root) {
  const CONSENT_VERSION = 'consent-v1';
  const PII_FACTS = ['company_name'];           // 事实里属于身份信息的字段，不进事件流

  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  // 按信息来源判断这一步是谁做的
  function kindOf(source) {
    const s = String(source || '');
    if (s === '你确认的') return { type: 'user_confirm', actor: 'user' };
    if (/^你(改|选)的$/.test(s)) return { type: 'user_edit', actor: 'user' };
    if (/计算|推算/.test(s)) return { type: 'code_calc', actor: 'code' };
    return { type: 'ai_extract', actor: 'ai' };
  }

  // 纯函数：sent 是上次发出去时的样子，cur 是现在的样子，返回要追加的事件
  function diff(sent, cur) {
    const events = [];
    const stage = cur.stage;
    for (const [field, to] of Object.entries(cur.facts || {})) {
      if (PII_FACTS.includes(field)) continue;
      const from = (sent.facts || {})[field];
      if (same(from, to)) continue;
      const source = (cur.sources || {})[field] || '';
      const k = kindOf(source);
      events.push({ ...k, stage, ...(k.actor === 'ai' && cur.model ? { model: cur.model } : {}), payload: { field, from: from === undefined ? null : from, to, source } });
    }
    if (cur.calc && cur.calc.claims.length && !same(sent.calc, cur.calc)) {
      events.push({ type: 'code_calc', actor: 'code', stage, rule_version: cur.ruleVersion, payload: cur.calc });
    }
    for (const [field, to] of Object.entries(cur.submission || {})) {
      if (to && !same((sent.submission || {})[field], to)) events.push({ type: 'procedure', actor: 'user', stage, payload: { field, to } });
    }
    // 结果回填：裁决/调解每项金额、被驳回的请求、没被采信的证据（用真实结果校准规则）
    if (cur.outcome && !same(sent.outcome, cur.outcome)) events.push({ type: 'outcome', actor: 'user', stage, rule_version: cur.ruleVersion, payload: cur.outcome });
    return events;
  }

  // 从页面状态里取出要比较的部分
  function view(st, calc, model, outcome) {
    const facts = Object.fromEntries(Object.entries(st.facts).filter(([k]) => !PII_FACTS.includes(k)));
    return {
      stage: st.page,
      facts, sources: st.sources, submission: st.submission, calc, ruleVersion: calc && calc.ruleVersion, model: model || '', outcome: outcome || null,
      pii: { applicant: st.app.applicant, respondent: st.app.respondent, agent: st.app.agent, company_name: st.facts.company_name || '' },
    };
  }

  function attach({ st, getCalc, getModel, getOutcome, watch, base, onError }) {
    if (!base) return null;
    const api = (method, path, body) => fetch(base + path, {
      method,
      headers: { 'content-type': 'application/json', ...(st.cloud && st.cloud.token ? { authorization: 'Bearer ' + st.cloud.token } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    }).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.status === 204 ? null : r.json(); });

    let timer = null, busy = false, again = false;
    async function flush() {
      if (!st.cloud || !st.cloud.on) return;
      if (busy) { again = true; return; }     // 正在发，发完再补一次
      busy = true;
      try {
        const c = st.cloud;
        if (!c.id) Object.assign(c, await api('POST', '/cases', { consent: { version: c.consent, improve: c.improve } }));
        const cur = JSON.parse(JSON.stringify(view(st, getCalc(), getModel && getModel(), getOutcome && getOutcome())));
        const events = diff(c.sent, cur);
        if (events.length) {
          await api('POST', `/cases/${c.id}/events`, {
            events,
            snapshot: { city: cur.facts.city || null, claims: cur.calc ? cur.calc.claims.map(x => x.id) : [], stage: cur.stage, facts: cur.facts },
          });
        }
        const piiChanged = !same(c.sent.pii, cur.pii);
        if (piiChanged) await api('PUT', `/cases/${c.id}/pii`, { data: cur.pii });
        if (events.length || piiChanged) c.sent = { facts: cur.facts, calc: cur.calc, submission: cur.submission, outcome: cur.outcome, pii: cur.pii };
      } catch (e) {
        if (onError) onError(e);            // 失败不丢：sent 没更新，下次改动时整批重发
      } finally {
        busy = false;
        if (again) { again = false; flush(); }
      }
    }
    // 最多每 1.5 秒发一次（不用防抖：对话进行中状态一直在变，防抖会一直推迟）
    watch(st, () => { if (!timer) timer = setTimeout(() => { timer = null; flush(); }, 1500); }, { deep: true });

    return {
      enable(improve) {
        st.cloud = { on: true, improve: !!improve, consent: CONSENT_VERSION, id: '', token: '', sent: { facts: {}, calc: null, submission: {}, pii: null } };
        return flush();
      },
      setImprove(improve) {
        if (!st.cloud) return Promise.resolve();
        st.cloud.improve = !!improve;
        return st.cloud.id ? api('PUT', `/cases/${st.cloud.id}/consent`, { improve: !!improve }) : Promise.resolve();
      },
      // 删掉云端的这个案件（案件、事件流、身份信息全部删除）
      remove(cloud) {
        if (!cloud || !cloud.id) return Promise.resolve();
        return fetch(`${base}/cases/${cloud.id}`, { method: 'DELETE', headers: { authorization: 'Bearer ' + cloud.token } });
      },
    };
  }

  const api = { CONSENT_VERSION, kindOf, diff, attach };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.LA = Object.assign(root.LA || {}, { sync: api });
})(this);
