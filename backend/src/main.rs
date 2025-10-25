// src/main.rs

// --- 引入标准库和外部库 ---
// Web 框架核心组件
use actix_web::{web, App, HttpResponse, HttpServer, Responder, HttpRequest, http::header};
// CORS 中间件
use actix_cors::Cors;
// 序列化/反序列化
use serde::{Deserialize, Serialize};
// 标准库：环境变量处理
use std::env;
// .env 文件加载
use dotenvy::dotenv;
// 日志记录宏和级别定义
use log::{info, error, warn, LevelFilter};
// 静态资源嵌入
use rust_embed::RustEmbed;
// MIME 类型猜测
use mime_guess::from_path;
// 随机数生成
use rand::{distributions::Alphanumeric, Rng};
// redb 数据库核心组件
use redb::{Database, ReadableDatabase, TableDefinition, Error as RedbError};
// 守护进程库
use daemonize::Daemonize;
// 标准库：进程控制
use std::process;
// 命令行参数解析库，并引入 Subcommand 用于定义子命令
use clap::{Parser, Subcommand};
// 引入自定义的 Web Push 模块，其中包含了所有加密和 VAPID 签名逻辑
mod web_push_rustls;


// --- 应用状态、数据模型和常量定义 ---

// 定义一个 redb 表，用于存储订阅信息。
// `TableDefinition` 是一个零成本的类型，用于向 redb 描述表的键和值的类型。
// 表的键是字符串切片 `&str` (订阅密钥)，值是原始字节切片 `&[u8]` (订阅信息的 JSON 序列化形式)。
const SUBSCRIPTIONS_TABLE: TableDefinition<&str, &[u8]> = TableDefinition::new("subscriptions");

// AppState 结构体用于在 Actix Web 的所有处理器之间共享应用级别的状态。
// 这里我们共享数据库连接、VAPID 密钥对以及一个可复用的 HTTP 客户端。
struct AppState {
    db: Database,
    vapid_private_key: String,
    vapid_public_key: String,
    // 使用 reqwest::Client 作为 HTTP 客户端，它内部管理连接池，性能更佳。
    http_client: reqwest::Client,
}

// 提醒：请确保项目根目录下有一个名为 `static` 的文件夹，否则编译会失败。
// 使用 `RustEmbed` 宏将前端构建后的静态文件 (位于 static/ 目录) 直接嵌入到二进制文件中。
// 这样部署时就只需要一个独立的可执行文件。
#[derive(RustEmbed)]
#[folder = "static/"]
struct Assets;


// --- 数据模型定义 ---
// 这些结构体使用 `serde` 的 `derive` 宏，以便能自动地从 JSON 反序列化或序列化为 JSON。

// 订阅对象中的 `keys` 字段
#[derive(Debug, Clone, Deserialize, Serialize)]
struct SubscriptionKeys { p256dh: String, auth: String, }
// 存储在数据库中的完整订阅信息
#[derive(Debug, Clone, Deserialize, Serialize)]
struct StoredSubscription { endpoint: String, keys: SubscriptionKeys, }

// 用于解析所有推送参数的统一结构体，以兼容 Bark 的大部分有效参数
// derive(Default, Clone) 分别用于创建默认实例和克隆实例，这在处理参数合并和并发任务时非常有用
#[derive(Deserialize, Serialize, Debug, Default, Clone)]
#[serde(rename_all = "camelCase")]
struct PushPayload {
    title: Option<String>,
    body: Option<String>,
    icon: Option<String>,
    badge: Option<u32>,
    group: Option<String>,
    url: Option<String>,
    // `serde(alias = ...)` 允许一个字段有多个名称，增强了 API 的兼容性
    // 例如，客户端可以使用 "key" 或 "device_key" 来指定单个推送目标
    #[serde(alias = "key", alias = "device_key")]
    device_key: Option<String>,
    // 同样，"keys" 和 "device_keys" 都可以用于批量推送
    #[serde(alias = "keys")]
    device_keys: Option<Vec<String>>,
}

// 为 PushPayload 实现一个辅助方法，用于合并另一个 PushPayload 的字段
impl PushPayload {
    /// 将 `other` PushPayload 中的 `Some` 字段合并到 `self` 中，实现覆盖。
    fn merge(&mut self, other: Self) {
        if let Some(title) = other.title { self.title = Some(title); }
        if let Some(body) = other.body { self.body = Some(body); }
        if let Some(icon) = other.icon { self.icon = Some(icon); }
        if let Some(badge) = other.badge { self.badge = Some(badge); }
        if let Some(group) = other.group { self.group = Some(group); }
        if let Some(url) = other.url { self.url = Some(url); }
        if let Some(device_key) = other.device_key { self.device_key = Some(device_key); }
        if let Some(device_keys) = other.device_keys { self.device_keys = Some(device_keys); }
    }
}


// --- 路由处理器 (应用的业务逻辑) ---

/// 处理器：提供嵌入的前端静态资源。
async fn serve_static_embedded(req: HttpRequest) -> impl Responder {
    // 如果请求路径是根目录 "/"，则提供 "index.html" 文件。
    // 否则，移除路径开头的 "/" 并以此作为文件名。
    let path = if req.path() == "/" { "index.html" } else { &req.path()[1..] };
    match Assets::get(path) {
        // 如果在嵌入的资源中找到了文件
        Some(content) => HttpResponse::Ok()
            // 使用 `mime_guess` 根据文件扩展名猜测并设置正确的 Content-Type
            .content_type(from_path(path).first_or_octet_stream().as_ref())
            // 将文件内容作为响应体返回
            .body(content.data.into_owned()),
        // 如果未找到文件，返回 404 Not Found
        // 为文本响应明确指定 UTF-8 编码，防止客户端乱码
        None => HttpResponse::NotFound()
            .content_type("text/plain; charset=utf-8")
            .body("404 Not Found"),
    }
}

/// 处理器：POST /api/subscribe - 创建一个新的推送订阅。
async fn subscribe(
    sub: web::Json<StoredSubscription>, // 从请求体中解析订阅信息
    data: web::Data<AppState>, // 访问共享的应用状态
) -> impl Responder {
    // 1. 生成一个 22 位的随机字母数字字符串作为此订阅的唯一密钥。
    let key: String = rand::thread_rng().sample_iter(&Alphanumeric).take(22).map(char::from).collect();
    // 2. 将传入的订阅信息序列化为 JSON 字符串，以便存入数据库。
    let sub_inner = sub.into_inner();
    let sub_json = match serde_json::to_string(&sub_inner) {
        Ok(json) => json,
        // 返回结构化的 JSON 错误响应
        Err(_) => return HttpResponse::BadRequest()
            .content_type("application/json; charset=utf-8")
            .json(serde_json::json!({"status": "error", "message": "订阅格式无效"})),
    };

    // 3. 将订阅信息写入数据库。redb 的所有写操作都必须在事务中进行。
    let result: Result<(), RedbError> = (|| {
        let write_txn = data.db.begin_write()?; // 开始一个写事务
        {
            let mut table = write_txn.open_table(SUBSCRIPTIONS_TABLE)?; // 打开表
            table.insert(key.as_str(), sub_json.as_bytes())?; // 插入数据
        }
        write_txn.commit()?; // 提交事务，确保数据被持久化
        Ok(())
    })();

    // 4. 根据数据库操作结果返回响应。
    match result {
        Ok(_) => {
            info!("新的订阅已存储，密钥为: {}", &key);
            HttpResponse::Ok()
                .content_type("application/json; charset=utf-8")
                .json(serde_json::json!({ "status": "ok", "key": key }))
        }
        Err(e) => {
            error!("向 redb 插入订阅失败: {}", e);
            // 返回结构化的 JSON 错误响应并明确编码
            HttpResponse::InternalServerError()
                .content_type("application/json; charset=utf-8")
                .json(serde_json::json!({"status": "error", "message": "数据库插入失败"}))
        }
    }
}

/// 处理器：DELETE /api/unsubscribe/{key} - 删除一个推送订阅。
async fn unsubscribe(path: web::Path<String>, data: web::Data<AppState>) -> impl Responder {
    let key = path.into_inner();
    info!("收到针对密钥 '{}' 的退订请求", &key);

    // 数据库的删除操作也需要在写事务中完成。
    let result: Result<bool, RedbError> = (|| {
        let write_txn = data.db.begin_write()?;
        let was_removed;
        {
            let mut table = write_txn.open_table(SUBSCRIPTIONS_TABLE)?;
            // `table.remove` 返回一个 Option。`.is_some()` 会在其成功删除一个条目时返回 true。
            was_removed = table.remove(key.as_str())?.is_some();
        }
        write_txn.commit()?;
        Ok(was_removed)
    })();

    match result {
        // 如果 `was_removed` 为 true，表示成功删除。
        Ok(true) => {
            info!("成功移除密钥: {}", &key);
            HttpResponse::Ok()
                .content_type("application/json; charset=utf-8")
                .json(serde_json::json!({"status": "ok"}))
        },
        // 如果为 false，表示数据库中不存在这个密钥。
        Ok(false) => {
            warn!("尝试退订一个不存在的密钥: {}", &key);
            HttpResponse::NotFound()
                .content_type("application/json; charset=utf-8")
                .json(serde_json::json!({"status": "not_found"}))
        },
        // 如果数据库操作本身出错。
        Err(e) => {
            error!("从 redb 移除密钥 '{}' 失败: {}", &key, e);
            // 返回结构化的 JSON 错误响应并明确编码
            HttpResponse::InternalServerError()
                .content_type("application/json; charset=utf-8")
                .json(serde_json::json!({"status": "error", "message": "数据库移除失败"}))
        }
    }
}

/// 处理器：GET /api/vapid_public_key - 提供服务器的 VAPID 公钥。
async fn get_vapid_public_key() -> impl Responder {
    // VAPID 公钥用于向推送服务表明服务器的身份。前端在订阅时需要用到它。
    match env::var("VAPID_PUBLIC_KEY") {
        Ok(public_key) => HttpResponse::Ok()
            .content_type("application/json; charset=utf-8")
            .json(serde_json::json!({ "publicKey": public_key })),
        Err(_) => {
            error!("VAPID_PUBLIC_KEY 环境变量未设置。");
            // 返回结构化的 JSON 错误响应并明确编码
            HttpResponse::InternalServerError()
                .content_type("application/json; charset=utf-8")
                .json(serde_json::json!({"status": "error", "message": "服务器未配置 VAPID_PUBLIC_KEY"}))
        }
    }
}


/// 核心推送逻辑，被单个和批量推送处理器复用。
/// 它封装了从数据库获取订阅、序列化载荷、发送通知和处理特定错误（如 410 Gone）的完整流程。
async fn send_single_push(key: String, payload: PushPayload, data: web::Data<AppState>) -> Result<(), web_push_rustls::PushError> {
    info!("正在处理推送 (密钥 '{}'): {:?}", &key, &payload);

    // 1. 从数据库中获取订阅信息。
    let sub: StoredSubscription = {
        let read_txn = data.db.begin_read().map_err(|e| web_push_rustls::PushError::Internal(format!("数据库读取事务失败: {}", e)))?;
        let table = read_txn.open_table(SUBSCRIPTIONS_TABLE).map_err(|e| web_push_rustls::PushError::Internal(format!("数据库打开表失败: {}", e)))?;
        match table.get(key.as_str()) {
            Ok(Some(access_guard)) => serde_json::from_slice(access_guard.value())
                .map_err(|e| web_push_rustls::PushError::Internal(format!("解析订阅数据失败: {}", e))),
            Ok(None) => Err(web_push_rustls::PushError::SubscriptionNotFound),
            Err(e) => Err(web_push_rustls::PushError::Internal(format!("数据库获取失败: {}", e))),
        }
    }?;
    
    // 2. 将包含所有 Bark 兼容参数的载荷结构体序列化为 JSON 字符串。
    let message_string = serde_json::to_string(&payload).unwrap();
    
    // 3. 调用自定义的 Web Push 模块来处理加密、签名和发送。
    let send_result = web_push_rustls::send_push_notification(
        &data.http_client,
        sub,
        &message_string,
        &data.vapid_private_key,
        &data.vapid_public_key,
    ).await;

    // 4. 检查是否为订阅失效 (410 Gone) 的特定错误，如果是，则异步删除该订阅。
    if let Err(e) = &send_result {
        if let web_push_rustls::PushError::RequestFailed(Some(status)) = e {
            if *status == reqwest::StatusCode::GONE {
                warn!("订阅 '{}' 已失效 (410 Gone)，将自动从数据库中移除。", &key);
                // 为了不阻塞当前请求的响应，我们 spawn 一个异步任务来执行数据库删除操作。
                let data_clone = data.clone();
                let key_clone = key.clone();
                actix_web::rt::spawn(async move {
                    let result: Result<_, RedbError> = (|| {
                        let write_txn = data_clone.db.begin_write()?;
                        {
                            let mut table = write_txn.open_table(SUBSCRIPTIONS_TABLE)?;
                            table.remove(key_clone.as_str())?;
                        }
                        write_txn.commit()?;
                        Ok(())
                    })();
                    if let Err(db_err) = result {
                        error!("自动移除失效订阅 '{}' 失败: {}", &key_clone, db_err);
                    } else {
                        info!("已自动移除失效的订阅: {}", &key_clone);
                    }
                });
            }
        }
    }
    
    send_result
}

/// 处理器：/{key}... - 处理所有格式的单个推送请求
async fn push_handler_single(
    req: HttpRequest,       // 原始 HTTP 请求对象
    bytes: web::Bytes,      // 原始请求体字节流
    data: web::Data<AppState>, // 共享的应用状态
) -> impl Responder {
    // 1. 从 URL 路径中提取推送密钥 `key`。
    let key = req.match_info().get("key").unwrap_or("").to_string();
    if key.is_empty() {
        return HttpResponse::BadRequest().body("推送失败: URL中缺少key。");
    }

    info!("收到针对密钥 '{}' 的单个推送请求", &key);

    // 2. 解析推送推送内容，优先级：POST Body > GET Query > URL Path。
    let mut payload = PushPayload::default();

    // 2.1 (最低优先级) 从 URL 路径中解析。支持 /:key/:body 和 /:key/:title/:body 格式
    let params_str = req.match_info().get("params").unwrap_or("");
    let path_parts: Vec<&str> = params_str.split('/').filter(|s| !s.is_empty()).collect();
    let path_payload = match path_parts.len() {
        0 => PushPayload::default(), // 只有 /{key}，内容在 Body 或 Query 中
        1 => PushPayload { body: Some(path_parts[0].to_string()), ..Default::default() },
        _ => PushPayload { // 2个及以上部分，第一个为 title，其余合并为 body
            title: Some(path_parts[0].to_string()),
            body: Some(path_parts[1..].join("/")),
            ..Default::default()
        }
    };
    payload.merge(path_payload);

    // 2.2 (中等优先级) 如果是 GET 请求或 POST 但无 Body，从查询参数中解析并合并。
    if let Ok(query_payload) = serde_urlencoded::from_str::<PushPayload>(req.query_string()) {
        payload.merge(query_payload);
    }
    
    // 2.3 (最高优先级) 如果是 POST 请求，从请求体中解析并合并。
    if req.method() == actix_web::http::Method::POST {
        if let Some(ct) = req.headers().get("content-type").and_then(|v| v.to_str().ok()) {
            let body_payload_res: Result<PushPayload, String> = if ct.starts_with("application/json") {
                serde_json::from_slice::<PushPayload>(&bytes)
                    .map_err(|e| e.to_string())
            } else if ct.starts_with("application/x-www-form-urlencoded") {
                serde_urlencoded::from_bytes::<PushPayload>(&bytes)
                    .map_err(|e| e.to_string())
            } else {
                Err("不支持的 Content-Type 类型".to_string())
            };

            if let Ok(body_payload) = body_payload_res {
                payload.merge(body_payload);
            }
        }
    }

    // 3. 验证 `body` 是否为空，这是推送的必需内容。
    if payload.body.is_none() || payload.body.as_ref().unwrap().is_empty() {
        // 为文本响应明确指定 UTF-8 编码
        return HttpResponse::BadRequest().content_type("text/plain; charset=utf-8").body("推送失败：body 是必需的。");
    }

    // 4. 调用核心推送逻辑并处理结果
    match send_single_push(key.clone(), payload, data).await {
        Ok(_) => {
            info!("成功向密钥 '{}' 发送推送通知", &key);
            HttpResponse::Ok().json(serde_json::json!({"status": "ok", "message": "推送成功"}))
        },
        Err(e) => {
            error!("为密钥 '{}' 发送推送通知失败: {}", &key, e);
            match e {
                web_push_rustls::PushError::SubscriptionNotFound => HttpResponse::NotFound().json(serde_json::json!({"status": "error", "message": "订阅密钥未找到"})),
                _ => HttpResponse::InternalServerError().json(serde_json::json!({"status": "error", "message": format!("推送失败: {}", e)}))
            }
        }
    }
}

/// 处理器: POST /api/push - 处理批量推送请求
async fn push_handler_bulk(
    bytes: web::Bytes,
    data: web::Data<AppState>,
) -> impl Responder {
    // 1. 从请求体中解析推送载荷
    let payload = match serde_json::from_slice::<PushPayload>(&bytes) {
        Ok(p) => p,
        Err(e) => {
            return HttpResponse::BadRequest().json(serde_json::json!({"status": "error", "message": format!("无效的JSON请求: {}", e)}));
        }
    };

    // 2. 验证 `body` 是否为空
    if payload.body.is_none() || payload.body.as_ref().unwrap().is_empty() {
        return HttpResponse::BadRequest().json(serde_json::json!({"status": "error", "message": "推送失败: body 是必需的"}));
    }

    // 3. 收集所有目标密钥
    let mut keys = Vec::new();
    if let Some(dks) = payload.device_keys.as_ref() {
        keys.extend(dks.iter().cloned());
    }
    if let Some(dk) = payload.device_key.as_ref() {
        keys.push(dk.clone());
    }

    if keys.is_empty() {
        return HttpResponse::BadRequest().json(serde_json::json!({"status": "error", "message": "推送失败: device_key 或 device_keys 是必需的"}));
    }
    
    // 4. 去重以避免重复推送
    keys.sort();
    keys.dedup();

    info!("收到批量推送请求, 目标key数量: {}", keys.len());

    // 5. 为每个 key 生成一个独立的、非阻塞的后台任务
    for key in keys {
        let payload_clone = payload.clone();
        let data_clone = data.clone();
        actix_web::rt::spawn(async move {
            if let Err(e) = send_single_push(key.clone(), payload_clone, data_clone).await {
                error!("批量推送子任务失败 (key: {}): {}", key, e);
            }
        });
    }

    // 6. 立即返回响应，告知客户端任务已在后台启动，而不是等待所有推送完成
    HttpResponse::Ok().json(serde_json::json!({"status": "ok", "message": "批量推送任务已启动"}))
}

// --- 配置定义与应用入口 ---

/// 使用 clap::Parser 定义所有命令行参数、环境变量和默认值。
/// clap 会自动生成帮助信息，并处理优先级：命令行参数 > 环境变量 > 默认值。
#[derive(Parser, Debug)]
#[command(author, version, about = "Pulsar: 一个简单的自托管推送通知服务。", long_about = None)]
struct Args {
    // 定义子命令，例如 `generate-vapid-keys`
    #[command(subcommand)]
    command: Option<Commands>,
    /// 绑定的主机地址
    #[arg(short = 'H', long, env = "PulsAR_HOST", default_value = "127.0.0.1")]
    host: String,
    /// 监听的端口
    #[arg(short, long, env = "PulsAR_PORT", default_value_t = 38030)]
    port: u16,
    /// 设置 HTTP 服务器的工作线程数 (0 = 自动，即 CPU 核心数)
    #[arg(short, long, env = "PulsAR_WORKERS", default_value_t = 0)]
    workers: usize,
    /// 数据库文件的路径
    #[arg(long, env = "PulsAR_DB_PATH", default_value = "pulsar.redb")]
    db_path: String,
    /// 日志文件的路径
    #[arg(long, env = "PulsAR_LOG_PATH", default_value = "pulsar.log")]
    log_path: String,
    /// 设置日志记录级别 (可选值: trace, debug, info, warn, error)
    #[arg(long, env = "PulsAR_LOG_LEVEL", default_value_t = LevelFilter::Info)]
    log_level: LevelFilter,
    /// 以后台守护进程模式运行
    #[arg(short, long)]
    daemon: bool,
}

// 定义所有可用的子命令
#[derive(Subcommand, Debug)]
enum Commands {
    /// 生成一对新的 VAPID 密钥并打印到控制台
    GenerateVapidKeys,
}

/// 使用 fern 库设置日志系统
fn setup_logging(log_level: LevelFilter, log_path: &str, is_daemon: bool) -> Result<(), fern::InitError> {
    // 1. 定义一个颜色配置，为不同的日志级别设置不同的颜色。
    let colors = fern::colors::ColoredLevelConfig::new()
        .info(fern::colors::Color::Green).warn(fern::colors::Color::Yellow).error(fern::colors::Color::Red)
        .debug(fern::colors::Color::Blue).trace(fern::colors::Color::BrightBlack);
    // 2. 创建一个基础的日志分发器 `Dispatch`，设置全局日志级别。
    let mut dispatch = fern::Dispatch::new().level(log_level);
    // 3. 创建并应用文件日志链（始终启用）。
    let file_config = fern::Dispatch::new()
        .format(|out, message, record| {
            out.finish(format_args!("[{} {}] {}", chrono::Local::now().format("%Y-%m-%d %H:%M:%S"), record.level(), message))
        }).chain(fern::log_file(log_path)?);
    dispatch = dispatch.chain(file_config);
    // 4. 如果不是守护进程模式，则额外应用控制台日志链。
    if !is_daemon {
        let console_config = fern::Dispatch::new()
            .format(move |out, message, record| {
                out.finish(format_args!("[{} {}] {}", chrono::Local::now().format("%Y-%m-%d %H:%M:%S"), colors.color(record.level()), message))
            }).chain(std::io::stdout());
        dispatch = dispatch.chain(console_config);
    }
    // 5. 应用最终的日志配置。
    dispatch.apply()?;
    Ok(())
}


/// 应用主入口函数
#[actix_web::main]
async fn main() -> std::io::Result<()> {
    // 1. 加载 .env 文件。
    dotenv().ok();
    // 2. 使用 clap 解析所有配置。
    let args = Args::parse();

    // 3. 检查是否执行子命令。
    if let Some(Commands::GenerateVapidKeys) = args.command {
        // 如果是 `generate-vapid-keys` 命令，则调用生成器函数然后直接退出。
        web_push_rustls::generator::generate_vapid_keys();
        return Ok(());
    }

    // 4. 根据解析出的配置初始化日志系统。
    if let Err(e) = setup_logging(args.log_level, &args.log_path, args.daemon) {
        eprintln!("致命错误：初始化日志记录器失败: {}", e);
        process::exit(1);
    }

    // 5. 如果 `--daemon` 标志被设置，则将当前进程转换为守护进程。
    if args.daemon {
        info!("以守护进程模式启动。后续日志将记录在 '{}' 文件中", &args.log_path);
        let daemonize = Daemonize::new().pid_file(".pulsar.pid").working_directory(".");
        match daemonize.start() {
            Ok(_) => info!("成功转换为守护进程。"),
            Err(e) => { error!("守护进程化失败: {}", e); process::exit(1); }
        }
    }

    // 6. 初始化应用状态 (VAPID 密钥，HTTP 客户端，数据库连接)。
    let vapid_private_key = env::var("VAPID_PRIVATE_KEY").expect("VAPID_PRIVATE_KEY 未设置");
    let vapid_public_key = env::var("VAPID_PUBLIC_KEY").expect("VAPID_PUBLIC_KEY 未设置");
    let http_client = reqwest::Client::new();
    
    // 使用配置中指定的路径创建或打开数据库
    let db = Database::create(&args.db_path).unwrap_or_else(|e| {
        error!("在 '{}' 创建/打开数据库失败: {}", &args.db_path, e);
        process::exit(1);
    });
    
    // 确保 `subscriptions` 表存在
    let write_txn = db.begin_write().expect("数据库事务失败");
    { write_txn.open_table(SUBSCRIPTIONS_TABLE).expect("数据库表创建失败"); }
    write_txn.commit().expect("数据库提交失败");
    
    // 将所有共享状态包装在 `web::Data` 中，以便 Actix Web 的处理器可以访问。
    let app_state = web::Data::new(AppState { db, vapid_private_key, vapid_public_key, http_client });

    // 7. 记录服务器启动信息。
    info!("服务器启动于 http://{}:{}", &args.host, &args.port);
    info!("数据库文件位于: {}", &args.db_path);
    info!("日志级别设置为: {}", args.log_level);
    
    // 8. 构建并配置 HTTP 服务器实例。
    let server = HttpServer::new(move || {
        // 配置 CORS 中间件
        let cors = Cors::default()
            // 推荐：从环境变量读取允许的源，如果未设置则允许所有源 ( * ) 用于开发
            .allowed_origin_fn(|origin, _req_head| {
                let allowed = env::var("ALLOWED_ORIGIN").unwrap_or_else(|_| "*".to_string());
                if allowed == "*" { true } else { origin.as_bytes() == allowed.as_bytes() }
            })
            .allowed_methods(vec!["GET", "POST", "DELETE"])
            .allowed_headers(vec![header::AUTHORIZATION, header::ACCEPT, header::CONTENT_TYPE])
            .supports_credentials().max_age(3600);

        App::new()
            .app_data(app_state.clone())
            .wrap(cors)
            // API 路由
            .service(web::scope("/api")
                .route("/subscribe", web::post().to(subscribe))
                .route("/unsubscribe/{key}", web::delete().to(unsubscribe))
                .route("/vapid_public_key", web::get().to(get_vapid_public_key))
                // 批量推送专用的 POST /api/push 路由
                .route("/push", web::post().to(push_handler_bulk))
            )
            // 单个推送路由
            .route("/{key:[A-Za-z0-9]{22}}", web::route().to(push_handler_single))
            .route("/{key:[A-Za-z0-9]{22}}/{params:.*}", web::route().to(push_handler_single))
            // 默认服务，用于提供前端静态文件
            .default_service(web::get().to(serve_static_embedded))
    }).bind((args.host.clone(), args.port))?;

    // 9. 根据配置启动服务器，并决定 Worker 数量。
    if args.workers > 0 {
        info!("显式设置 Worker 数量为: {}", args.workers);
        server.workers(args.workers).run().await
    } else {
        info!("Worker 数量设置为自动 (等于 CPU 逻辑核心数)");
        server.run().await
    }
}