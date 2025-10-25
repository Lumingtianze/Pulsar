// src/lib/db.js

const DB_NAME = 'notification-db';
const STORE_NAME = 'notifications';
const DB_VERSION = 1;

// 封装成一个独立的模块，方便在 Service Worker 和 Vue 应用中复用和维护
const dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = event => {
        const db = event.target.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME, { keyPath: 'id', autoIncrement: true });
        }
    };
    request.onsuccess = event => resolve(event.target.result);
    request.onerror = event => reject(event.target.error);
});

/**
 * 从 IndexedDB 加载所有通知
 * @returns {Promise<Array>} 通知数组
 */
export async function loadNotifications() {
    try {
        const db = await dbPromise;
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        return await new Promise((resolve, reject) => {
            const request = store.getAll();
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
    } catch (err) {
        console.error('Failed to load history from IndexedDB:', err);
        throw new Error('Could not access notification history storage.');
    }
}

/**
 * 从 IndexedDB 删除一条通知
 * @param {number} id 要删除的通知ID
 */
export async function deleteNotification(id) {
    const db = await dbPromise;
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    await new Promise((resolve, reject) => {
        const request = store.delete(id);
        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
    });
}

/**
 * 清空所有通知
 */
export async function clearAllNotifications() {
    const db = await dbPromise;
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    await new Promise((resolve, reject) => {
        const request = store.clear();
        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
    });
}