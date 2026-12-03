// 纯函数：加密、凭证、身份信息兜底遮盖、入参校验。不碰数据库，方便单测。
const crypto = require('node:crypto');

// DATA_KEY：32 字节密钥的 base64，只放在服务器环境变量里，不进代码仓库、不进数据库
function loadKey(b64) {
  const key = Buffer.from(b64 || '', 'base64');
  if (key.length !== 32) throw new Error('DATA_KEY 必须是 32 字节密钥的 base64（openssl rand -base64 32）');
  return key;
}

// 格式：12 字节 IV + 16 字节校验标签 + 密文
function encrypt(key, obj) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]);
}

function decrypt(key, buf) {
  const d = crypto.createDecipheriv('aes-256-gcm', key, buf.subarray(0, 12));
  d.setAuthTag(buf.subarray(12, 28));
  return JSON.parse(Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString('utf8'));
}

const newId = () => 'LA-' + crypto.randomBytes(5).toString('hex').toUpperCase();
const newToken = () => crypto.randomBytes(32).toString('base64url');
const hashToken = t => crypto.createHash('sha256').update(String(t)).digest('hex');
function tokenMatches(token, hash) {
  const a = Buffer.from(hashToken(token), 'hex'), b = Buffer.from(String(hash), 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// 兜底：事件和事实里不该有身份信息（前端已经分开存），万一混进来，入库前遮掉
const ID_RE = /(?<!\d)\d{6}(19|20)\d{2}(0[1-9]|1[0-2])\d{2}\d{3}[\dXx](?!\d)/g;
const PHONE_RE = /(?<!\d)1[3-9]\d{9}(?!\d)/g;
function maskText(s) {
  return s.replace(ID_RE, m => m.slice(0, 3) + '*'.repeat(m.length - 7) + m.slice(-4))
          .replace(PHONE_RE, m => m.slice(0, 3) + '****' + m.slice(-4));
}
function maskDeep(v) {
  if (typeof v === 'string') return maskText(v);
  if (Array.isArray(v)) return v.map(maskDeep);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, maskDeep(x)]));
  return v;
}

const TYPES = ['ai_extract', 'user_edit', 'user_confirm', 'code_calc', 'doc_generate', 'risk_alert', 'procedure', 'outcome', 'lawyer_review'];
const ACTORS = ['ai', 'user', 'code', 'lawyer'];
const str = (v, max = 200) => (v == null ? null : String(v).slice(0, max));

// 校验一条事件，返回可入库的行；不合格返回 null
function cleanEvent(e) {
  if (!e || !TYPES.includes(e.type) || !ACTORS.includes(e.actor)) return null;
  if (e.actor === 'lawyer' || e.type === 'lawyer_review') return null; // 律师复盘走内部后台，不从用户端写
  if (!e.payload || typeof e.payload !== 'object') return null;
  return {
    type: e.type, actor: e.actor, stage: str(e.stage, 20),
    rule_version: str(e.rule_version, 40), model: str(e.model, 80), prompt_version: str(e.prompt_version, 40),
    payload: maskDeep(e.payload),
  };
}

module.exports = { loadKey, encrypt, decrypt, newId, newToken, hashToken, tokenMatches, maskText, maskDeep, cleanEvent, TYPES, ACTORS };
