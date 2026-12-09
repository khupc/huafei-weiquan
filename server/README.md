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

## 模型代理 `/api/model`

部署在自己的服务器上时，H5 的模型请求先发到后端，再由后端转发给大模型，模型密钥只放在服务器上。转发走 OpenAI 兼容接口，换模型只需要改环境变量：

| 环境变量 | 作用 | 默认 |
| --- | --- | --- |
| `MODEL_BASE_URL` | 接口地址 | 百炼 `https://dashscope.aliyuncs.com/compatible-mode/v1` |
| `MODEL_API_KEY` | 密钥（百炼控制台「API-KEY」里创建） | 不设就不能用模型，H5 退回关键词提取 |
| `MODEL_QUICK` | 快速档：提取事实、问答、风险提醒 | `qwen-flash` |
| `MODEL_DEFAULT` | 默认档：事实与理由、开庭准备、协商 | `qwen-plus` |
| `MODEL_VISION` | 看图：证据照片、回执 | `qwen3-vl-plus` |
| `MODEL_RATE_PER_HOUR` | 每个 IP 每小时最多调用多少次，防止额度被刷光 | `120` |

模型名以百炼控制台里实际能用的为准。免费额度用完后，可以换成智谱：`MODEL_BASE_URL=https://open.bigmodel.cn/api/paas/v4`，三档都填 `glm-4-flash`，看图档填智谱的视觉模型名。也可以换成硅基流动：`https://api.siliconflow.cn/v1`。换完之后先跑一遍测试题集。

后端不记录提示词的内容，出错时只记下模型名和错误码。AI 提取类事件会记下当时用的是哪个模型。

## 录音转写 `/api/asr`

用户在对话或证据页直接传录音时，浏览器先把录音解码、转成 16kHz 单声道，切成 3 分钟一段 WAV（`web/audio.js`），逐段发到这里；后端转给语音识别服务，拿回文字。文字再走 `/api/model` 抽事实、摘原话（原话由代码核对必须出现在文字稿里）。转写和整理分开，所以文字模型换成 DeepSeek 这类不会听音频的模型也照样能用。

| 环境变量 | 作用 | 默认 |
| --- | --- | --- |
| `ASR_PROVIDER` | `dashscope`：百炼（OpenAI 兼容的 chat/completions + input_audio）；`openai`：任何 OpenAI 式 `/audio/transcriptions` 上传接口 | `dashscope` |
| `ASR_BASE_URL` | 接口地址 | 百炼同 `MODEL_BASE_URL` |
| `ASR_API_KEY` | 密钥 | 百炼沿用 `MODEL_API_KEY`；换别家必须单独填，不会把百炼密钥发出去 |
| `ASR_MODEL` | 模型名 | 百炼 `qwen3-asr-flash` |
| `ASR_RATE_PER_HOUR` | 每个 IP 每小时最多转几段（每段 3 分钟） | `40` |

换服务的写法（改完先用一段录音试一下）：

- 智谱：`ASR_PROVIDER=openai ASR_BASE_URL=https://open.bigmodel.cn/api/paas/v4 ASR_MODEL=glm-asr`
- 硅基流动：`ASR_PROVIDER=openai ASR_BASE_URL=https://api.siliconflow.cn/v1 ASR_MODEL=FunAudioLLM/SenseVoiceSmall`
- 自己部署（Whisper / SenseVoice 的 OpenAI 兼容服务，录音不出服务器）：`ASR_PROVIDER=openai ASR_BASE_URL=http://127.0.0.1:9000/v1 ASR_MODEL=<服务里的模型名> ASR_API_KEY=任意值`
- OpenAI：`ASR_PROVIDER=openai ASR_BASE_URL=https://api.openai.com/v1 ASR_MODEL=gpt-4o-mini-transcribe`（境外服务，录音出境，正式上线前不建议）

**隐私**：录音只在内存里转发，不写磁盘、不进数据库、不记日志，出错时只记模型名和错误码。转出的文字回到用户手机，和其他案件记录一样只存在本机（勾了「保存到云端」才上服务器），删除案件时一起删掉。微信语音（amr/silk）浏览器解不了，页面会提示用户先「转文字」或导出成 m4a/mp3。

## 本地运行与测试

```bash
cd server && npm install
export DATABASE_URL=postgres://la:la@localhost/la DATA_KEY=$(openssl rand -base64 32)
npm run migrate && npm start          # 监听 127.0.0.1:8080
TEST_DATABASE_URL=postgres://la:la@localhost/la_test npm test
```

## 部署到阿里云轻量应用服务器

**省事的办法**：服务器买好以后，在阿里云控制台打开网页终端，切到 root，运行下面这条命令，下面第 3 到第 9 步就会自动完成：

```bash
curl -fsSL https://raw.githubusercontent.com/khupc/huafei-weiquan/main/server/install.sh -o install.sh && bash install.sh
```

脚本会问你要域名和百炼 API-KEY。

**国内服务器连不上 GitHub 时**（raw.githubusercontent.com 和 github.com 在阿里云上常常超时）：在自己电脑上下载仓库压缩包，用控制台的「上传文件」或 `scp` 传到服务器，解压到 `/opt/labor`（`index.html` 在这个目录下），再运行 `bash /opt/labor/server/install.sh`，脚本发现代码已在就不再下载；或者先把仓库导入 Gitee，再用 `LA_REPO=https://gitee.com/你的账号/huafei-weiquan.git bash install.sh` 指定地址。

手动部署的话，按下面的步骤来：

1. **买服务器**：选中国内地地域，系统选 Ubuntu 24.04，最低配置就够用。
2. **办备案**：在阿里云控制台用个人名义办 ICP 备案。网站名称取中性的，不要带「法律」「仲裁」。备案通过前域名不能解析到这台服务器。
3. **装软件**：安装 Node 22、PostgreSQL 16、Nginx。
4. **建库**：`sudo -u postgres createuser la -P && sudo -u postgres createdb la -O la`
5. **密钥**：执行 `openssl rand -base64 32` 生成 `DATA_KEY`，和 `DATABASE_URL`、`MODEL_API_KEY` 一起写进 `/etc/labor-server.env`，再执行 `chmod 600`。密钥要另外保存一份到安全的地方。**密钥丢了，身份信息就解不开了。**
6. **启动**：用 systemd 运行 `node server.js`，配置里写 `EnvironmentFile=/etc/labor-server.env`。启动前先执行一次 `npm run migrate`。
7. **Nginx**：同一个域名下，`/` 指向仓库根目录（H5 静态文件），`/api/` 转发到 `127.0.0.1:8080`。转发时要加上 `proxy_set_header X-Real-IP $remote_addr;`（限流按真实 IP 计算）和 `client_max_body_size 10m;`（上传证据照片要用）。HTTPS 证书用阿里云的免费证书。前后端同域名，所以不用设置 `ALLOWED_ORIGIN`。
8. **让 H5 用服务器**：把 `index.html` 里的 `window.LA_API_BASE = ''` 改成 `'/api'`，这样「保存到云端」和服务器模型就都打开了。
9. **备份**：每天用 `pg_dump` 导出一次，传到同地域的 OSS。导出文件里的身份信息仍是密文。

## 还没做的

- **话筒听写**：部署到自己的服务器后，页面自带的语音输入（话筒按钮）用不了，会隐藏；直接传录音走上面的 `/api/asr`。
- **自动清理**：结案约 1 年后自动删除身份信息。
- **其他事件**：文书生成和风险提醒事件，以及律师复盘后台。
