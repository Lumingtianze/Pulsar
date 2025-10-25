/**
 * @file Service Worker - 推送通知与离线缓存核心
 * @description 该文件负责处理后台推送事件、将通知保存到 IndexedDB、
 * 管理通知点击行为，并通过 Workbox 提供离线访问能力。
 */

// 1. 核心依赖：从 Workbox 导入 precacheAndRoute
// Workbox 是一个强大的库，极大地简化了 Service Worker 的开发。
import { precacheAndRoute } from 'workbox-precaching';

// 2. 数据库常量定义
// 将数据库名、存储对象名和版本号定义为常量，便于维护。
const DB_NAME = 'notification-db';
const STORE_NAME = 'notifications';
const DB_VERSION = 1;

// 3. Workbox 预缓存
// self.__WB_MANIFEST 是一个由 vite-plugin-pwa 在构建时注入的特殊占位符。
// 它包含所有需要离线访问的前端静态资源（JS, CSS, HTML, 图片等）的文件清单。
// precacheAndRoute 函数会自动处理这些资源的缓存安装、更新和提供服务。
// 当应用离线时，对这些资源的请求会由 Service Worker 从缓存中直接响应。
precacheAndRoute(self.__WB_MANIFEST);

// 4. IndexedDB 数据库管理
// 创建一个单例的 Promise 来管理数据库连接。
// `dbPromise` 在 Service Worker 的全局作用域中只被初始化一次。
// 任何需要数据库的操作都可以 `await dbPromise` 来获取已打开的数据库实例，避免了重复打开。
let dbPromise = null;
function getDB() {
    if (!dbPromise) {
        dbPromise = new Promise((resolve, reject) => {
            const request = indexedDB.open(DB_NAME, DB_VERSION);
            
            // 当数据库需要升级（或首次创建）时调用
            request.onupgradeneeded = event => {
                const db = event.target.result;
                if (!db.objectStoreNames.contains(STORE_NAME)) {
                    // 创建一个名为 'notifications' 的对象存储空间，使用自增的 'id' 作为主键。
                    db.createObjectStore(STORE_NAME, { keyPath: 'id', autoIncrement: true });
                }
            };
            
            request.onsuccess = event => resolve(event.target.result);
            request.onerror = event => reject(event.target.error);
        });
    }
    return dbPromise;
}

/**
 * 推送事件的核心处理器。
 * `event.waitUntil` 会确保在 Service Worker 被系统休眠前，此函数内的所有异步操作都已完成。
 * @param {PushEvent} event - 收到的推送事件对象。
 */
async function handlePushEvent(event) {
    // 步骤 1: 解析推送数据。
    let pushData;
    try {
        // 推送数据通常是 JSON 格式的字符串。
        pushData = event.data.json();
    } catch (e) {
        console.error('[SW] 推送数据不是有效的 JSON 格式。', e);
        // 如果解析失败，提供一个默认的通知内容。
        pushData = { title: "消息格式错误", body: "收到一条无法解析的推送。" };
    }
    
    // 从推送数据中提取标题和正文，并提供默认值。
    const title = pushData.title || '新通知';
    
    // 动态构建通知的选项对象，以支持 Bark 风格的参数
    const options = {
        body: pushData.body || '您收到一条新消息。',
        // 如果推送数据中提供了 icon，则使用它，否则使用默认图标
        icon: pushData.icon || '/logo-192x192.png',
        // 如果推送数据中提供了 badge，则使用它，否则使用默认角标
        badge: pushData.badge || '/logo-192x192.png',
        // 使用 Bark 的 group 参数作为通知的 tag，这可以让相同 tag 的通知在通知中心自动分组或替换
        tag: pushData.group || 'Pulsar',
        // renotify 设置为 true 可以在替换已有通知时，依然提醒用户
        renotify: true,
        // 将推送数据附加到通知上，特别是 url，用于后续的点击事件处理
        data: {
            // 如果推送数据中提供了 url，则点击通知时打开此链接，否则默认打开首页
            url: pushData.url || '/',
        }
    };

    // 步骤 2: 将通知保存到 IndexedDB，以供历史记录页面展示。
    try {
        const db = await getDB();
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        
        // 将 `store.add` 操作包装在一个 Promise 中，以确保写入成功。
        await new Promise((resolve, reject) => {
            const request = store.add({
                title: title,
                body: options.body,
                timestamp: new Date().toISOString(),
            });
            request.onsuccess = () => resolve();
            request.onerror = () => reject(request.error);
        });

        console.log('[SW] 通知已成功保存到 IndexedDB。');
    } catch (error) {
        console.error('[SW] 保存通知到 IndexedDB 失败:', error);
    }
    
    // 步骤 3: 通知所有已打开的前端页面有新消息。
    // 这允许前端应用实时更新历史记录列表，而无需用户刷新。
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    clients.forEach(client => client.postMessage('new_notification'));

    // 步骤 4: 显示系统通知。这是用户最终会看到的弹窗。
    await self.registration.showNotification(title, options);
}

/**
 * 'push' 事件的监听器。
 * 这是从服务器接收到推送消息的入口点。
 */
self.addEventListener('push', (event) => {
    console.log('[SW] 收到 Push 事件。');
    // 使用 `waitUntil` 来延长 Service Worker 的生命周期，
    // 直到 handlePushEvent 函数中的所有异步操作（如数据库写入）全部完成。
    event.waitUntil(handlePushEvent(event));
});

/**
 * 'notificationclick' 事件的监听器。
 * 处理用户点击系统通知时的行为。
 */
self.addEventListener('notificationclick', (event) => {
    // 首先关闭被点击的通知。
    event.notification.close();

    // `waitUntil` 确保在点击处理逻辑完成前，Service Worker 不会终止。
    event.waitUntil(
        self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(clientList => {
            // 检查是否已经有应用的标签页被打开。
            for (const client of clientList) {
                // 如果找到一个已打开的窗口，并且它具有 `focus` 方法，则激活它。
                if (client.url === '/' && 'focus' in client) {
                    return client.focus();
                }
            }
            // 如果没有找到已打开的窗口，则打开一个新的。
            if (self.clients.openWindow) {
                // 使用附加在通知上的 `data.url` 来决定打开哪个页面。
                const urlToOpen = event.notification.data.url || '/';
                return self.clients.openWindow(urlToOpen);
            }
        })
    );
});