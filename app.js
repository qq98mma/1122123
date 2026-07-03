// ============================================================
//  LongMage 文件托管 - 主逻辑 (app.js)
// ============================================================

(function() {
    'use strict';

    // ===== 状态 =====
    const token = localStorage.getItem('token');
    const username = localStorage.getItem('username');
    let currentFiles = [];
    let modalFileId = null;
    let confirmCallback = null;
    let promptCallback = null;
    let currentPage = 'dashboard';
    let userId = localStorage.getItem('userId');

    if (!userId && token) {
        try {
            const parts = token.split('.');
            if (parts.length === 3) {
                const payload = JSON.parse(atob(parts[1]));
                if (payload.userId) {
                    userId = payload.userId;
                    localStorage.setItem('userId', userId);
                }
            }
        } catch (e) {}
    }

    // ===== DOM 引用 =====
    const $ = (sel) => document.querySelector(sel);
    const $$ = (sel) => document.querySelectorAll(sel);

    const sidebar = $('#sidebar');
    const sidebarToggle = $('#sidebarToggle');
    const main = $('.main');
    const toast = $('#toast');

    // ============================================================
    //  工具函数
    // ============================================================

    function formatFileSize(bytes) {
        if (!bytes || bytes < 0) return '--';
        if (bytes < 1024) return bytes + ' B';
        if (bytes < 1048576) return (bytes / 1024).toFixed(1) + ' KB';
        if (bytes < 1073741824) return (bytes / 1048576).toFixed(1) + ' MB';
        return (bytes / 1073741824).toFixed(2) + ' GB';
    }

    function getHeaders() {
        const t = localStorage.getItem('token');
        if (!t) { window.location.href = '/login'; return {}; }
        return {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${t}`
        };
    }

    function showToast(message, type = 'info') {
        if (!toast) return;
        toast.textContent = message;
        toast.className = `toast ${type}`;
        requestAnimationFrame(() => toast.classList.add('show'));
        clearTimeout(toast._hide);
        toast._hide = setTimeout(() => toast.classList.remove('show'), 3000);
    }

    function getFileIconClass(filename) {
        const ext = filename.split('.').pop().toLowerCase();
        const map = {
            'jpg': 'fa-file-image', 'jpeg': 'fa-file-image', 'png': 'fa-file-image',
            'gif': 'fa-file-image', 'webp': 'fa-file-image', 'heic': 'fa-file-image',
            'mp4': 'fa-file-video', 'avi': 'fa-file-video', 'mkv': 'fa-file-video',
            'mov': 'fa-file-video', 'mp3': 'fa-file-audio', 'wav': 'fa-file-audio',
            'flac': 'fa-file-audio', 'aac': 'fa-file-audio', 'pdf': 'fa-file-pdf',
            'zip': 'fa-file-archive', 'rar': 'fa-file-archive', '7z': 'fa-file-archive',
            'tar': 'fa-file-archive', 'gz': 'fa-file-archive', 'doc': 'fa-file-word',
            'docx': 'fa-file-word', 'xls': 'fa-file-excel', 'xlsx': 'fa-file-excel',
            'ppt': 'fa-file-powerpoint', 'pptx': 'fa-file-powerpoint',
            'txt': 'fa-file-alt', 'log': 'fa-file-alt', 'md': 'fa-file-alt',
            'exe': 'fa-file-code', 'msi': 'fa-file-code', 'sh': 'fa-file-code',
            'bat': 'fa-file-code', 'cmd': 'fa-file-code', 'bin': 'fa-file-code'
        };
        return map[ext] || 'fa-file';
    }

    function isExecutable(filename) {
        const exts = ['exe', 'msi', 'sh', 'bat', 'cmd', 'bin', 'appimage', 'deb', 'rpm', 'com', 'scr'];
        const ext = filename.split('.').pop().toLowerCase();
        return exts.includes(ext);
    }

    // ============================================================
    //  确认 & 提示框
    // ============================================================

    function showConfirm(title, message, type = 'danger') {
        return new Promise((resolve) => {
            const overlay = $('#confirmOverlay');
            $('#confirmTitle').textContent = title;
            $('#confirmMessage').textContent = message;
            const icon = $('#confirmIcon');
            icon.textContent = type === 'danger' ? '⚠️' : '❓';
            icon.className = `icon ${type}`;
            const btn = $('#confirmBtn');
            btn.className = type === 'danger' ? 'btn btn-confirm-danger' : 'btn btn-confirm-primary';
            overlay.classList.add('active');
            confirmCallback = resolve;
        });
    }

    function closeConfirm() {
        const overlay = $('#confirmOverlay');
        overlay.classList.remove('active');
        if (confirmCallback) { confirmCallback(false); confirmCallback = null; }
    }

    function executeConfirm() {
        const overlay = $('#confirmOverlay');
        overlay.classList.remove('active');
        if (confirmCallback) { confirmCallback(true); confirmCallback = null; }
    }

    function openPrompt(title, desc, callback, defaultValue = '') {
        $('#promptTitle').textContent = title;
        $('#promptDesc').textContent = desc;
        $('#promptInput').value = defaultValue;
        $('#promptOverlay').classList.add('active');
        promptCallback = callback;
        setTimeout(() => { $('#promptInput').focus(); $('#promptInput').select(); }, 100);
    }

    function closePrompt() {
        $('#promptOverlay').classList.remove('active');
        promptCallback = null;
    }

    function confirmPrompt() {
        const value = $('#promptInput').value.trim();
        if (promptCallback) { promptCallback(value); }
        closePrompt();
    }

    // ============================================================
    //  侧边栏
    // ============================================================

    function toggleSidebar() {
        sidebar.classList.toggle('open');
    }

    function closeSidebar() {
        sidebar.classList.remove('open');
    }

    function switchPage(page) {
        if (currentPage === page) return;
        currentPage = page;

        $$('.nav-item[data-page]').forEach(n => n.classList.remove('active'));
        const target = $(`.nav-item[data-page="${page}"]`);
        if (target) target.classList.add('active');

        $$('.page').forEach(p => p.classList.remove('active'));
        const pageEl = $(`#page-${page}`);
        if (pageEl) pageEl.classList.add('active');

        closeSidebar();

        if (page === 'dashboard') loadDashboard();
        else if (page === 'my') loadFiles();
        else if (page === 'traffic') loadTraffic();
    }

    // ============================================================
    //  模态框
    // ============================================================

    function openModal(fileId) {
        if (!fileId) { showToast('❌ 文件 ID 无效', 'error'); return; }
        const file = currentFiles.find(f => f.id === fileId);
        if (!file) { showToast('❌ 文件不存在', 'error'); return; }

        modalFileId = fileId;
        $('#modalTitle').textContent = file.originalFilename;
        $('#modalFilename').textContent = file.originalFilename;
        $('#modalSize').textContent = formatFileSize(file.fileSize);
        $('#modalTime').textContent = new Date(file.createdAt).toLocaleString();
        $('#modalUrl').textContent = file.fileUrl;
        $('#modalIcon').className = `fas ${file.icon || getFileIconClass(file.originalFilename)}`;
        if (file.isExecutable) {
            $('#modalIcon').classList.add('executable');
        }

        $('#modalDeleteBtn').onclick = function() { deleteFromModal(fileId); };
        $('#imageModal').classList.add('active');
    }

    function closeModal() {
        $('#imageModal').classList.remove('active');
        modalFileId = null;
    }

    // ============================================================
    //  复制功能
    // ============================================================

    function copyUrl(url) {
        if (!url) { showToast('❌ 没有链接可复制', 'error'); return; }
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(url).then(() => showToast('✅ 链接已复制！', 'success'))
                .catch(() => fallbackCopy(url));
        } else { fallbackCopy(url); }
    }

    function fallbackCopy(text) {
        const input = document.createElement('input');
        input.value = text;
        input.style.position = 'fixed';
        input.style.opacity = '0';
        input.style.left = '-9999px';
        document.body.appendChild(input);
        input.select();
        try {
            const success = document.execCommand('copy');
            showToast(success ? '✅ 链接已复制！' : '📋 请手动复制：' + text, success ? 'success' : 'info');
        } catch (err) { showToast('📋 请手动复制：' + text, 'info'); }
        document.body.removeChild(input);
    }

    function copyModalUrl() {
        const urlEl = $('#modalUrl');
        const url = urlEl.textContent;
        if (url && url !== '-') { copyUrl(url); } else { showToast('❌ 没有链接可复制', 'error'); }
    }

    // ============================================================
    //  仪表盘
    // ============================================================

    async function loadDashboard() {
        try {
            const res = await fetch('/api/stats');
            const data = await res.json();
            if (data.success) {
                const s = data.stats;
                $('#dashUsers').textContent = s.totalUsers || 0;
                $('#dashFiles').textContent = s.totalFiles || 0;
                $('#dashStorage').textContent = s.totalStorageFormatted || '0 B';
                $('#dashToday').textContent = s.todayFiles || 0;
                $('#dashNewUsers').textContent = s.newUsersWeek || 0;
                $('#dashNewFiles').textContent = s.newFilesWeek || 0;
            }
        } catch (err) { console.error('仪表盘加载失败', err); }
    }

    // ============================================================
    //  文件列表
    // ============================================================

    async function loadFiles() {
        const container = $('#fileList');
        try {
            const res = await fetch('/api/files', { headers: getHeaders() });
            const data = await res.json();
            if (!data.success) { container.innerHTML = `<div class="empty"><i class="fas fa-exclamation-triangle"></i><p>${data.error || '加载失败'}</p></div>`; return; }

            currentFiles = data.files || [];

            const quotaRes = await fetch('/api/quota', { headers: getHeaders() });
            const quotaData = await quotaRes.json();
            if (quotaData.success) {
                const q = quotaData.quota;
                $('#fileCount').textContent = q.filesCount || 0;
                $('#storageUsed').textContent = formatFileSize(q.storageUsed) + ' / ' + formatFileSize(q.storageLimit);
                $('#trafficDisplay').textContent = formatFileSize(q.downloadTraffic || 0);
            }

            if (currentFiles.length === 0) {
                container.innerHTML = `<div class="empty"><i class="fas fa-inbox"></i><p>还没有文件，上传一个吧！</p></div>`;
                return;
            }
            container.innerHTML = renderFiles(currentFiles);
        } catch (err) {
            container.innerHTML = `<div class="empty"><i class="fas fa-exclamation-triangle"></i><p>加载失败：${err.message}</p></div>`;
        }
    }

    function renderFiles(files) {
        return `<div class="file-grid">${files.map(f => {
            const iconClass = f.icon || getFileIconClass(f.originalFilename);
            const isExec = f.isExecutable || isExecutable(f.originalFilename);
            return `
                <div class="file-card" onclick="openModal('${f.id}')">
                    <div class="icon ${isExec ? 'executable' : ''}"><i class="fas ${iconClass}"></i></div>
                    <div class="name" title="${f.originalFilename}">${f.originalFilename}</div>
                    <div class="meta">${formatFileSize(f.fileSize)} · ${new Date(f.createdAt).toLocaleDateString()}</div>
                    <div class="actions">
                        <button class="btn-copy" onclick="event.stopPropagation();copyUrl('${f.fileUrl}')"><i class="fas fa-copy"></i> 链接</button>
                        <button class="btn-delete" onclick="event.stopPropagation();deleteFileDirect('${f.id}')"><i class="fas fa-trash"></i></button>
                    </div>
                </div>
            `;
        }).join('')}</div>`;
    }

    // ============================================================
    //  删除
    // ============================================================

    async function deleteFileDirect(fileId) {
        if (!fileId) { showToast('❌ 文件 ID 无效', 'error'); return; }
        const file = currentFiles.find(f => f.id === fileId);
        if (!file) { showToast('❌ 文件不存在', 'error'); return; }
        const confirmed = await showConfirm('🗑️ 删除文件', `确定要删除「${file.originalFilename}」吗？此操作不可恢复！`, 'danger');
        if (!confirmed) return;
        try {
            const res = await fetch(`/api/file/${fileId}`, { method: 'DELETE', headers: getHeaders() });
            const data = await res.json();
            if (data.success) { showToast('✅ 已删除', 'success'); closeModal(); loadFiles(); }
            else { showToast('❌ ' + (data.error || '删除失败'), 'error'); }
        } catch (err) { showToast('❌ 网络错误', 'error'); }
    }

    async function deleteFromModal(fileId) {
        if (!fileId) fileId = modalFileId;
        if (!fileId) { showToast('❌ 文件 ID 无效，请刷新页面重试', 'error'); return; }
        const file = currentFiles.find(f => f.id === fileId);
        if (!file) { showToast('❌ 文件不存在，请刷新页面', 'error'); return; }
        closeModal();
        await new Promise(r => setTimeout(r, 300));
        const confirmed = await showConfirm('🗑️ 删除文件', `确定要删除「${file.originalFilename}」吗？此操作不可恢复！`, 'danger');
        if (!confirmed) return;
        try {
            const res = await fetch(`/api/file/${fileId}`, { method: 'DELETE', headers: getHeaders() });
            const data = await res.json();
            if (data.success) { showToast('✅ 已删除', 'success'); modalFileId = null; loadFiles(); }
            else { showToast('❌ ' + (data.error || '删除失败'), 'error'); }
        } catch (err) { showToast('❌ 网络错误', 'error'); }
    }

    // ============================================================
    //  上传
    // ============================================================

    const uploadZone = $('#uploadZone');
    const fileInput = $('#fileInput');
    const fileInfo = $('#fileInfo');
    const fileName = $('#fileName');

    if (uploadZone) {
        uploadZone.addEventListener('click', () => fileInput?.click());
        uploadZone.addEventListener('dragover', (e) => { e.preventDefault(); uploadZone.classList.add('dragover'); });
        uploadZone.addEventListener('dragleave', () => uploadZone.classList.remove('dragover'));
        uploadZone.addEventListener('drop', (e) => {
            e.preventDefault();
            uploadZone.classList.remove('dragover');
            if (e.dataTransfer.files.length) handleFiles(e.dataTransfer.files);
        });
    }

    if (fileInput) {
        fileInput.addEventListener('change', () => {
            if (fileInput.files.length) { handleFiles(fileInput.files); }
            fileInput.value = '';
        });
    }

    async function handleFiles(files) {
        for (const file of files) {
            if (file.size > 100 * 1024 * 1024) {
                showToast(`❌ ${file.name} 超过 100MB 限制`, 'error');
                continue;
            }

            if (fileName) fileName.textContent = `${file.name} (上传中...)`;
            if (fileInfo) fileInfo.classList.add('show');

            const formData = new FormData();
            formData.append('file', file);

            try {
                const res = await fetch('/api/upload', {
                    method: 'POST',
                    headers: { 'Authorization': `Bearer ${token}` },
                    body: formData
                });

                const data = await res.json();

                if (data.success) {
                    showToast(`✅ ${file.name} 上传成功！`, 'success');
                    loadFiles();
                    if (fileInfo) fileInfo.classList.remove('show');
                } else {
                    const errorMsg = data.error || '上传失败';
                    showToast(`❌ ${file.name}: ${errorMsg}`, 'error');
                    if (fileInfo) fileInfo.classList.remove('show');
                }
            } catch (err) {
                showToast(`❌ ${file.name}: 网络连接失败，请检查网络后重试`, 'error');
                if (fileInfo) fileInfo.classList.remove('show');
            }
        }
    }

    // ============================================================
    //  下载流量
    // ============================================================

    async function loadTraffic() {
        try {
            const res = await fetch('/api/quota', { headers: getHeaders() });
            const data = await res.json();
            if (data.success) {
                const q = data.quota;
                $('#trafficAmount').textContent = formatFileSize(q.downloadTraffic || 0);
            }

            const signinRes = await fetch('/api/signin/status', { headers: getHeaders() });
            const signinData = await signinRes.json();
            if (signinData.success) {
                const btn = $('#signinBtn');
                if (signinData.signedIn) {
                    btn.disabled = true;
                    btn.textContent = '✅ 今日已签到';
                } else {
                    btn.disabled = false;
                    btn.textContent = '📥 签到领流量';
                }
            }
        } catch (err) {
            showToast('❌ 加载流量信息失败', 'error');
        }
    }

    async function handleSignIn() {
        const btn = $('#signinBtn');
        btn.disabled = true;
        btn.textContent = '⏳ 签到中...';

        try {
            const res = await fetch('/api/signin', { method: 'POST', headers: getHeaders() });
            const data = await res.json();
            if (data.success) {
                showToast(`✅ ${data.message}`, 'success');
                $('#trafficAmount').textContent = data.totalTrafficFormatted;
                btn.textContent = '✅ 今日已签到';
            } else {
                showToast('❌ ' + (data.error || '签到失败'), 'error');
                btn.disabled = false;
                btn.textContent = '📥 签到领流量';
            }
        } catch (err) {
            showToast('❌ 网络错误', 'error');
            btn.disabled = false;
            btn.textContent = '📥 签到领流量';
        }
    }

    // ============================================================
    //  注销 & 退出
    // ============================================================

    async function handleDeleteAccount() {
        const confirmed = await showConfirm('⚠️ 注销账号', '确定要注销账号吗？所有文件将被永久删除！', 'danger');
        if (!confirmed) return;
        const confirmed2 = await showConfirm('⚠️ 最后确认', '再次确认：所有数据将丢失！', 'danger');
        if (!confirmed2) return;
        try {
            const res = await fetch('/api/logout', { method: 'POST', headers: getHeaders() });
            const data = await res.json();
            if (data.success) { localStorage.clear(); showToast('✅ 账号已注销', 'success'); setTimeout(() => window.location.href = '/login', 1500); }
            else { showToast('❌ ' + (data.error || '注销失败'), 'error'); }
        } catch (err) { showToast('❌ 网络错误', 'error'); }
    }

    async function handleLogout() {
        const confirmed = await showConfirm('退出登录', '确定要退出登录吗？', 'warning');
        if (!confirmed) return;
        localStorage.clear();
        window.location.href = '/login';
    }

    // ============================================================
    //  初始化
    // ============================================================

    document.addEventListener('DOMContentLoaded', function() {
        if (!token || !username) { window.location.href = '/login'; return; }
        $('#usernameDisplay').textContent = '@' + username;

        $$('.page').forEach(p => p.classList.remove('active'));
        const dashPage = $('#page-dashboard');
        if (dashPage) dashPage.classList.add('active');
        $$('.nav-item[data-page]').forEach(n => n.classList.remove('active'));
        const dashNav = $('.nav-item[data-page="dashboard"]');
        if (dashNav) dashNav.classList.add('active');

        if (sidebarToggle) sidebarToggle.addEventListener('click', toggleSidebar);

        $$('.nav-item[data-page]').forEach(item => {
            item.addEventListener('click', function() { switchPage(this.dataset.page); });
        });

        const uploadNavBtn = $('#uploadNavBtn');
        if (uploadNavBtn) uploadNavBtn.addEventListener('click', () => { switchPage('my'); });

        const logoutBtn = $('#logoutBtn');
        if (logoutBtn) logoutBtn.addEventListener('click', handleLogout);
        const logoutSidebarBtn = $('#logoutSidebarBtn');
        if (logoutSidebarBtn) logoutSidebarBtn.addEventListener('click', handleLogout);

        const deleteAccountBtn = $('#deleteAccountBtn');
        if (deleteAccountBtn) deleteAccountBtn.addEventListener('click', handleDeleteAccount);

        const closeModalBtn = $('#closeModalBtn');
        if (closeModalBtn) closeModalBtn.addEventListener('click', closeModal);
        const closeModalFooterBtn = $('#closeModalFooterBtn');
        if (closeModalFooterBtn) closeModalFooterBtn.addEventListener('click', closeModal);
        const imageModal = $('#imageModal');
        if (imageModal) imageModal.addEventListener('click', (e) => { if (e.target === imageModal) closeModal(); });

        const confirmCancelBtn = $('#confirmCancelBtn');
        if (confirmCancelBtn) confirmCancelBtn.addEventListener('click', closeConfirm);
        const confirmBtn = $('#confirmBtn');
        if (confirmBtn) confirmBtn.addEventListener('click', executeConfirm);
        const confirmOverlay = $('#confirmOverlay');
        if (confirmOverlay) confirmOverlay.addEventListener('click', (e) => { if (e.target === confirmOverlay) closeConfirm(); });

        const promptCancelBtn = $('#promptCancelBtn');
        if (promptCancelBtn) promptCancelBtn.addEventListener('click', closePrompt);
        const promptConfirmBtn = $('#promptConfirmBtn');
        if (promptConfirmBtn) promptConfirmBtn.addEventListener('click', confirmPrompt);
        const promptOverlay = $('#promptOverlay');
        if (promptOverlay) promptOverlay.addEventListener('click', (e) => { if (e.target === promptOverlay) closePrompt(); });
        const promptInput = $('#promptInput');
        if (promptInput) {
            promptInput.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') confirmPrompt();
                if (e.key === 'Escape') closePrompt();
            });
        }

        const signinBtn = $('#signinBtn');
        if (signinBtn) signinBtn.addEventListener('click', handleSignIn);

        const copyModalUrlBtn = $('#copyModalUrlBtn');
        if (copyModalUrlBtn) copyModalUrlBtn.addEventListener('click', copyModalUrl);

        loadDashboard();

        main.addEventListener('click', () => { if (window.innerWidth <= 768) closeSidebar(); });
    });

    window.openModal = openModal;
    window.closeModal = closeModal;
    window.copyUrl = copyUrl;
    window.copyModalUrl = copyModalUrl;
    window.deleteFileDirect = deleteFileDirect;
    window.deleteFromModal = deleteFromModal;
    window.handleLogout = handleLogout;
    window.handleDeleteAccount = handleDeleteAccount;
    window.switchPage = switchPage;
    window.toggleSidebar = toggleSidebar;
    window.handleSignIn = handleSignIn;

})();