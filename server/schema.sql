-- 案件数据池（设计见数据池设计文档第一、五节）
-- 原则：案件表存当前状态；事件流只增不改；身份信息单独一张表、整块加密。

create table if not exists cases (
  id              text primary key,                 -- 随机编号，不含姓名
  token_hash      text not null,                    -- 用户访问凭证的 sha256，不存明文
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  city            text,
  claims          text[] not null default '{}',     -- 请求类型，一案可多项
  stage           text,                             -- 当前环节
  facts           jsonb not null default '{}',      -- 当前事实（不含身份信息）
  consent_version text not null,                    -- 用户同意的是哪一版隐私条款
  consent_improve boolean not null default false,   -- 是否允许脱敏后用于改进产品（单独勾选）
  status          text not null default 'open' check (status in ('open', 'closed'))
);

create table if not exists case_events (
  id             bigserial primary key,
  case_id        text not null references cases(id) on delete cascade,
  at             timestamptz not null default now(),
  type           text not null check (type in (
                   'ai_extract', 'user_edit', 'user_confirm', 'code_calc', 'doc_generate',
                   'risk_alert', 'procedure', 'outcome', 'lawyer_review')),
  actor          text not null check (actor in ('ai', 'user', 'code', 'lawyer')),
  stage          text,
  rule_version   text,
  model          text,
  prompt_version text,
  payload        jsonb not null
);
create index if not exists case_events_case_idx on case_events (case_id, id);

-- 事件流只增不改：禁止 UPDATE。删除只允许随案件一起级联删除（用户一键删除）。
create or replace function case_events_no_update() returns trigger as $$
begin
  raise exception 'case_events is append-only';
end;
$$ language plpgsql;
drop trigger if exists case_events_no_update on case_events;
create trigger case_events_no_update before update on case_events
  for each row execute function case_events_no_update();

-- 身份信息：姓名、身份证号、电话、地址、对方公司信息，AES-256-GCM 加密后整块存
create table if not exists case_pii (
  case_id    text primary key references cases(id) on delete cascade,
  data       bytea not null,
  updated_at timestamptz not null default now()
);
