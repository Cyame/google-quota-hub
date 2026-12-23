# Google 额度中心（Google Quota Hub）

一个专为 **Google Antigravity** 打造的 MCP App 插件 + **Chrome / Firefox / Zen 同步扩展（`v1.5.6`）**，帮你在一个面板内统一追踪 **Google AI Pro / AI Ultra / Free** 会员全系权益与真实余额：

- **赠金与云账单**：Google Developer Program 每月 $10 Cloud 赠金（含本月领取状态与到期日）、GCP Free Credit / 通用赠金与预算
- **Gemini & AI Studio**：Gemini 网页端会员状态、5 小时 + 每周双窗口追踪、AI Studio RPD / RPM / TPM 速率
- **开发与科研算力**：Google Colab 算力单元（CU）、Jules 云端异步编程代理、Google Antigravity、Android Studio 内置 Gemini
- **AI 创意媒体**：Google Flow / Flow Music Credits、额外 AI Credits、Google Photos AI 创作
- **生态与存储**：Google One 云端总存储容量（Drive / Photos / Gmail 拆分）、家庭共享池、Gemini Notebook（原 NotebookLM）、Chrome Auto browse

---

## 一、哪些会自动同步？哪些需要手动记录？

本工具**不伪造任何私有 API 或虚假演示数字**，所有初始卡片用量默认均为 `0`（待同步）：

| 同步方式 | 涵盖项目 | 说明 |
| --- | --- | --- |
| **浏览器扩展自动采集** (`browser_sync`) | Google One 存储 & 方案、Colab CU、Developer Program $10 赠金、GCP 赠金页、Google Flow / Flow Music、Gemini 网页端、NotebookLM、Jules | 利用你在浏览器中已登录的 Google 会话，本地回环推送至 `127.0.0.1:47921` |
| **GCP 官方 API 同步** (`api_sync`，可选) | Google AI Studio 今日 RPD / RPM、GCP 月度预算 | 需本机配置 GCP Project ID 与 `gcloud auth application-default login` |
| **手动追踪 / 快速导入** (`manual` / `local_import`) | Gemini Deep Research、Gemini 图像/视频、Android Studio、Chrome Auto browse、Workspace Gemini、Photos AI | Google 官方未在网页提供剩余次数查询，支持面板内 `+`/`-`/`校准` 或粘贴文本导入 |

> 不需要的卡片可以直接点击卡片右下角 **「编辑」→「删除此项」** 精简面板。

---

## 二、隐私、授权与数据流向说明

1. **不需单独授权 Google 账号（无第三方 OAuth）**
   - 扩展复用当前浏览器的 Google 登录态。全量同步时会在后台打开官方页面读取可见余额，采集后关闭标签页。默认需手动触发。
   - 默认使用 `storage`、`tabs`、`alarms`、`scripting`。Firefox / Zen 仅在点击「绑定当前容器」时请求可选的 `cookies` 权限，以便通过 `tabs.create` 指定容器。该权限有能力访问授权站点的 Cookie，扩展只使用标签页的 `cookieStoreId`，不调用 Cookie 读写接口。
   - 仅当你主动启用「可选 GCP 官方 API 同步」时，才需要在本机通过 Google 官方 CLI（`gcloud auth application-default login`）直连 Google Cloud 官方接口。
2. **零云端服务端，数据 100% 留在本机**
   - 本项目**没有任何远程服务器、中转服务或统计埋点**。
   - 完整数据流向：`本机浏览器中的官方页面可见文本` → `仅限本机回环 http://127.0.0.1:47921`（强制校验本机随机生成的 32 位 `X-Quota-Hub-Token`，且仅放行扩展 Origin）→ `本机 state.json`。
3. **开源透明可自查**
   - Chrome 清单中的本机权限为 `http://127.0.0.1:47921/*`。Firefox 的匹配模式不支持指定端口，生成的清单使用 `http://127.0.0.1/*`，扩展仍连接本机 47921 端口。

---

## 三、环境要求

- **Node.js** `>= 20.0.0`，以及 **npm** `>= 10`（默认）或支持锁文件 v9 的 **pnpm**（请使用与 Node.js 版本兼容的版本）
- 仅内嵌面板需要支持 MCP Apps 的 **Google Antigravity**
- 浏览器同步任选 **Chrome**、**Firefox 140+** 或基于 Gecko 140+ 的 **Zen**

---

## 独立浏览器面板

在仓库目录运行以下命令，无需安装 Antigravity 插件。

```bash
pnpm install --frozen-lockfile
pnpm run build
pnpm dashboard
```

打开 [本机额度中心](http://127.0.0.1:47921/)。网页和浏览器扩展共用同一服务，默认只监听 IPv4 回环地址。请避免同时运行占用该端口的 MCP 插件或其他面板实例。启动命令持续占用前台，退出后服务停止。

独立运行默认使用 `~/.gemini/data/google-quota-hub`，可用 `node dist/server/index.js --web --data-dir="/绝对路径"` 指定独立目录。迁移时先停止旧实例，保留原目录的 `state.json` 和 `bridge-token.txt`，仅复制到空目录。打开面板「设置 → 浏览器扩展配对」复制 Token。Firefox / Zen 长期安装请在 `about:addons` 的齿轮菜单选择「从文件安装附加组件」，使用 [Mozilla 签名的 XPI](https://extensionworkshop.com/documentation/publish/install-self-distributed/)。

独立面板可见时，每 5 分钟通过官方 [Antigravity CLI](https://antigravity.google/docs/cli/commands/usage/) 的 `agy usage --json` 查询模型组用量。先在终端用 `agy login` 登录同一账号。主卡优先显示 Gemini 模型组的 5 小时和每周用量，其他有完整数据的模型组另列。查询失败时保留上次快照。GCP 同步和浏览器扩展全量同步相互独立。

如需通过本地代理查询 Antigravity，将项目根目录的 `quota-hub.example.json` 复制为 `quota-hub.local.json`，设置 `agyProxy`，例如 `{"agyProxy":"http://127.0.0.1:7897"}`。只支持回环 HTTP(S) 代理。面板每次启动 `agy` 前读取该文件，设置子进程的 HTTP/HTTPS 代理并排除 localhost、127.0.0.1 和 ::1。未设置时继承原环境。独立部署副本可将其根目录下的同名文件链接到仓库内的本地配置。配置文件不提交 Git，也不打入扩展包。

浏览器扩展 1.5.6 从 [Google One 点数活动](https://one.google.com/ai/activity) 读取 AI 点数，从 [Flow](https://flow.google.com/) 头像菜单读取 Flow 点数和重置时间，从 [Gemini 用量限额](https://gemini.google.com/usage) 读取两档百分比和重置时间。待同步表示未取得数据。仅检测到余额时不推算消耗。如后台未找到 Flow 头像，开启扩展的自动同步，在已绑定的容器中新开 Flow 首页，手动点击头像并保持菜单打开几秒。

JPY 和 CNY 可能都显示为 ¥。扩展优先采用金额的币种代码，其次看明确标注的账单币种或结算国家。缺少这些信息时，扩展会把当前结算账号编号随相关赠金发给本机，服务只在本机数据目录的 `billing-currencies.json` 查找对应币种，例如 `{"AAAAAA-BBBBBB-CCCCCC":"JPY"}`。未匹配时保留未确认标记。美元参考值按赠金剩余比例计算。构建后运行 `node --test scripts/test-*.mjs` 测试。

## 四、Antigravity 插件安装

先克隆仓库：

```bash
git clone https://github.com/suziiiiii/google-quota-hub.git
cd google-quota-hub
```

### Windows（PowerShell）

```powershell
.\install.ps1
```

### macOS / Linux

```bash
chmod +x install.sh
./install.sh
```

以上命令默认使用 npm。改用 pnpm 时，直接执行 `bash install.sh pnpm`（macOS / Linux）或 `.\install.ps1 pnpm`（Windows），无需先执行 npm 命令。建议同一工作目录只使用一种包管理器。

脚本会构建服务端、单文件 UI 和 Firefox 扩展，并将插件部署到 `~/.gemini/config/plugins/google-quota-hub/`。安装脚本会把部署副本 `mcp_config.json` 中的 `command` 改为本次安装解析到的 Node 绝对路径，这样从图形界面启动的 Antigravity 即使没有加载 mise / nvm 等交互式 shell 环境，也能正常启动插件。如果之后切换或卸载了 Node，重新运行安装脚本即可。两种包管理器分别使用 `package-lock.json` 和 `pnpm-lock.yaml`，修改依赖时请同步更新两份锁文件。

<details>
<summary>手动安装步骤（展开查看）</summary>

```bash
npm install
npm run build
```

1. 创建目录 `~/.gemini/config/plugins/google-quota-hub/`
2. 复制 `plugin.json`、`mcp_config.json`、`package.json`、`package-lock.json`、`assets/`、`skills/`、`dist/` 到该目录
3. 将 `mcp_config.json` 中的 `"command": "node"` 改为当前 Node 的绝对路径（`command -v node` 或 PowerShell `(Get-Command node).Source`）
4. 进入目标目录运行 `npm ci --omit=dev`

</details>

---

## 五、加载浏览器扩展与配对

1. **重启或刷新 Google Antigravity**，在侧边栏（`aux_pane`）或全局页面（`global`）打开 **「Google 额度中心」**。
2. 点击右上角 **「设置」** → **「3. 浏览器扩展配对」** → **「复制 Token」**（32 位十六进制密钥，仅保存在本地）。
3. 按浏览器选择一种加载方式：
   - **Chrome**：打开 `chrome://extensions/`，开启「开发者模式」，点击「加载已解压的扩展程序」，选择仓库的 `chrome-extension/`。
   - **Firefox / Zen**：打开 `about:debugging#/runtime/this-firefox`，点击「临时载入附加组件」，选择仓库的 `firefox-extension/manifest.json`。重启浏览器后需重新加载，长期安装需签名。若缺少站点权限，在 `about:addons` 中允许扩展访问相应站点和本机地址。
   - Firefox 产物由 Chrome 源码生成，勿直接修改。只构建扩展可运行 `pnpm run build:firefox` 或 `npm run build:firefox`，然后在调试页重新加载。默认巡检使用普通标签页。
   - **Zen 工作区有独立登录状态时**，在已登录 Google 的容器标签页打开扩展，点击「绑定当前容器」并授权。看到「已绑定容器 N」后再点「立即全量同步」。绑定后巡检固定用此容器，被动同步也只接受该容器的页面。切换工作区不会改变绑定。点击「解除绑定」可撤销可选权限，恢复普通标签页。更换容器不会删除本地面板上的历史数据。
4. 点击扩展图标 → 粘贴 Token → 点击 **「保存」**，看到绿色 **「已连接就绪」** 后点击 **「立即全量同步」**。
   > 默认仅在你手动点击 **「立即全量同步」** 时才会执行巡检与同步（启动巡检与浏览页被动同步默认关闭，避免一天多次开关浏览器反复触发；如需开启自动同步可在扩展弹窗勾选）。

---

## 六、防风控保护机制（`v1.5.2` 内置）

为避免高频打开 Google 页面引发代理异常或账号风控，浏览器扩展内置 **5 层保护**：

1. **冷却窗口强制拉长**：自动同步默认冷却 **3 小时（180 分钟）**，最低仅允许 **60 分钟**；手动点击「立即全量同步」强制 **至少间隔 10 分钟**。
2. **每日巡检次数上限**：每天最多执行 **4 次**全量后台巡检（按本地日期重置）。
3. **异常加载 / 限流自动熔断**：一旦检测到可见页面出现 `未能从 www.gstatic.com 加载`、`暂时屏蔽了您的账号或网络`、`HTTP 429` 或人机验证提示，**立即中止后续站点**并自动 **熔断暂停 2 小时**；修复网络/代理后可在扩展弹窗点击 **「解除保护」** 立即恢复同步。
4. **缓存账号直达 + 礼貌随机间隔**：记住已发现的 GCP 结算账号 ID 直达赠金页减少请求次数；站点切换加入 2.5~4.5 秒随机抖动间隔，网页被动同步按域名 60 秒节流。
5. **多币种与代理分流支持**：支持美元（`$` / `US$`）及日元（`¥` / `JP¥`）、欧元（`€`）、英镑（`£`）等本地结算区赠金采集（按比例折算并保留原币种余额）；使用分流代理时请确保 `*.gstatic.com` 与 `*.google.com` 走同一条稳定节点。

---

## 七、可选：启用 GCP 官方 API 同步

1. 本地安装 Google Cloud CLI 并登录 ADC：
   ```bash
   gcloud auth application-default login
   ```
2. 在目标项目中启用 `monitoring.googleapis.com`、`cloudbilling.googleapis.com`、`billingbudgets.googleapis.com`。
3. 在插件右上角 **「设置」** 填入 `GCP Project ID` 并保存，再点击顶部 **「立即同步」**。

---

## 八、常见问题排查

- **Antigravity 报错 `node is not installed or not on PATH`**：图形界面启动的 Antigravity 可能没有加载 mise / nvm 等版本管理器的交互式 shell PATH。重新运行安装脚本会把 Node 绝对路径写入部署目录的 `mcp_config.json`；修改后重启或重新加载插件即可。手动安装时也需要把 `command` 改为 Node 的绝对路径。
- **浏览器扩展显示「Token 未匹配」**：确认粘贴的是设置弹窗里的 **32 位十六进制 Token**（没有误粘文件夹路径或前后空格）。
- **Antigravity 内无法直接点「复制 Token」**：部分沙盒环境会限制剪贴板 API，点击后若提示「已选中，请按 Ctrl+C」，直接按 `Ctrl+C` 复制即可。
- **扩展里显示 `gstatic.com` 加载失败**：检查代理规则是否包含 `*.gstatic.com`，修好网络后可在扩展弹窗点击 **「解除保护」** 立即恢复同步（或等待熔断冷却结束）；历史已同步的额度数据不会丢失。

---

## 九、更新日志

- **`v1.5.6`（本地构建）** 识别 Gemini 中文重置时间，隔离 Google One 近期活动。Flow 余额缺失时，仅在本次巡检新建的后台标签页尝试展开明确标识的头像菜单。
- **`v1.5.5`（本地构建）** 查询 AI 和 Flow 点数活动、Gemini 用量百分比和账单币种。
- **`v1.5.4`（本地构建）** 修正存储分项、迎新赠金和 AI 点数识别，跳过 Flow、Gemini 无额度信息的页面。复制诊断时附带容器编号，隐藏结算账号、UUID、邮箱和网址参数。
- **`v1.5.3`** 支持 Firefox / Zen 绑定登录容器，等待 Google 账号页的短暂跳转。
- **`v1.5.2`（2026-12-12）**：默认切换为纯手动同步模式（仅点击「立即全量同步」时同步，避免频繁开关浏览器重复触发），并修复中途关闭浏览器导致冷却时间戳未落盘的问题。
- 完整更新说明请查看：[CHANGELOG.md](CHANGELOG.md)。

---

## 开源协议

本项目基于 [MIT License](LICENSE) 开源。
