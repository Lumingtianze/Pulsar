# Pulsar - 自托管推送通知服务

Pulsar 是一个极简、高效、自托管的推送通知服务。它允许您通过简单的 HTTP 请求，将通知实时推送到您的设备上，无需依赖任何第三方服务。

项目由一个轻量级的 Rust 后端和一个现代化的 Vue 前端组成，支持 PWA (Progressive Web App)，提供原生应用般的体验和离线可用性。同时，增加了对 Cloudflare Workers 的支持，提供了 Serverless 部署选项。

[![Latest Release](https://img.shields.io/github/v/release/Lumingtianze/Pulsar)](https://github.com/Lumingtianze/Pulsar/releases)

---

## ✨ 项目特点

-   **完全自托管**: 所有数据和服务都掌握在自己手中，没有隐私担忧，没有订阅费用。
-   **极简高效**:
    -   **Rust 后端**: 基于 Actix Web 构建，编译为单个、微小（约 4MB）、无依赖的二进制文件，内存占用极低（< 10MB），性能卓越。
    -   **零依赖数据库**: 使用 `redb` 嵌入式键值数据库，无需安装或配置外部数据库服务。
    -   **Vue 3 前端**: 采用 Vite 构建的现代化单页应用，响应迅速，体验流畅。
-   **PWA 支持**:
    -   可将前端应用“安装”到桌面或手机主屏幕，实现即时访问。
    -   **离线优先**: Service Worker 缓存了整个前端应用，即使在没有网络连接的情况下，您也可以查看历史通知和应用设置。
-   **强大的兼容性**:
    -   **Bark 风格 API**: 推送 API 的设计兼容 [Bark](https://github.com/Finb/Bark)，您可以轻松地将现有使用 Bark 的脚本或服务迁移至 Pulsar。支持 `GET` 和 `POST` 请求，以及通过 URL 路径、查询参数或请求体传递推送内容。受限于推送格式，仅支持包含标题和内容的推送。
    -   **跨平台**: 任何支持 Web Push 标准的现代浏览器（Chrome, Edge, Firefox, Safari 等）都可以接收通知。
-   **灵活部署**:
    -   **二进制部署**: 提供预构建的二进制文件，在各种主流操作系统上开箱即用，支持作为后台守护进程运行。
    -   **Serverless 部署**: 新增对 Cloudflare Pages/Workers 的支持，利用边缘计算实现高可用、低延迟的部署，无需管理服务器。
    -   **全面配置**: 支持通过命令行参数和 `.env` 文件进行全面配置（端口、数据库路径、日志、工作线程数等）。
-   **用户友好的界面**:
    -   **主题定制**: 支持浅色、深色和跟随系统三种主题模式。
    -   **个性化**: 允许自定义主题强调色。
    -   **通知历史**: 所有收到的通知都会被保存在客户端的 IndexedDB 中，方便随时查阅、管理和删除。

## 🚀 快速开始

### 1. 部署 Pulsar 服务
您有两种主要的部署方式：

-   **方法一：使用二进制文件 (适合私有服务器)**
    1.  前往 [Releases](https://github.com/Lumingtianze/Pulsar/releases) 页面下载适合您系统的最新版本。
    2.  生成 VAPID 密钥并创建 `.env` 配置文件（详见“配置”部分）。
    3.  运行 `./pulsar` 启动服务。为了让服务在后台持续运行，可以使用 `./pulsar --daemon`。

-   **方法二：部署到 Cloudflare Pages (推荐，省心省力)**
    1.  Fork 本项目。
    2.  登录 Cloudflare 控制台，进入 `Workers & Pages` -> `KV`，创建一个新的 KV 命名空间 (KV Namespace)，例如命名为 `database`。
    3.  回到 `Workers & Pages`，创建一个新的 Pages 项目，关联您 Fork 后的 GitHub 仓库。
    4.  在项目的 `设置 -> 函数 -> KV 命名空间绑定` 中，点击“添加绑定”，将变量名称设置为 `database`，并选择您刚刚创建的 KV 命名空间。
    5.  在 `设置 -> 环境变量` 中，添加 `VAPID_PUBLIC_KEY` 和 `VAPID_PRIVATE_KEY` 两个生产环境变量，值为您生成的密钥（详见“配置”部分）。
    6.  设置**构建配置**：
        - **构建命令**: `npm run build:pages`
        - **构建输出目录**: `/dist`
        - **根目录**: `/frontend`
    7.  保存并部署。Cloudflare 将自动构建前端并部署 Worker，您的服务即可访问。

### 2. 订阅通知
-   使用浏览器访问您部署的 Pulsar 地址。
-   点击“订阅通知”按钮，并允许浏览器接收通知的权限。
-   订阅成功后，您会获得一个专属的 **推送密钥 (Push Key)**。

### 3. 发送通知
-   您现在可以通过简单的 HTTP 请求向自己发送通知。
-   **基础格式**: `GET http://<your-pulsar-address>/<Your-Push-Key>/Your message body`
-   **带标题的格式**: `GET http://<your-pulsar-address>/<Your-Push-Key>/Your Title/Your message body`
-   **通过 POST 请求发送 (JSON)**:
    ```bash
    curl -X POST http://<your-pulsar-address>/<Your-Push-Key> \
         -H "Content-Type: application/json" \
         -d '{"title": "My Title", "body": "My message body"}'
    ```

### 4. (可选) 安装到主屏幕
-   **手机端**: 浏览器通常会在地址栏或菜单中显示“添加到主屏幕”或“安装应用”的选项。
-   **桌面端 (Chrome/Edge)**: 地址栏右侧会出现一个安装图标，点击即可安装。

## 🛠️ 配置详解

### 生成 VAPID 密钥

VAPID 密钥是 Web Push 协议用于验证服务器身份的凭证，您**必须**自己生成一套。

-   **方法一 (推荐): 使用 Pulsar 内置命令**

    如果您下载了二进制文件，可以直接使用它来生成密钥，这是最简单的方式：

    ```bash
    ./pulsar generate-vapid-keys
    ```

-   **方法二: 使用 `web-push` 命令行工具**

    如果您更习惯使用 Node.js 工具，可以使用 `web-push `：

    ```bash
    npx web-push generate-vapid-keys   
    ```

无论使用哪种方法，您都会得到一个公钥 (Public Key) 和一个私钥 (Private Key)。请将它们配置到相应的环境变量或 `.env` 文件中。

### 二进制文件配置

对于二进制部署，在可执行文件同级目录下创建一个 `.env` 文件：

```dotenv
# 将上一步生成的公钥和私钥填入此处
VAPID_PUBLIC_KEY=Your_Generated_Public_Key
VAPID_PRIVATE_KEY=Your_Generated_Private_Key

# --- 可选配置 ---
# 这些配置也可以通过命令行参数设置，命令行参数的优先级更高

# VAPID_SUBJECT=mailto:your-email@example.com
# PULSAR_HOST=127.0.0.1
# PULSAR_PORT=38030
# PULSAR_WORKERS=0
# PULSAR_DB_PATH=pulsar.redb
# PULSAR_LOG_PATH=pulsar.log
# PULSAR_LOG_LEVEL=info
# ALLOWED_ORIGIN=*
```

您可以通过命令行参数覆盖 `.env` 文件中的配置。运行 `./pulsar --help` 查看所有可用选项。

| 参数               | 环境变量             | 默认值          | 描述                           |
| ------------------ | -------------------- | --------------- | ------------------------------ |
| `-H, --host`       | `PULSAR_HOST`        | `127.0.0.1`       | 绑定的主机地址                 |
| `-p, --port`       | `PULSAR_PORT`        | `38030`          | 监听的端口                     |
| `-w, --workers`    | `PULSAR_WORKERS`     | `0` (自动)        | HTTP 服务器工作线程数 (0 = CPU 核心数) |
| `--db-path`        | `PULSAR_DB_PATH`     | `pulsar.redb`  | 数据库文件的路径               |
| `--log-path`       | `PULSAR_LOG_PATH`    | `pulsar.log`    | 日志文件的路径                 |
| `--log-level`      | `PULSAR_LOG_LEVEL`   | `info`          | 日志级别 (trace, debug, info等) |
| `-d, --daemon`     | -                    | (不启用)        | 以后台守护进程模式运行         |

### Cloudflare Workers 配置

对于 Cloudflare 部署，所有配置均通过 Cloudflare Pages 项目的仪表盘完成：

-   **KV 命名空间绑定**:
    -   `database`: (必需) 用于存储订阅信息的 KV 数据库。
-   **环境变量**:
    -   `VAPID_PUBLIC_KEY`: (必需) 您生成的 VAPID 公钥。
    -   `VAPID_PRIVATE_KEY`: (必需) 您生成的 VAPID 私钥。
    -   `ALLOWED_ORIGIN`: (可选) 配置 CORS 允许的前端来源，默认为 `*` (所有)。为了安全，建议设置为您部署后的域名。
    -   `VAPID_SUBJECT`: (可选) VAPID 声明的主题，可以是 `mailto:your-email@example.com` 或 `https://your-domain.com`。

## ⚙️ 技术实现

-   **后端 (Rust)**:
    -   **Web 框架**: [Actix Web](https://actix.rs/)
    -   **数据库**: [redb](https://github.com/cberner/redb) (嵌入式 Key-Value 数据库)
    -   **命令行解析**: [clap](https://github.com/clap-rs/clap)
    -   **日志**: [fern](https://github.com/daboross/fern)
-   **后端 (Cloudflare Workers)**:
    -   **运行时**: Cloudflare Workers (JavaScript/ESM)
    -   **数据库**: Cloudflare KV
    -   **Web Push / 加密**: 原生 Web Crypto API
-   **前端 (Vue)**:
    -   **框架**: [Vue 3](https://vuejs.org/)
    -   **构建工具**: [Vite](https://vitejs.dev/)
    -   **PWA / Service Worker**: [Workbox](https://developer.chrome.com/docs/workbox/) via `vite-plugin-pwa`
    -   **客户端存储**: [IndexedDB](https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API) (用于存储通知历史)
-   **CI/CD (GitHub Actions)**:
    -   自动化构建、测试并发布跨平台的二进制文件到 GitHub Releases。

## 🤝 贡献

欢迎通过 Pull Requests 或 Issues 为本项目做出贡献。无论是功能建议、代码优化还是文档改进，都非常欢迎！