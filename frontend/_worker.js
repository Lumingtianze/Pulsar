// --- 导出 Workers 入口 (Pages 兼容) ---
export default {
    /**
     * @param {Request} request
     * @param {{ ASSETS: { fetch: (request: Request) => Promise<Response> } } & Env} env
     * @param {ExecutionContext} ctx
     */
    async fetch(request, env, ctx) {
        // env 对象包含了在 wrangler.toml 或 Cloudflare UI 中配置的环境变量和 KV 绑定
        // 确保你已经设置了 VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY 和名为 'database' 的 KV namespace

        const { pathname } = new URL(request.url);
        // 移除根路径前缀，以支持部署在子路径下
        const realPathname = pathname.replace((new RegExp('^' + rootPath.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, "\\$&"))), '/');
        
        // 1. 检查请求是否是 Workers 后端定义的 API 或推送路由。
        //    如果匹配，直接进入 handleRequest 处理，完全绕过 Pages 静态资源服务 (env.ASSETS.fetch)。
        const isApiOrPushRoute = realPathname.startsWith('/api/') || realPathname.match(/^\/([A-Za-z0-9]{22})(\/.*)?$/) || realPathname === '/push';

        if (isApiOrPushRoute) {
            // 如果是后端路由，直接执行后端逻辑
            // 将预先计算好的 realPathname 传递给 handleRequest，避免重复解析 URL
            return await handleRequest(request, env, ctx, realPathname);
        }

        // 2. 如果不是后端路由，则尝试通过 Pages 的资产绑定 (ASSETS) 服务静态文件。
        //    这会处理所有静态文件 (index.html, /assets/, /logo.svg 等) 以及 Pages 的 SPA 回退逻辑。
        return env.ASSETS.fetch(request);
    }
}

// --- 全局配置 ---
// Basic Auth 认证，格式为 'username:password'。如果不需要认证，请留空字符串。
const basicAuth = '';
// 根路径配置。如果您的 Worker 部署在自定义域名的子路径下，在此配置。
const rootPath = '/';

/**
 * 定义一个 CORS (跨源资源共享) 头生成函数。
 * @param {string} allowedOrigin - 允许的来源域名。
 * @returns {object} - 一个包含 CORS 头的对象。
 */
const corsHeaders = (allowedOrigin = '*') => ({
  'Access-Control-Allow-Origin': allowedOrigin,
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
});

// --- 主路由处理器 (仅处理后端请求) ---
/**
 * 处理所有被识别为后端逻辑的 HTTP 请求。
 * @param {Request} request
 * @param {object} env
 * @param {ExecutionContext} ctx
 * @param {string} realPathname - 从 fetch 入口传入的、已处理过根路径的 pathname
 * @returns {Promise<Response>}
 */
async function handleRequest(request, env, ctx, realPathname) {
    // 从环境变量获取允许的源，如果未设置则默认为 '*'。
    const allowedOrigin = env.ALLOWED_ORIGIN || '*';

    // 处理 CORS 预检请求 (Pre-flight)。
    if (request.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: corsHeaders(allowedOrigin) });
    }
    
    // 直接使用从 fetch 传入的 realPathname
    const handler = new Handler(env);

    let response; // 用于存储业务逻辑的响应

    // API 路由分发
    if (realPathname.startsWith('/api/')) {
        switch (realPathname) {
            case "/api/subscribe":
                response = await handler.subscribe(request, ctx); break;
            case "/api/vapid_public_key":
                response = await handler.getVapidPublicKey(request); break;
            // 批量推送专用的 POST /api/push 路由
            case "/api/push":
                if (request.method === 'POST') {
                    response = await handler.pushBulk(request, ctx);
                }
                break;
            default:
                const unsubscribeMatch = realPathname.match(/^\/api\/unsubscribe\/([A-Za-z0-9]{22})$/);
                if (unsubscribeMatch && unsubscribeMatch[1]) {
                    response = await handler.unsubscribe(request, unsubscribeMatch[1], ctx);
                }
        }
    }

    // 兼容 Bark 风格的 /push 根路径用于批量推送
    if (!response && realPathname === '/push' && request.method === 'POST') {
        response = await handler.pushBulk(request, ctx);
    }
    
    // 单个推送路由分发
    const pushMatch = realPathname.match(/^\/([A-Za-z0-9]{22})(\/.*)?$/);
    if (!response && pushMatch && pushMatch[1]) {
        if (!util.validateBasicAuth(request)) {
            response = new Response('Unauthorized', { status: 401, headers: { 'WWW-Authenticate': 'Basic realm="restricted", charset="UTF-8"' } });
        } else {
            // 将请求分发到处理单个推送的 `pushSingle` 方法
            response = await handler.pushSingle(request, pushMatch[1], (pushMatch[2] || '').substring(1), ctx);
        }
    }

    // 如果所有路由都未匹配，返回 404 Not Found。
    if (!response) {
        response = util.responseJson({ 'code': 404, 'message': `Cannot ${request.method} ${realPathname}` }, { status: 404 });
    }
    
    // 统一为所有响应附加 CORS 头，确保跨源策略的一致性。
    const finalResponse = new Response(response.body, response);
    const headers = corsHeaders(allowedOrigin);
    for (const key in headers) {
        finalResponse.headers.set(key, headers[key]);
    }

    return finalResponse;
}

// --- 业务逻辑处理器 ---
class Handler {
    constructor(env) { this.env = env; this.db = new Database(env); }

    /** POST /api/subscribe */
    async subscribe(request) {
        if (request.method !== 'POST') return util.responseJson({ message: 'Method Not Allowed' }, { status: 405 });
        try {
            const sub = await request.json();
            if (!sub.endpoint || !sub.keys || !sub.keys.p256dh || !sub.keys.auth) {
                return util.responseJson({ message: 'Invalid subscription object' }, { status: 400 });
            }
            const key = await util.newShortUUID();
            await this.db.saveSubscription(key, sub);
            console.log(`新的订阅已存储, 密钥为: ${key}`);
            return util.responseJson({ status: 'ok', key: key }, { status: 200 });
        } catch (error) {
            console.error('订阅失败:', error);
            return util.responseJson({ message: 'Bad Request' }, { status: 400 });
        }
    }

    /** DELETE /api/unsubscribe/{key} */
    async unsubscribe(request, key, ctx) {
        if (request.method !== 'DELETE') return util.responseJson({ message: 'Method Not Allowed' }, { status: 405 });
        const existingSub = await this.db.getSubscription(key);
        if (!existingSub) return util.responseJson({ status: 'not_found' }, { status: 404 });
        // 使用 ctx.waitUntil 可以在响应返回后继续执行删除操作，轻微提升响应速度。
        ctx.waitUntil(this.db.deleteSubscription(key));
        console.log(`成功移除密钥: ${key}`);
        return util.responseJson({ status: 'ok' }, { status: 200 });
    }

    /** GET /api/vapid_public_key */
    async getVapidPublicKey() {
        const publicKey = this.env.VAPID_PUBLIC_KEY;
        if (!publicKey) {
            console.error('VAPID_PUBLIC_KEY 环境变量未设置。');
            return util.responseJson({ message: 'Server configuration error' }, { status: 500 });
        }
        return util.responseJson({ publicKey: publicKey }, { status: 200 });
    }

    /**
     * 核心的单个推送执行逻辑，被 `pushSingle` 和 `pushBulk` 复用。
     * 它封装了获取订阅、发送通知和处理 410 Gone 错误的核心流程。
     * @param {string} key - 订阅 key
     * @param {object} payload - 包含 title, body, icon 等信息的载荷对象
     * @param {ExecutionContext} ctx - 执行上下文
     */
    async _executePush(key, payload, ctx) {
        if (!payload || !payload.body) {
            const errorMsg = `推送至 key '${key}' 失败: body 是必需的。`;
            console.error(errorMsg);
            return Promise.reject(new WebPushError(errorMsg, 400));
        }

        const subscription = await this.db.getSubscription(key);
        if (!subscription) {
            const errorMsg = `推送至 key '${key}' 失败: 订阅未找到。`;
            console.warn(errorMsg);
            return Promise.reject(new WebPushError(errorMsg, 404));
        }
        
        try {
            // 将完整的 payload 对象序列化后发送给 Web Push 服务
            const webPush = new WebPush(this.env);
            await webPush.sendNotification(subscription, JSON.stringify(payload));
            console.log(`成功向密钥 '${key}' 发送推送通知`);
            return Promise.resolve({key: key, status: 'fulfilled'});
        } catch (error) {
            console.error(`为密钥 '${key}' 发送推送通知失败:`, error);
            // 如果订阅失效 (410 Gone)，从数据库中异步删除它。
            if (error instanceof WebPushError && error.statusCode === 410) {
                console.log(`订阅 '${key}' 已失效, 将其从数据库中移除`);
                ctx.waitUntil(this.db.deleteSubscription(key));
            }
            return Promise.reject({key: key, status: 'rejected', reason: error.message});
        }
    }

    /** 处理单个推送请求 ANY /{key}/{...} */
    async pushSingle(request, key, paramsStr, ctx) {
        let payload = {};
        // 1. (最低优先级) 从 URL 路径中解析参数，支持 /:key/:title/:body
        const pathParts = paramsStr.split('/').filter(s => s);
        if (pathParts.length === 1) {
            payload.body = pathParts[0];
        } else if (pathParts.length >= 2) {
            payload.title = pathParts[0];
            payload.body = pathParts.slice(1).join('/');
        }

        // 2. (中高优先级) 解析请求体或查询参数。
        const requestBody = {};
        const contentType = request.headers.get('content-type') || '';
        try {
            if (request.method === 'POST' && contentType.includes('application/json')) {
                Object.assign(requestBody, await request.json());
            } else if (request.method === 'POST' && contentType.includes('application/x-www-form-urlencoded')) {
                const fd = await request.formData();
                fd.forEach((v, k) => { requestBody[k] = v; });
            } else { // 默认处理 GET 请求的查询参数
                const { searchParams } = new URL(request.url);
                searchParams.forEach((v, k) => { requestBody[k] = v; });
            }
        } catch (e) { console.error("解析请求参数失败:", e); }
        
        // 3. (最高优先级) 合并参数，请求体/查询参数会覆盖路径参数
        payload = { ...payload, ...requestBody };

        // 4. URL解码并验证。
        try {
             for (const p in payload) {
                if (typeof payload[p] === 'string') {
                    payload[p] = decodeURIComponent(payload[p].replace(/\+/g, ' '));
                }
            }
        }
        catch (error) { return util.responseJson({ message: 'URL path parse failed' }, { status: 500 }); }
        if (!payload.body) return util.responseJson({ message: 'Push failed: body is required' }, { status: 400 });

        // 5. 调用核心逻辑执行推送
        try {
            await this._executePush(key, payload, ctx);
            return util.responseJson({ message: 'Push successful' }, { status: 200 });
        } catch (error) {
            const status = error.statusCode || 500;
            const message = (error && error.reason) || (error && error.message) || 'An unexpected error occurred';
            return util.responseJson({ message: `Push failed: ${message}` }, { status });
        }
    }

    /** 处理批量推送请求 POST /api/push 或 /push */
    async pushBulk(request, ctx) {
        let payload;
        try {
            payload = await request.json();
        } catch (e) {
            return util.responseJson({ message: 'Invalid JSON request' }, { status: 400 });
        }

        if (!payload.body) {
            return util.responseJson({ message: 'Push failed: body is required' }, { status: 400 });
        }

        // 收集所有需要推送的 keys，兼容 device_key 和 device_keys
        let keys = [];
        if (Array.isArray(payload.device_keys)) {
            keys.push(...payload.device_keys);
        }
        if (typeof payload.device_key === 'string') {
            keys.push(payload.device_key);
        }
        
        // 从载荷中移除 key 信息，得到纯净的、将要发送给每个订阅者的推送内容
        const { device_key, device_keys, ...pushPayload } = payload;
        
        // 使用 Set 去重，确保每个 key 只被推送一次
        const uniqueKeys = [...new Set(keys)];

        if (uniqueKeys.length === 0) {
            return util.responseJson({ message: 'Push failed: device_key or device_keys is required' }, { status: 400 });
        }
        
        console.log(`收到批量推送请求, 目标key数量: ${uniqueKeys.length}`);

        // 为每个 key 创建一个推送 promise
        const pushPromises = uniqueKeys.map(key => this._executePush(key, pushPayload, ctx));

        // 使用 `ctx.waitUntil` 确保所有推送任务在响应返回后仍能继续在后台执行完毕。
        // `Promise.allSettled` 确保即使部分推送失败，其他推送也会继续执行，增强了批量任务的健壮性。
        ctx.waitUntil(Promise.allSettled(pushPromises));

        // 立即返回成功响应，告知客户端任务已在后台启动，提供更好的用户体验
        return util.responseJson({ message: `Bulk push jobs for ${uniqueKeys.length} keys started` }, { status: 200 });
    }
}

// --- Web Push 协议实现 ---
class WebPushError extends Error { constructor(message, statusCode) { super(message); this.name = 'WebPushError'; this.statusCode = statusCode; } }

class WebPush {
    constructor(env) { this.env = env; }

    /** 发送 Web Push 通知的主流程 */
    async sendNotification(subscription, payload) {
        const vapidHeaders = await this.getVapidHeaders(subscription.endpoint);
        const { encryptedPayload, encryptionHeaders } = await this.encryptPayload(subscription, payload);
        const headers = { ...encryptionHeaders, ...vapidHeaders, 'TTL': '86400' };
        const response = await fetch(subscription.endpoint, { method: 'POST', body: encryptedPayload, headers: headers });
        if (!response.ok) {
            const body = await response.text();
            throw new WebPushError(`Push service returned an error: ${response.status} ${response.statusText}, Body: ${body}`, response.status);
        }
        return response;
    }
    
    /** 生成 VAPID 认证头 */
    async getVapidHeaders(audience) {
        const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT } = this.env;
        if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) throw new Error("VAPID keys must be configured.");

        // 清理私钥字符串，移除 PEM 头尾和空白字符，以兼容不同格式的输入
        const privateKeyB64 = VAPID_PRIVATE_KEY.replace(/-----BEGIN PRIVATE KEY-----/g, '').replace(/-----END PRIVATE KEY-----/g, '').replace(/\s/g, '');
        const privateKeyData = util.base64ToArrayBuffer(privateKeyB64);
        
        let privateKey;
        // 检查解码后私钥的长度，以判断是原始密钥还是 PKCS#8 格式
        if (privateKeyData.byteLength === 32) {
            // 如果是 32 字节，则判定为原始私钥，需要构建 JWK 对象来导入
            const publicKeyData = util.base64ToArrayBuffer(VAPID_PUBLIC_KEY);
            // VAPID 公钥应为未压缩格式 (0x04) + 32字节x + 32字节y = 65字节
            if (publicKeyData.byteLength !== 65) {
                throw new Error("When using a raw private key, the decoded VAPID public key must be 65 bytes long (uncompressed format).");
            }
            const jwk = {
                kty: 'EC',
                crv: 'P-256',
                d: util.urlBase64Encode(privateKeyData),
                x: util.urlBase64Encode(publicKeyData.slice(1, 33)),
                y: util.urlBase64Encode(publicKeyData.slice(33, 65)),
                ext: true
            };
            privateKey = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
        } else {
            // 否则，按原逻辑尝试作为 PKCS#8 格式导入
            privateKey = await crypto.subtle.importKey('pkcs8', privateKeyData, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
        }

        const audienceUrl = new URL(audience);
        const header = { alg: 'ES256', typ: 'JWT' };
        
        // 从环境变量 VAPID_SUBJECT 读取 subject，如果未设置则使用默认值
        const subject = VAPID_SUBJECT || "mailto:example@mail.com";

        // 动态构建 JWT 的 claims 对象
        const claims = {
            aud: audienceUrl.origin,
            exp: Math.floor(Date.now() / 1000) + (12 * 60 * 60),
            sub: subject,
        };

        const jwtInput = `${util.urlBase64Encode(JSON.stringify(header))}.${util.urlBase64Encode(JSON.stringify(claims))}`;
        const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, privateKey, new TextEncoder().encode(jwtInput));
        const jwt = `${jwtInput}.${util.urlBase64Encode(signature)}`;
        return { 'Authorization': `WebPush ${jwt}`, 'Crypto-Key': `p256ecdsa=${VAPID_PUBLIC_KEY}` };
    }
    
    /** 加密推送内容 (实现 RFC 8291) */
    async encryptPayload(subscription, payload) {
        // 1. 导入客户端公钥 (p256dh)
        const userPublicKeyData = util.base64ToArrayBuffer(subscription.keys.p256dh);
        const userPublicKey = await crypto.subtle.importKey('raw', userPublicKeyData, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
        // 2. 生成服务器自己的临时 ECDH 密钥对
        const asKeyPair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
        const applicationServerPublicKey = await crypto.subtle.exportKey('raw', asKeyPair.publicKey);
        // 3. 执行 ECDH 派生共享密钥
        const sharedSecret = await crypto.subtle.deriveBits({ name: 'ECDH', public: userPublicKey }, asKeyPair.privateKey, 256);
        // 4. 使用 HKDF 从共享密钥中派生出伪随机密钥 (PRK)
        const authSecret = util.base64ToArrayBuffer(subscription.keys.auth);
        const prkKeyMaterial = await crypto.subtle.importKey('raw', sharedSecret, 'HKDF', false, ['deriveKey', 'deriveBits']);
        const info = new Uint8Array('WebPush: info\0'.length + userPublicKeyData.length + applicationServerPublicKey.byteLength);
        let offset = 0;
        info.set(new TextEncoder().encode('WebPush: info\0'), offset); offset += 'WebPush: info\0'.length;
        info.set(new Uint8Array(userPublicKeyData), offset); offset += userPublicKeyData.length;
        info.set(new Uint8Array(applicationServerPublicKey), offset);
        const prkBits = await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: authSecret, info: info }, prkKeyMaterial, 256);
        const prk = await crypto.subtle.importKey('raw', prkBits, 'HKDF', false, ['deriveKey', 'deriveBits']);
        // 5. 从 PRK 派生出内容加密密钥 (CEK) 和 Nonce
        const salt = crypto.getRandomValues(new Uint8Array(16));
        const cek = await crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: salt, info: new TextEncoder().encode('Content-Encoding: aes128gcm\0') }, prk, { name: 'AES-GCM', length: 128 }, true, ['encrypt']);
        const nonce = await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: salt, info: new TextEncoder().encode('Content-Encoding: nonce\0') }, prk, 96);
        // 6. 准备待加密的记录：在明文后附加一个 0x02 字节作为记录分隔符。
        const plaintext = new TextEncoder().encode(payload);
        const record = new Uint8Array(plaintext.byteLength + 1);
        record.set(plaintext, 0);
        record.set([2], plaintext.byteLength);
        // 7. 使用 AES-GCM 加密
        const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce, tagLength: 128 }, cek, record);
        // 8. 组装最终的二进制 HTTP 请求体
        const header = new Uint8Array(21 + applicationServerPublicKey.byteLength);
        new Uint8Array(header.buffer, 0, 16).set(salt);

        const recordSize = 4096;
        new DataView(header.buffer, 16, 4).setUint32(0, recordSize, false); // false for big-endian

        new DataView(header.buffer, 20, 1).setUint8(0, applicationServerPublicKey.byteLength);
        new Uint8Array(header.buffer, 21).set(new Uint8Array(applicationServerPublicKey));
        
        const finalPayload = new Uint8Array(header.byteLength + encrypted.byteLength);
        finalPayload.set(header, 0);
        finalPayload.set(new Uint8Array(encrypted), header.byteLength);

        return { encryptedPayload: finalPayload.buffer, encryptionHeaders: { 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream' } };
    }
}

// --- 数据库封装 ---
class Database {
    constructor(env) { this.kv = env.database; }
    async getSubscription(key) { return this.kv.get(key, 'json'); }
    async saveSubscription(key, subscription) { await this.kv.put(key, JSON.stringify(subscription)); }
    async deleteSubscription(key) { await this.kv.delete(key); }
}

// --- 工具类 ---
class Util {
    getTimestamp() { return Math.floor(Date.now() / 1000); }
    arrayBufferToBase64(buffer) { let b = ''; const B = new Uint8Array(buffer); for (let i = 0; i < B.byteLength; i++) { b += String.fromCharCode(B[i]); } return btoa(b); }
    base64ToArrayBuffer(base64) { const s = atob(base64.replace(/-/g, '+').replace(/_/g, '/')); const l = s.length; const b = new Uint8Array(l); for (let i = 0; i < l; i++) { b[i] = s.charCodeAt(i); } return b; }
    urlBase64Encode(data) { const b = (typeof data === 'string') ? btoa(data) : this.arrayBufferToBase64(data); return b.replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, ''); }
    async newShortUUID() { const c = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'; const r = crypto.getRandomValues(new Uint8Array(22)); let R = ''; for (let i = 0; i < r.length; i++) { R += c[r[i] % c.length]; } return R; }
    validateBasicAuth(request) { if (!basicAuth) return true; return request.headers.get('Authorization') === 'Basic ' + btoa(basicAuth); }
    responseJson(data, options = {}) { const body = { ...data, timestamp: this.getTimestamp() }; const headers = { ...options.headers, 'content-type': 'application/json;charset=UTF-8' }; return new Response(JSON.stringify(body), { ...options, headers: headers }); }
}

const util = new Util();