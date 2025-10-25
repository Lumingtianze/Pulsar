// src/web_push_rustls.rs

// --- 引入所需的数据结构和库 ---
// 从 main.rs 引入数据模型
use crate::{StoredSubscription, SubscriptionKeys};
// 用于 Base64 编码/解码
use base64::{Engine as _, engine::general_purpose::URL_SAFE_NO_PAD};
// 用于生成随机数 (salt)
use rand::RngCore;
// P256 椭圆曲线密码学库，用于 ECDH 和 ECDSA
use p256::{
    self,
    // 椭圆曲线上的一个点，以字节表示
    FieldBytes,
    // 椭圆曲线 Diffie-Hellman 密钥交换
    ecdh::EphemeralSecret,
    // ECDSA 签名相关
    ecdsa::{signature::Signer, Signature, SigningKey},
    // 编码后的椭圆曲线点
    EncodedPoint,
};
// HKDF (HMAC-based Key Derivation Function) 用于从共享密钥派生出加密密钥和 nonce
use hkdf::Hkdf;
// SHA-256 哈希算法，与 HKDF 配合使用
use sha2::Sha256;
// AES-128-GCM 加密算法
use aes_gcm::{aead::{Aead, KeyInit}, Aes128Gcm};
// 用于生成密码学安全的随机数
use rand::rngs::OsRng;
// 用于获取当前时间戳，以设置 VAPID JWT 的过期时间
use std::time::{SystemTime, UNIX_EPOCH};
// 序列化
use serde::Serialize;
// 用于创建自定义错误类型
use thiserror::Error;
// URL 解析库，用于从 endpoint 提取 audience
use url::Url;
// 引入标准库 `env` 以便读取环境变量
use std::env;

// --- 自定义错误类型 ---
/// 定义了在 Web Push 过程中可能发生的所有错误。
#[derive(Error, Debug)]
pub enum PushError {
    #[error("Base64 解码失败: {0}")]
    Base64Decode(#[from] base64::DecodeError),
    #[error("无效的 P256 密钥: {0}")]
    InvalidKey(#[from] p256::elliptic_curve::Error),
    #[error("无效的 VAPID 私钥长度, 必须是 32 字节")]
    InvalidPrivateKeyLength,
    #[error("加密操作失败")]
    Encryption,
    #[error("VAPID 签名失败: {0}")]
    VapidSignature(#[from] p256::ecdsa::Error),
    #[error("序列化失败: {0}")]
    Serialization(#[from] serde_json::Error),
    #[error("URL 解析失败: {0}")]
    UrlParse(#[from] url::ParseError),
    #[error("网络请求失败: {0}")]
    Request(#[from] reqwest::Error),
    #[error("推送服务返回错误状态: {0:?}")]
    RequestFailed(Option<reqwest::StatusCode>),
    #[error("内部错误: {0}")]
    Internal(String),
    #[error("订阅未找到")]
    SubscriptionNotFound,
}

/// VAPID JWT (JSON Web Token) 的载荷 (Claims) 结构。
#[derive(Serialize)]
struct VapidClaims {
    aud: String, // Audience: 推送服务的源 (e.g., "https://fcm.googleapis.com")
    exp: u64,    // Expiration: JWT 的过期时间戳
    sub: String, // Subject: 通常是一个 mailto 或 https 链接，用于识别应用服务器
}

/// 主函数：发送一个完整的 Web Push 通知。
pub async fn send_push_notification(
    http_client: &reqwest::Client,
    sub: StoredSubscription,
    payload: &str,
    vapid_private_key_b64: &str,
    vapid_public_key_b64: &str,
) -> Result<(), PushError> {
    // 1. 解构订阅信息
    let StoredSubscription { endpoint, keys, .. } = sub;
    let SubscriptionKeys { p256dh, auth } = keys;

    // 2. 使用 Web Push 加密方案 (RFC 8291) 加密 payload
    let (encrypted_body, content_encoding) = encrypt_payload(&p256dh, &auth, payload.as_bytes())?;

    // 3. 使用 VAPID 方案 (RFC 8292) 创建认证头
    let (auth_header, crypto_key_header) = create_vapid_headers(&endpoint, vapid_private_key_b64, vapid_public_key_b64)?;

    // 4. 构建并发送 HTTP POST 请求
    let response = http_client.post(&endpoint)
        .header("Authorization", auth_header)
        .header("Crypto-Key", crypto_key_header)
        .header("Content-Encoding", content_encoding)
        .header("Content-Type", "application/octet-stream") // 加密后的内容是二进制流
        .header("TTL", "86400") // 消息存活时间（秒），这里是 24 小时
        .body(encrypted_body)
        .send()
        .await?;
    
    // 5. 检查响应状态码。如果不是成功状态，则返回错误。
    if !response.status().is_success() {
        let status = response.status();
        let body = response.text().await.unwrap_or_default();
        log::warn!("推送服务返回错误响应: {} {}", status, body);
        return Err(PushError::RequestFailed(Some(status)));
    }
    Ok(())
}


/// 根据 RFC 8291 实现 Web Push 载荷加密。
fn encrypt_payload(
    user_public_key_b64: &str, // 订阅方 (客户端) 的 P256DH 公钥
    user_auth_secret_b64: &str, // 订阅方 (客户端) 的 auth 密钥
    payload: &[u8],
) -> Result<(Vec<u8>, &'static str), PushError> {
    // 1. 解码客户端的公钥和 auth 密钥
    let user_public_key_bytes = URL_SAFE_NO_PAD.decode(user_public_key_b64)?;
    let user_public_key = p256::PublicKey::from_sec1_bytes(&user_public_key_bytes)?;
    let auth_secret = URL_SAFE_NO_PAD.decode(user_auth_secret_b64)?;

    // 2. 应用服务器生成一个一次性的 (ephemeral) P256 密钥对
    let as_secret = EphemeralSecret::random(&mut OsRng);
    let as_public_key_encoded = EncodedPoint::from(as_secret.public_key());
    let as_public_key_bytes = as_public_key_encoded.as_ref();

    // 3. 执行 ECDH 密钥交换，得到共享密钥
    let shared_secret = as_secret.diffie_hellman(&user_public_key);

    // 4. 使用 HKDF 从共享密钥、auth 密钥和其他上下文信息中派生出加密所需的值
    let ikm = shared_secret.raw_secret_bytes(); // 初始密钥材料 (Input Keying Material)
    
    // 4.1 准备 HKDF 的 info 参数
    let mut info_block = Vec::new();
    info_block.extend_from_slice(b"WebPush: info\0");
    info_block.extend_from_slice(&user_public_key_bytes);
    info_block.extend_from_slice(as_public_key_bytes);
    
    // 4.2 派生出伪随机密钥 (PRK)
    let hkdf = Hkdf::<Sha256>::new(Some(&auth_secret), ikm);
    let mut prk = [0u8; 32];
    hkdf.expand(&info_block, &mut prk).expect("PRK expansion failed");

    // 5. 生成一个 16 字节的随机盐 (salt)
    let mut salt = [0u8; 16];
    rand::thread_rng().fill_bytes(&mut salt);

    // 6. 再次使用 HKDF，这次用 PRK 和 salt 来派生最终的加密密钥 (CEK) 和 nonce
    let hkdf_cek = Hkdf::<Sha256>::new(Some(&salt), &prk);
    let mut cek = [0u8; 16]; // 内容加密密钥 (Content Encryption Key)
    hkdf_cek.expand(b"Content-Encoding: aes128gcm\0", &mut cek).expect("CEK expansion failed");
    
    let hkdf_nonce = Hkdf::<Sha256>::new(Some(&salt), &prk);
    let mut nonce = [0u8; 12]; // Nonce
    hkdf_nonce.expand(b"Content-Encoding: nonce\0", &mut nonce).expect("Nonce expansion failed");

    // 7. 对载荷进行填充。Web Push 加密 (RFC 8291) 采用了 RFC 8188 定义的 `aes128gcm` 内容编码，
    //    但强制要求所有消息都必须是单个记录。
    //    根据 RFC 8188 规范，单个或最后一个记录填充在末尾以一个值为 0x02 的字节作为分隔符。
    let mut plaintext_to_encrypt = Vec::with_capacity(payload.len() + 1);
    plaintext_to_encrypt.extend_from_slice(payload);
    plaintext_to_encrypt.push(0x02); // 在末尾追加分隔符
    
    // 8. 使用 AES-128-GCM 进行加密
    let cipher = Aes128Gcm::new(&cek.into());
    let encrypted_record = cipher.encrypt(&nonce.into(), plaintext_to_encrypt.as_slice())
        .map_err(|_| PushError::Encryption)?;
        
    // 9. 组装最终的 HTTP 请求体。
    //    格式: salt (16 字节) | record_size (4 字节) | id_len (1 字节) | public_key (id_len 字节) | encrypted_data
    let header_len = 16 + 4 + 1 + as_public_key_bytes.len();
    let mut final_body = vec![0u8; header_len + encrypted_record.len()];
    final_body[0..16].copy_from_slice(&salt);

    // 设置记录大小 (rs)。根据 RFC 8291，rs 值必须大于加密荷载的长度。
    // 使用一个安全的固定值（如 4096）是默认做法。
    let record_size = 4096u32;
    final_body[16..20].copy_from_slice(&record_size.to_be_bytes());

    final_body[20] = as_public_key_bytes.len() as u8;
    let id_start = 21;
    let id_end = id_start + as_public_key_bytes.len();
    final_body[id_start..id_end].copy_from_slice(as_public_key_bytes);
    final_body[id_end..].copy_from_slice(&encrypted_record);

    Ok((final_body, "aes128gcm"))
}

/// 根据 RFC 8292 创建 VAPID 认证所需的 HTTP 头。
fn create_vapid_headers(
    endpoint: &str,
    private_key_b64: &str,
    public_key_b64: &str,
) -> Result<(String, String), PushError> {
    // 1. 解码 VAPID 私钥
    let private_key_bytes = URL_SAFE_NO_PAD.decode(private_key_b64)?;
    let key_array: [u8; 32] = private_key_bytes.as_slice().try_into()
        .map_err(|_| PushError::InvalidPrivateKeyLength)?;
    let secret_key: &FieldBytes = &key_array.into();
    let signing_key = SigningKey::from_bytes(secret_key)?;

    // 2. 准备 JWT 的载荷 (claims)
    let audience = Url::parse(endpoint)?.origin().unicode_serialization();
    let expiration = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_secs() + (12 * 60 * 60); // 12 小时后过期
    // 从环境变量 VAPID_SUBJECT 读取 subject，如果未设置则使用默认值
    let subject = env::var("VAPID_SUBJECT").unwrap_or_else(|_| "mailto:example@mail.com".to_string());
    let claims = VapidClaims { aud: audience, exp: expiration, sub: subject };

    // 3. 创建 JWT
    let header = serde_json::json!({"typ": "JWT", "alg": "ES256"});
    let header_b64 = URL_SAFE_NO_PAD.encode(serde_json::to_string(&header)?);
    let claims_b64 = URL_SAFE_NO_PAD.encode(serde_json::to_string(&claims)?);
    
    // 4. 对 "header.claims" 部分进行签名
    let signing_input = format!("{}.{}", header_b64, claims_b64);
    let signature: Signature = signing_key.sign(signing_input.as_bytes());
    let signature_b64 = URL_SAFE_NO_PAD.encode(signature.to_bytes());
    
    // 5. 组合成完整的 JWT 字符串
    let jwt = format!("{}.{}", signing_input, signature_b64);

    // 6. 格式化为 HTTP 头
    let auth_header = format!("WebPush {}", jwt);
    let crypto_key_header = format!("p256ecdsa={}", public_key_b64);
    Ok((auth_header, crypto_key_header))
}

/// 命令行工具模块，用于生成 VAPID 密钥。
pub mod generator {
    use super::*;
    use p256::elliptic_curve::sec1::ToEncodedPoint;

    /// 生成并打印一对新的 VAPID 密钥
    pub fn generate_vapid_keys() {
        // 1. 生成一个 P256 私钥
        let private_key = p256::SecretKey::random(&mut OsRng);
        // 2. 从私钥派生出公钥
        let public_key = private_key.public_key();

        // 3. 将私钥转换为字节，并进行 Base64 编码
        let private_key_bytes = private_key.to_bytes();
        let private_key_base64 = URL_SAFE_NO_PAD.encode(private_key_bytes);

        // 4. 将公钥转换为未压缩的 SEC1 格式字节，并进行 Base64 编码
        let public_key_bytes = public_key.to_encoded_point(false);
        let public_key_base64 = URL_SAFE_NO_PAD.encode(public_key_bytes.as_bytes());

        // 5. 打印结果
        println!("\n成功生成 VAPID 密钥对:");
        println!("========================================================================================");
        println!("VAPID_PUBLIC_KEY={}", public_key_base64);
        println!("VAPID_PRIVATE_KEY={}", private_key_base64);
        println!("========================================================================================");
        println!("\n请将以上两行内容添加到您的 .env 文件或设置为环境变量。\n");
    }
}