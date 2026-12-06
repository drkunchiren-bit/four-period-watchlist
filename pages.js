// GitHub Pages only hosts UI assets and backend.json. Login and data stay behind the tunnel.
window.pagesClient = (() => {
    let origin;
    let token;
    let connect;
    let discovery;
    const dialog = document.createElement('dialog');
    dialog.id = 'pages-login';
    dialog.innerHTML = '<form><h2>四周期看盘</h2><p>通过 Cloudflare 隧道连接本机行情</p>' +
        '<label>登录密钥<input name="key" type="password" required maxlength="128" autocomplete="current-password"></label>' +
        '<p id="pages-connection" role="status"></p><button class="primary">登录</button></form>';
    document.body.append(dialog);
    const form = dialog.querySelector('form');
    const message = dialog.querySelector('[role="status"]');
    const button = form.querySelector('button');
    const keyInput = form.elements.key;
    const keyLabel = keyInput.closest('label');
    dialog.addEventListener('cancel', event => event.preventDefault());

    async function discover() {
        const response = await fetch('backend.json', {cache:'no-store', signal:AbortSignal.timeout(8000)});
        if (!response.ok) throw new Error('后端地址配置暂不可用');
        const {origin:configured} = await response.json();
        if (!/^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/.test(configured)) throw new Error('后端地址配置无效');
        return configured;
    }

    function open(text='') {
        token = undefined;
        keyInput.value = '';
        keyInput.disabled = false;
        keyLabel.style.display = '';
        button.textContent = '登录';
        message.textContent = text;
        if (!dialog.open) dialog.showModal();
    }

    async function request(route, options={}) {
        if (!token || !origin) throw new Error('请先登录');
        const {headers={}, ...rest}=options;
        const response = await fetch(origin+'/pages/'+route, {
            signal:AbortSignal.timeout(15000), ...rest, redirect:'error', credentials:'omit', cache:'no-store',
            headers:{...headers, Authorization:'Bearer '+token}
        });
        if (response.status === 401) open('登录已过期，请重新输入密钥');
        return response;
    }

    function connectionError(error) {
        return error.name === 'TypeError' || error.name === 'TimeoutError';
    }

    async function signIn(key) {
        for (let attempt = 0; attempt < 2; attempt++) {
            message.textContent = attempt ? '连接中断，正在重试…' : '正在连接本机后端…';
            origin = await (attempt ? discover() : discovery || discover());
            discovery = null;
            let response;
            try {
                response = await fetch(origin+'/pages/login', {
                    method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({key,first:true}),
                    credentials:'omit', redirect:'error', signal:AbortSignal.timeout(45000)
                });
            } catch (error) {
                if (attempt === 0 && connectionError(error)) continue;
                throw error;
            }
            if (attempt === 0 && [502, 503, 504].includes(response.status)) continue;
            if (response.status === 401) throw new Error('密钥有误，请核对后重试');
            if (!response.ok) throw new Error('本机后端暂不可用，请在 Mac 上运行启动脚本');
            const session = await response.json();
            if (!/^[A-Za-z0-9_-]{43}$/.test(session.token)) throw new Error('登录响应无效');
            token = session.token;
            delete session.token;
            return session.version ? session : null;
        }
    }

    form.onsubmit = async event => {
        event.preventDefault();
        button.disabled = true;
        try {
            let first;
            if (!token) {
                try {
                    first=await signIn(keyInput.value.trim());
                } catch (error) {
                    if (!connectionError(error)) keyInput.value = '';
                    message.textContent = connectionError(error)
                        ? '连接本机后端超时。请重试，或在 Mac 上检查隧道。'
                        : error.message;
                    return;
                }
            }
            keyInput.value = '';
            keyInput.disabled = true;
            keyLabel.style.display = 'none';
            button.textContent = '重试加载行情';
            message.textContent = '已登录，正在加载行情…';
            await connect(first);
            dialog.close();
        } catch (error) {
            if (token) {
                message.textContent = connectionError(error)
                    ? '密钥已验证，行情加载超时。请重试加载。'
                    : error.message;
            }
        } finally {
            button.disabled = false;
        }
    };

    async function logout() {
        try { await request('logout',{method:'POST'}); } finally { open('已退出登录'); }
    }

    return {request, logout, start(onConnect) {connect=onConnect;discovery=discover().catch(()=>discover());discovery.catch(()=>{discovery=null});open();}};
})();
