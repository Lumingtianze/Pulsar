// src/lib/state.js

import { reactive, readonly } from 'vue';

// 辅助函数：从 localStorage 加载并初始化服务器状态
function loadInitialServerState() {
    let servers = [];
    try {
        const storedServers = JSON.parse(localStorage.getItem('pulsar_servers'));
        if (Array.isArray(storedServers) && storedServers.length > 0) {
            servers = storedServers;
        }
    } catch (e) {
        console.error("Failed to parse servers from localStorage", e);
    }
    
    if (servers.length === 0) {
        servers.push(window.location.origin);
    }

    const currentServer = localStorage.getItem('pulsar_current_server') || servers[0];
    
    if (!servers.includes(currentServer)) {
        localStorage.setItem('pulsar_current_server', servers[0]);
        return { servers, currentServer: servers[0] };
    }

    return { servers, currentServer };
}

// 创建一个全局、响应式的状态对象
const state = reactive({
    isInitialized: false,
    isLoading: true, // 这个 isLoading 现在主要用于应用级别的初始化过程
    statusText: 'Initializing...',
    isSubscribed: false,
    pushKey: '',
    applicationServerKey: '',
    currentSubscription: null,
    servers: [],
    currentServer: '',
    serverStatus: 'initializing', 
});

// 初始化时加载服务器状态并赋值
const { servers, currentServer } = loadInitialServerState();
state.servers = servers;
state.currentServer = currentServer;

// 我们只暴露一个只读版本的 state 和一个明确的设置方法
export const appState = readonly(state);

export function setAppState(newState) {
    if (newState.servers) {
        localStorage.setItem('pulsar_servers', JSON.stringify(newState.servers));
    }
    if (newState.currentServer) {
        localStorage.setItem('pulsar_current_server', newState.currentServer);
    }
    Object.assign(state, newState);
}

/**
 * 检查服务器状态的独立函数
 * 通过请求 VAPID 公钥来验证服务器是否可用。
 * 这个函数应该在应用启动或服务器地址切换后调用。
 */
export async function checkServerStatus() {
    // 调用前立即设置为 initializing 状态
    setAppState({ serverStatus: 'initializing' });
    try {
        const response = await fetch(`${state.currentServer}/api/vapid_public_key`);
        if (!response.ok) {
            throw new Error(`Server returned status: ${response.status}`);
        }
        const data = await response.json();
        if (data.publicKey) {
            // 只要成功获取公钥，就认为服务器正常
            setAppState({ serverStatus: 'ok', applicationServerKey: data.publicKey });
        } else {
            throw new Error('VAPID public key was not found in the server response.');
        }
    } catch (error) {
        console.error(`Status check failed for server ${state.currentServer}:`, error);
        setAppState({ serverStatus: 'error' });
    }
}
