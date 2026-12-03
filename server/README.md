# 后端：案件数据池

用户在 H5 里勾选「保存本案到云端」后，信息链上的每一步都会写成事件存进来。数据结构见数据池设计文档。后端只负责存和取，不做法律判断，也不算钱。

| 表 | 存什么 |
| --- | --- |
| `cases` | 每个案件一行，存当前状态：城市、请求、环节、事实（不含身份信息）、隐私同意版本、是否允许用于改进 |
| `case_events` | 事件流，只能新增，数据库触发器禁止修改：AI 提取、用户修改/确认、代码计算（带规则版本）、程序节点 |
| `case_pii` | 当事人和对方公司信息，用 AES-256-GCM 整块加密 |

另外有两层保护：
- 万一身份证号、手机号混进了事件或事实里，入库前会被遮盖。
- 用户端不能写入律师复盘事件。

用户删除案件时，三张表里的记录一起删掉。

## 本地运行与测试

```bash
cd server && npm install
export DATABASE_URL=postgres://la:la@localhost/la DATA_KEY=$(openssl rand -base64 32)
npm run migrate && npm start          # 监听 127.0.0.1:8080
TEST_DATABASE_URL=postgres://la:la@localhost/la_test npm test
```

## 部署到阿里云轻量应用服务器

1. **买服务器**：选中国内地地域，系统选 Ubuntu 24.04，最低配置就够用。
2. **办备案**：在阿里云控制台用个人名义办 ICP 备案。网站名称取中性的，不要带「法律」「仲裁」。备案通过前域名不能解析到这台服务器。
3. **装软件**：安装 Node 22、PostgreSQL 16、Nginx。
4. **建库**：`sudo -u postgres createuser la -P && sudo -u postgres createdb la -O la`
5. **密钥**：执行 `openssl rand -base64 32` 生成 `DATA_KEY`，和 `DATABASE_URL` 一起写进 `/etc/labor-server.env`，再执行 `chmod 600`。密钥要另外保存一份到安全的地方。**密钥丢了，身份信息就解不开了。**
6. **启动**：用 systemd 运行 `node server.js`，配置里写 `EnvironmentFile=/etc/labor-server.env`。启动前先执行一次 `npm run migrate`。
7. **Nginx**：同一个域名下，`/` 指向仓库根目录（H5 静态文件），`/api/` 转发到 `127.0.0.1:8080`。HTTPS 证书用阿里云的免费证书。前后端同域名，所以不用设置 `ALLOWED_ORIGIN`。
8. **打开 H5 的云端保存**：把 `index.html` 里的 `window.LA_API_BASE = ''` 改成 `'/api'`。
9. **备份**：每天用 `pg_dump` 导出一次，传到同地域的 OSS。导出文件里的身份信息仍是密文。

## 还没做的

- **模型代理**：H5 现在调用的是 Claude 页面自带的模型接口，部署到自己的服务器后用不了，会退回关键词提取。下一步要在后端加一个 `/api/model` 接口转发到阿里云百炼，模型密钥只放在服务器上。这个接口要能通过配置替换模型。
- **自动清理**：结案约 1 年后自动删除身份信息。
- **其他事件**：文书生成和风险提醒事件，以及律师复盘后台。
