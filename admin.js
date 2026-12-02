import { initializeApp } from "https://www.gstatic.com/firebasejs/11.9.1/firebase-app.js";
    import { getDatabase, ref, push, onValue, update, remove, get, set, off, child, query, orderByChild, startAt, limitToLast } from "https://www.gstatic.com/firebasejs/11.9.1/firebase-database.js";
    import { getAuth, initializeAuth, signInWithEmailAndPassword, onAuthStateChanged, signOut, EmailAuthProvider, reauthenticateWithCredential, setPersistence, inMemoryPersistence, browserLocalPersistence } from "https://www.gstatic.com/firebasejs/11.9.1/firebase-auth.js";

    import { configAturan, config7, config8, config9 } from "./firebase-config.js?v=1";

    const appAturan = initializeApp(configAturan, "appAturan");
    const app7 = initializeApp(config7, "app7");
    const app8 = initializeApp(config8, "app8");
    const app9 = initializeApp(config9, "app9");

    const authAturan = initializeAuth(appAturan, { persistence: browserLocalPersistence });
    const dbAturan = getDatabase(appAturan);

    const auth7 = initializeAuth(app7, { persistence: browserLocalPersistence });
    const db7 = getDatabase(app7);

    const auth8 = initializeAuth(app8, { persistence: browserLocalPersistence });
    const db8 = getDatabase(app8);

    const auth9 = initializeAuth(app9, { persistence: browserLocalPersistence });
    const db9 = getDatabase(app9);

    const defaultLocationCoordinate = '-7.868779, 110.284737';
    const THIRTY_DAYS_IN_MS = 30 * 24 * 60 * 60 * 1000;
    const FIFTEEN_MINUTES_IN_MS = 15 * 60 * 1000;
    const VALID_ROMBELS = ['7A', '7B', '7C', '7D', '7E', '7F', '8A', '8B', '8C', '8D', '8E', '8F', '9A', '9B', '9C', '9D', '9E', '9F'];
    const DASHBOARD_DISPLAY_GRACE_MS = 30 * 60 * 1000;
    const PROGRESS_STUCK_ZERO_MS = 10 * 60 * 1000;
    const PROGRESS_STUCK_MOVING_MS = 15 * 60 * 1000;

    function computeStuckThresholdMinutes(computedStatus, jumlahDijawab, totalSoal, examStartTime, lastAnswerSaveTimestamp) {
        if (computedStatus !== 'Sedang mengerjakan') return false;

        if (totalSoal && jumlahDijawab !== null && jumlahDijawab !== undefined && jumlahDijawab >= totalSoal) return false;

        const belumAdaJawaban = (jumlahDijawab === null || jumlahDijawab === undefined || jumlahDijawab <= 0);
        if (belumAdaJawaban) {
            return (examStartTime && (Date.now() - examStartTime) > PROGRESS_STUCK_ZERO_MS) ? 10 : false;
        }
        const refTime = lastAnswerSaveTimestamp > 0 ? lastAnswerSaveTimestamp : examStartTime;
        return (refTime && (Date.now() - refTime) > PROGRESS_STUCK_MOVING_MS) ? 15 : false;
    }

    let globalBankSoalUrl = '';

    function getDbForGrade(gradeInput) {
        const gradeStr = String(gradeInput).trim().toUpperCase();
        if (gradeStr.startsWith('7')) return db7;
        if (gradeStr.startsWith('8')) return db8;
        if (gradeStr.startsWith('9')) return db9;
        return dbAturan;
    }

    function getAuthForDb(dbInstance) {
        if (dbInstance === db7) return auth7;
        if (dbInstance === db8) return auth8;
        if (dbInstance === db9) return auth9;
        return authAturan;
    }

    let isImporting = false;
    let bankSoalCache = {};

    let rawTokens = { '7': [], '8': [], '9': [] };
    let rawStudents = { '7': [], '8': [], '9': [] };

    let tokenCache = [];
    let studentCache = [];

    let tokenAccessStatus = {};
    let submittedExamsCache = {};
    let studentAnswersCache = {};

    let consolidatedTokensMap = new Map();
    let countdownIntervals = {};
    const editFormContexts = new Map();

    let activeListeners = {
        '7': { access: {}, submitted: {} },
        '8': { access: {}, submitted: {} },
        '9': { access: {}, submitted: {} }
    };

    let currentConsolidatedTokenInfo = null;
    let currentStudentKey = null;
    let deleteStudentKey = null;
    let studentKeyForAction = null;
    let studentIdForAction = null;
    let studentNameForAction = null;
    let studentClassForAction = null;
    let currentTableIdToCopy = '';

    const localHeartbeatTracker = {};

    let selectedStatusKeys = new Set();
    let selectedManagementKeys = new Set();
    let pendingBulkActionType = null;
    let pendingBulkActionStudents = [];

    let selectedItemsPerPage = parseInt(localStorage.getItem('selectedItemsPerPage') || '200', 10);
    let currentPageManagement = parseInt(localStorage.getItem('currentPageManagement') || '1', 10);
    let currentPageStatus = parseInt(localStorage.getItem('currentPageStatus') || '1', 10);
    let currentPageScore = parseInt(localStorage.getItem('currentPageScore') || '1', 10);

    let filteredStudentsManagement = [];
    let filteredStudentsStatus = [];
    let filteredScores = [];
    window.currentScoreGradeFilter = 'ALL';

    let isLocationEnabledAdmin = false;
    let allowedRadiusMeterAdmin = 75;
    let currentLocationKeyAdmin = '';
    let keyLastGeneratedAdmin = 0;
    let minSubmitDurationSecondsAdmin = 30 * 60;
    let isMinDurationEnabledAdmin = false;
    let shuffleSettingsCache = { soal: true, pilgan: true };

    let customButtonsCache = {};

    let lastSelectedTokens = { '7': 'DEFAULT', '8': 'DEFAULT', '9': 'DEFAULT' };

    window.bsApp = window.bsApp || {};
    let bsState = { mapels: [], gurus: {}, ujians: {}, akses: {}, bankSoal: [] };
    let bsGithubToken = null;
    let bsTempAccessList = [];
    let bsBankSoalCache = { '7': [], '8': [], '9': [] };

    const bsModals = {
        mapel: document.getElementById('bs-mapel-modal'),
        guru: document.getElementById('bs-guru-modal'),
        ujian: document.getElementById('bs-ujian-modal'),
        akses: document.getElementById('bs-akses-modal'),
        confirm: document.getElementById('bs-confirm-modal')
    };

    const bsOpenModal = (modalName) => bsModals[modalName].style.display = 'flex';
    const bsCloseModal = (modalName) => bsModals[modalName].style.display = 'none';

    window.bsSwitchTab = (tabId) => {
        document.querySelectorAll('.bs-nav-link').forEach(l => l.classList.remove('active'));
        document.querySelectorAll('.bs-content-view').forEach(v => v.classList.remove('active'));
        document.getElementById(`bs-tab-${tabId}`).classList.add('active');
        document.getElementById(`${tabId}-view`).classList.add('active');

        document.querySelectorAll('.submenu-item').forEach(b => b.classList.remove('active'));
        document.getElementById(`sidebar-bs-tab-${tabId}`)?.classList.add('active');
    };

    function syncBankSoalSubmenuActive() {
        document.querySelectorAll('.submenu-item').forEach(b => b.classList.remove('active'));
        const activeLink = document.querySelector('.bs-nav-link.active');
        if (activeLink) document.getElementById(`sidebar-${activeLink.id}`)?.classList.add('active');
    }

    window.toggleBankSoalSubmenu = (buttonElement) => {
        const section = document.getElementById('bankSoalSection');
        const wasVisible = !!section && section.style.display !== 'none' && section.style.display !== '';
        window.handleMenuClick(buttonElement);
        const submenu = document.getElementById('bankSoalSubmenu');
        const caret = document.getElementById('bankSoalCaret');
        const shouldOpen = wasVisible ? !submenu.classList.contains('open') : true;
        submenu.classList.toggle('open', shouldOpen);
        if (caret) caret.classList.toggle('rotated', shouldOpen);
    };

    window.handleBankSoalSubmenuClick = (tabId) => {
        window.showSection('bankSoalSection');
        window.bsSwitchTab(tabId);
        const submenu = document.getElementById('bankSoalSubmenu');
        if (submenu && !submenu.classList.contains('open')) {
            submenu.classList.add('open');
            document.getElementById('bankSoalCaret')?.classList.add('rotated');
        }
    };

    const sidebar = document.getElementById('sidebar');
    const loginSection = document.getElementById('loginSection');
    const dashboardContent = document.getElementById('dashboardContent');
    const loadingOverlay = document.getElementById('loadingOverlay');
    const highlightCardsContainer = document.getElementById('highlightCards');
    const progressCardsContainer = document.getElementById('progressCardsContainer');
    const tokenTableBody = document.getElementById('tokenTableBody');
    const studentTableBody = document.getElementById('studentTableBody');
    const studentStatusTableBody = document.getElementById('studentStatusTableBody');
    const studentTableContainer = document.getElementById('studentTableContainer');
    const studentStatusTableContainer = document.getElementById('studentStatusTableContainer');
    const studentStatusInitialMessage = document.getElementById('studentStatusInitialMessage');
    const scoreTableHeader = document.getElementById('scoreTableHeader');
    const scoreTableBody = document.getElementById('scoreTableBody');
    const scoreTableMessage = document.getElementById('scoreTableMessage');
    const locationSettingsTableBody = document.getElementById('locationSettingsTableBody');
    const minDurationSettingsTableBody = document.getElementById('minDurationSettingsTableBody');
    const shuffleSettingsTableBody = document.getElementById('shuffleSettingsTableBody');

    const studentPaginationDiv = document.getElementById('studentPagination');
    const studentStatusPaginationDiv = document.getElementById('studentStatusPagination');
    const scorePaginationDiv = document.getElementById('scorePagination');

    const grade7TokenSelect = document.getElementById('grade7TokenSelect');
    const grade8TokenSelect = document.getElementById('grade8TokenSelect');
    const grade9TokenSelect = document.getElementById('grade9TokenSelect');

    const floatingBulkActions = document.getElementById('floatingBulkActions');
    const floatingManagementBulkActions = document.getElementById('floatingManagementBulkActions');
    const selectedCountDisplay = document.getElementById('selectedCountDisplay');
    const selectedManagementCountDisplay = document.getElementById('selectedManagementCountDisplay');

    let currentConfirmAction = null;

    const padStudentId = (id) => String(id).padStart(3, '0');
    const padRoomNumber = (room) => { if (!room) return '-'; const numRoom = parseInt(room, 10); return !isNaN(numRoom) ? String(numRoom).padStart(2, '0') : String(room).toUpperCase(); };
    const formatDisplayTime = (dateTimeString) => { if (!dateTimeString) return '-'; const date = new Date(dateTimeString); return date.toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' }); };
    const getNumericClass = (classString) => String(classString || '').match(/^(\d+)/)?.[1] || null;
    const escapeHtmlAttributeForJsString = (s) => String(s).replace(/&/g, '&amp;').replace(/'/g, '&#39;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&#x3E;');
    const escapeHtml = (t) => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

    const showNotification = (message, isError = false) => {
        const n = document.getElementById('notification');
        n.innerText = message;
        n.className = isError ? 'notification error' : 'notification';
        n.style.display = 'block';
        setTimeout(() => { n.style.display = 'none'; }, 3000);
    };

    function formatSecondsToHMS(totalSeconds) {
        if (totalSeconds < 0) totalSeconds = 0;
        const hours = Math.floor(totalSeconds / 3600);
        const minutes = Math.floor((totalSeconds % 3600) / 60);
        const seconds = totalSeconds % 60;
        return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
    }

    function generateRandomKey(length) {
        const characters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
        let result = '';
        for (let i = 0; i < length; i++) {
            result += characters.charAt(Math.floor(Math.random() * characters.length));
        }
        return result;
    }

    function initializeAppUI() {
        loginSection.style.display = 'none';
        sidebar.style.display = 'flex';
        dashboardContent.style.display = 'flex';
        document.body.style.flexDirection = 'row';
        document.body.style.alignItems = 'stretch';
        document.body.style.justifyContent = 'flex-start';
        showSection('dashboardSection');
    }

    const waitForAuth = (authInstance, timeoutMs = 3000) => {
        return new Promise(resolve => {
            if (authInstance.currentUser) { resolve(authInstance.currentUser); return; }
            const unsubscribe = onAuthStateChanged(authInstance, (user) => {
                if (user) {
                    unsubscribe();
                    resolve(user);
                }
            });
            setTimeout(() => {
                unsubscribe();
                resolve(authInstance.currentUser);
            }, timeoutMs);
        });
    };

    onAuthStateChanged(authAturan, async (user) => {
        if (user) {
            const loginTime = localStorage.getItem('adminLoginTime');
            const ONE_DAY_MS = 24 * 60 * 60 * 1000;
            if (!loginTime || (Date.now() - parseInt(loginTime, 10)) > ONE_DAY_MS) {
                showNotification('Sesi Anda telah habis (24 jam). Silakan login ulang.', true);
                signOut(authAturan); signOut(auth7); signOut(auth8); signOut(auth9);
                localStorage.removeItem('adminLoginTime');
                return;
            }

            loadingOverlay.style.display = 'flex';

            try {
                await Promise.all([waitForAuth(auth7, 15000), waitForAuth(auth8, 15000), waitForAuth(auth9, 15000)]);
            } catch (e) {
                console.error("Auth sync warning", e);
            }

            await loadOneTimeData();

            bsPopulateTahunAjaranDropdowns();
            await bsFetchGithubToken();
            bsAttachDataListeners();

            setupRealtimeListeners();
        } else {
            loginSection.style.display = 'block';
            dashboardContent.style.display = 'none';
            sidebar.style.display = 'none';
            loadingOverlay.style.display = 'none';
        }
    });

    async function loadAndSetPrintCardUrl() {
        const frame = document.getElementById('printCardFrame');
        if (frame) { frame.src = 'kartu.html?v=4'; }
    }

    async function loadOneTimeData() {
        itemsPerPageSelect.value = selectedItemsPerPage;
        const oneTimePromises = [loadBankSoal(), loadSetlokasiSettings(), loadMinDurationSettings(), loadShuffleSettings(), loadLastSelectedTokens(), loadCustomButtons()];
        await Promise.all(oneTimePromises);
    }

    function bsPopulateTahunAjaranDropdowns() {
        const date = new Date(), cy = date.getFullYear(), cm = date.getMonth();
        let las = (cm < 6) ? cy - 1 : cy;
        const opts = [];
        for (let y = las + 1; y >= 2024; y--) opts.push(`<option value="${y}/${y + 1}">${y}/${y + 1}</option>`);
        document.getElementById('bs-ujian-modal-ta-select').innerHTML = opts.join('');
        document.getElementById('bs-ujian-modal-ta-select').value = `${las}/${las + 1}`;
    }

    async function bsFetchGithubToken() {
        try {
            const snapshot = await get(ref(dbAturan, 'github/token'));
            if (snapshot.exists()) bsGithubToken = snapshot.val();
        } catch (e) { console.error("Gagal mengambil token GitHub untuk Bank Soal."); }
    }

    function bsAttachDataListeners() {
        onValue(ref(dbAturan, 'customMapels'), s => { bsState.mapels = s.val() || []; bsRenderMapelTable(); bsRenderAksesTable(); });
        onValue(ref(dbAturan, 'gurus'), s => { bsState.gurus = s.val() || {}; bsRenderGuruTable(); bsRenderAksesTable(); });
        onValue(ref(dbAturan, 'customUjians'), s => { bsState.ujians = s.val() || {}; bsRenderUjianTable(); });
        onValue(ref(dbAturan, 'akses'), s => { bsState.akses = s.val() || {}; bsRenderAksesTable(); });
        onValue(ref(db7, 'daftar_ujian'), (s) => bsProcessBankSoalSnapshot(s, '7'));
        onValue(ref(db8, 'daftar_ujian'), (s) => bsProcessBankSoalSnapshot(s, '8'));
        onValue(ref(db9, 'daftar_ujian'), (s) => bsProcessBankSoalSnapshot(s, '9'));
    }

    function bsProcessBankSoalSnapshot(snapshot, gradeKey) {
        const entries = [];
        if (snapshot.exists()) {
            const data = snapshot.val();
            for (const ta in data) for (const uj in data[ta]) for (const kl in data[ta][uj]) for (const mp in data[ta][uj][kl]) {
                const b = data[ta][uj][kl][mp];
                if (b) {
                    let kunjabStr = b.kunjab;
                    if (!kunjabStr && b.soal && Array.isArray(b.soal)) {
                        kunjabStr = b.soal.filter(item => item && item.kunciJawaban).map(item => {
                            let kj = item.kunciJawaban;

                            if (kj.includes(',') && !kj.startsWith('[')) {
                                return `[${kj}]`;
                            }
                            return kj;
                        }).join(',');
                    }
                    entries.push({ tahunAjaran: b.tahunAjaran || ta, ujian: b.namaUjian || uj.replace(/-/g, ' '), kelas: b.kelas || kl.replace('Kelas-', ''), mapel: b.mapel || mp.replace(/-/g, ' '), jmlSoal: b.jumlahSoal || 0, updateTerakhir: new Date(b.terakhirUpdate).toLocaleString('id-ID'), rawUpdateTimestamp: b.terakhirUpdate, keyTahun: ta, keyUjian: uj, keyKelas: kl, keyMapel: mp, originDbGrade: gradeKey, kunjab: kunjabStr });
                }
            }
        }
        bsBankSoalCache[gradeKey] = entries;
        bsMergeAndRenderBankSoal();
    }

    function bsMergeAndRenderBankSoal() {
        bsState.bankSoal = [...bsBankSoalCache['7'], ...bsBankSoalCache['8'], ...bsBankSoalCache['9']];
        bsRenderBankSoalHierarchy();
    }

    function bsRenderMapelTable() {
        const tb = document.getElementById('mapel-table-body');
        const sm = [...bsState.mapels].sort((a, b) => a.localeCompare(b));
        tb.innerHTML = sm.length ? sm.map((m, i) => `<tr><td>${i + 1}</td><td>${escapeHtml(m)}</td><td class="bs-actions-cell"><button onclick="window.bsApp.editMapel(${bsState.mapels.indexOf(m)})"><svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.5L15.232 5.232z"></path></svg></button><button onclick="window.bsApp.deleteMapel(${bsState.mapels.indexOf(m)})"><svg class="delete-btn" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"></path></svg></button></td></tr>`).join('') : `<tr><td colspan="3" class="bs-empty-state">Belum ada mata pelajaran.</td></tr>`;
    }

    function bsRenderGuruTable() {
        const tb = document.getElementById('guru-table-body');
        const sg = Object.keys(bsState.gurus).sort((a, b) => bsState.gurus[a].nama.localeCompare(bsState.gurus[b].nama));
        tb.innerHTML = sg.length ? sg.map((id, i) => `<tr><td>${i + 1}</td><td>${escapeHtml(bsState.gurus[id].nama)}</td><td>${escapeHtml(bsState.gurus[id].username)}</td><td>******</td><td class="bs-actions-cell"><button onclick="window.bsApp.editGuru('${id}')"><svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.5L15.232 5.232z"></path></svg></button><button onclick="window.bsApp.deleteGuru('${id}')"><svg class="delete-btn" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"></path></svg></button></td></tr>`).join('') : `<tr><td colspan="5" class="bs-empty-state">Belum ada guru.</td></tr>`;
    }

    function bsRenderUjianTable() {
        const tb = document.getElementById('ujian-table-body');
        const au = [];
        for (const ta in bsState.ujians) for (const id in bsState.ujians[ta]) au.push({ id, ...bsState.ujians[ta][id], tahunAjaran: ta });
        au.sort((a, b) => b.tahunAjaran.localeCompare(a.tahunAjaran) || a.name.localeCompare(b.name));
        tb.innerHTML = au.length ? au.map((u, i) => `<tr><td>${i + 1}</td><td>${escapeHtml(u.name)}</td><td>${u.tahunAjaran.replace('-','/')}</td><td><label class="bs-toggle-switch"><input type="checkbox" onchange="window.bsApp.toggleUjianStatus('${u.tahunAjaran}', '${u.id}')" ${u.active ? 'checked' : ''}><span class="slider"></span></label></td><td class="bs-actions-cell"><button onclick="window.bsApp.editUjian('${u.tahunAjaran}', '${u.id}')"><svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.5L15.232 5.232z"></path></svg></button><button onclick="window.bsApp.deleteUjian('${u.tahunAjaran}', '${u.id}')"><svg class="delete-btn" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"></path></svg></button></td></tr>`).join('') : `<tr><td colspan="5" class="bs-empty-state">Belum ada topik ujian.</td></tr>`;
    }

    function bsRenderAksesTable() {
        const tb = document.getElementById('akses-table-body');
        const sg = Object.keys(bsState.gurus).sort((a, b) => bsState.gurus[a].nama.localeCompare(bsState.gurus[b].nama));
        tb.innerHTML = sg.length ? sg.map((gid, i) => {
            const al = bsState.akses[gid] || [];
            al.sort((a,b) => a.kelas - b.kelas || a.mapel.localeCompare(b.mapel));
            return `<tr><td>${i + 1}</td><td><strong>${escapeHtml(bsState.gurus[gid].nama)}</strong></td><td style="white-space: normal;">${al.length ? al.map(a => `<span class="bs-akses-tag">Kelas ${a.kelas}: ${escapeHtml(a.mapel)}</span>`).join(' ') : '<span style="color: #95a5a6; font-style: italic;">Belum ada akses</span>'}</td><td class="bs-actions-cell"><button onclick="window.bsApp.editAksesGuru('${gid}')"><svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.5L15.232 5.232z"></path></svg></button></td></tr>`;
        }).join('') : `<tr><td colspan="4" class="bs-empty-state">Belum ada data guru.</td></tr>`;
    }

    function bsRenderBankSoalHierarchy() {
        const c = document.getElementById('bank-soal-hierarchy');
        c.innerHTML = '';
        if (bsState.bankSoal.length === 0) { c.innerHTML = `<div class="bs-empty-state">Tidak ada data bank soal.</div>`; return; }
        const g = {};
        bsState.bankSoal.forEach(i => {
            if (!g[i.tahunAjaran]) g[i.tahunAjaran] = {};
            if (!g[i.tahunAjaran][i.ujian]) g[i.tahunAjaran][i.ujian] = {};
            if (!g[i.tahunAjaran][i.ujian][i.kelas]) g[i.tahunAjaran][i.ujian][i.kelas] = [];
            g[i.tahunAjaran][i.ujian][i.kelas].push(i);
        });

        Object.keys(g).sort().reverse().forEach(ta => {
            const d1 = document.createElement('div'); d1.className = 'bs-accordion-item level-1';
            d1.innerHTML = `<div class="bs-accordion-header bs-level-1-header" onclick="window.bsApp.toggleAccordion(this)"><div class="bs-accordion-title-wrapper"><div class="bs-accordion-title"><svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" style="width:20px;height:20px;"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"></path></svg>${ta}</div><button class="bs-btn-danger-sm" style="margin-left: auto;" onclick="event.stopPropagation(); window.bsApp.deleteHierarchy('tahun', '${ta}')" title="Hapus Tahun"><svg style="width:16px;height:16px;" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"></path></svg></button></div><svg class="bs-chevron" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7"></path></svg></div><div class="bs-accordion-content"><div class="level-2-wrapper"></div></div>`;
            const w2 = d1.querySelector('.level-2-wrapper');

            Object.keys(g[ta]).sort().forEach(uj => {
                const d2 = document.createElement('div'); d2.className = 'bs-accordion-item level-2';
                d2.innerHTML = `<div class="bs-accordion-header bs-level-2-header" onclick="window.bsApp.toggleAccordion(this)"><div class="bs-accordion-title-wrapper"><div class="bs-accordion-title"><svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" style="width:20px;height:20px;"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"></path></svg>${uj}</div><button class="bs-btn-danger-sm" style="margin-left: auto;" onclick="event.stopPropagation(); window.bsApp.deleteHierarchy('ujian', '${ta}', '${uj}')" title="Hapus Ujian"><svg style="width:16px;height:16px;" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"></path></svg></button></div><svg class="bs-chevron" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7"></path></svg></div><div class="bs-accordion-content"><div class="level-3-wrapper"></div></div>`;
                const w3 = d2.querySelector('.level-3-wrapper');

                Object.keys(g[ta][uj]).sort((a,b) => a.localeCompare(b, undefined, {numeric: true})).forEach(kl => {
                    const d3 = document.createElement('div'); d3.className = 'bs-accordion-item level-3';
                    const ml = g[ta][uj][kl];

                    ml.sort((a,b) => a.mapel.localeCompare(b.mapel));

                    let gh = `<div class="bs-mapel-grid">`;
                    ml.forEach(i => {
                        gh += `<div class="bs-mapel-card"><div class="bs-mapel-info"><h4>${escapeHtml(i.mapel)}</h4><div class="bs-mapel-meta"><span class="bs-badge-count">${i.jmlSoal} Soal</span><span><small>${i.updateTerakhir}</small></span></div></div><button class="bs-btn-danger" style="padding: 6px; border-radius: 6px; border:none; cursor:pointer;" onclick='window.bsApp.deleteBankSoal(${JSON.stringify(i)})'><svg style="width:18px;height:18px;color:white;" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"></path></svg></button></div>`;
                    });
                    gh += `</div>`;
                    d3.innerHTML = `<div class="bs-accordion-header bs-level-3-header" onclick="window.bsApp.toggleAccordion(this)"><div class="bs-accordion-title-wrapper"><div class="bs-accordion-title" style="font-size: 0.95rem;"><svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" style="width:16px;height:16px;"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z"></path></svg>Kelas ${kl}</div><button class="bs-btn-danger-sm" style="margin-left: auto;" onclick="event.stopPropagation(); window.bsApp.deleteHierarchy('kelas', '${ta}', '${uj}', '${kl}')" title="Hapus Kelas"><svg style="width:16px;height:16px;" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"></path></svg></button></div><svg class="bs-chevron" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7"></path></svg></div><div class="bs-accordion-content">${gh}</div>`;
                    w3.appendChild(d3);
                });
                w2.appendChild(d2);
            });
            c.appendChild(d1);
        });
    }

    window.bsApp.toggleAccordion = (h) => {
        h.parentElement.classList.toggle('active');
        h.nextElementSibling.classList.toggle('open');
    };

    window.bsApp.deleteHierarchy = (level, ta, ujian = null, kelas = null) => {
        let msg = "", ctx = {};
        if (level === 'tahun') { msg = `Hapus Tahun "${ta}" dan SEMUA datanya?`; ctx = { ta }; }
        else if (level === 'ujian') { msg = `Hapus Ujian "${ujian}" (${ta}) dan seluruh kelasnya?`; ctx = { ta, ujian }; }
        else if (level === 'kelas') { msg = `Hapus Kelas ${kelas} pada ujian "${ujian}" (${ta})?`; ctx = { ta, ujian, kelas }; }
        bsShowConfirmation('Hapus Data', msg, () => bsExecuteDeleteHierarchy(level, ctx));
    };

    async function bsExecuteDeleteHierarchy(level, ctx) {
        loadingOverlay.style.display = 'flex';
        if (!bsGithubToken) { showNotification('Token GitHub invalid.', true); loadingOverlay.style.display = 'none'; return; }
        try {
            const sta = ctx.ta.replace(/[\.\#\$\[\]\/]/g, '-'), suj = ctx.ujian ? ctx.ujian.replace(/\s+/g, '-') : null, skl = ctx.kelas ? `Kelas-${ctx.kelas}` : null;
            let dbs = (level === 'kelas') ? [getDbForGrade(ctx.kelas)].filter(Boolean) : [db7, db8, db9];
            let fps = [], ghp = "";
            if (level === 'tahun') { fps = [`daftar_ujian/${ctx.ta}`, `ujian/${ctx.ta}`]; ghp = `${sta}`; }
            else if (level === 'ujian') { fps = [`daftar_ujian/${ctx.ta}/${suj}`, `ujian/${ctx.ta}/${suj}`]; ghp = `${sta}/${suj}`; }
            else { fps = [`daftar_ujian/${ctx.ta}/${suj}/${skl}`, `ujian/${ctx.ta}/${suj}/${skl}`]; ghp = `${sta}/${suj}/${skl}`; }

            await bsRecursiveDeleteGithubFolder(ghp);
            await Promise.all(dbs.flatMap(db => fps.map(p => remove(ref(db, p)))));
            showNotification('Penghapusan selesai.');
        } catch (e) { showNotification(`Error: ${e.message}`, true); } finally { loadingOverlay.style.display = 'none'; }
    }

    async function bsRecursiveDeleteGithubFolder(path) {
        try {
            const r = await fetch(`https://api.github.com/repos/speropa/gambarbanksoal/contents/${path}`, { headers: { 'Authorization': `token ${bsGithubToken}` } });
            if (r.ok) {
                const i = await r.json();
                if (Array.isArray(i)) for (const x of i) {
                    if (x.type === 'dir') await bsRecursiveDeleteGithubFolder(x.path);
                    else await fetch(x.url, { method: 'DELETE', headers: { 'Authorization': `token ${bsGithubToken}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ message: `Del: ${x.name}`, sha: x.sha }) });
                }
            }
        } catch (e) {}
    }

    window.bsApp.editAksesGuru = (gid) => {
        document.getElementById('bs-akses-guru-id').value = gid;
        document.getElementById('bs-akses-modal-title').textContent = `Akses - ${bsState.gurus[gid].nama}`;
        bsTempAccessList = JSON.parse(JSON.stringify(bsState.akses[gid] || []));
        if (!bsTempAccessList.length) bsTempAccessList.push({ kelas: '7', mapel: bsState.mapels[0] || '' });
        bsRenderModalAccessList(); bsOpenModal('akses');
    };

    function bsRenderModalAccessList() {
        document.getElementById('bs-dynamic-access-list').innerHTML = bsTempAccessList.map((it, i) => `<div class="bs-dynamic-access-row"><div class="bs-form-group" style="flex:0 0 auto;width:80px;"><label class="text-xs uppercase font-bold" style="color:#3498db;">Kelas</label><select class="bs-form-control" style="text-align:center;" onchange="window.bsApp.updateAccessRow(${i},'kelas',this.value)"><option value="7" ${it.kelas==='7'?'selected':''}>7</option><option value="8" ${it.kelas==='8'?'selected':''}>8</option><option value="9" ${it.kelas==='9'?'selected':''}>9</option></select></div><div class="bs-form-group" style="flex:1;"><label class="text-xs uppercase font-bold" style="color:#3498db;">Mata Pelajaran</label><select class="bs-form-control" onchange="window.bsApp.updateAccessRow(${i},'mapel',this.value)">${bsState.mapels.map(m=>`<option value="${escapeHtml(m)}" ${it.mapel===m?'selected':''}>${escapeHtml(m)}</option>`).join('')}</select></div>${i>0?`<button type="button" class="bs-remove-row-btn" onclick="window.bsApp.removeTempAccess(${i})"><svg fill="none" stroke="currentColor" viewBox="0 0 24 24" width="20" height="20"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"></path></svg></button>`:'<div style="width:42px;"></div>'}</div>`).join('');
    }

    window.bsApp.updateAccessRow = (i, f, v) => { if(bsTempAccessList[i]) bsTempAccessList[i][f] = v; };
    window.bsApp.addTempAccessRow = () => {
        let nextKelas = '7', nextMapel = bsState.mapels[0] || '';
        if (bsTempAccessList.length > 0) {
            const lastEntry = bsTempAccessList[bsTempAccessList.length - 1];
            nextKelas = lastEntry.kelas;
            const lastMapelIndex = bsState.mapels.indexOf(lastEntry.mapel);
            if (lastMapelIndex !== -1 && bsState.mapels.length > 0) {
                nextMapel = bsState.mapels[(lastMapelIndex + 1) % bsState.mapels.length];
            }
        }
        bsTempAccessList.push({ kelas: nextKelas, mapel: nextMapel });
        bsRenderModalAccessList();
    };
    window.bsApp.removeTempAccess = (i) => { bsTempAccessList.splice(i, 1); bsRenderModalAccessList(); };

    document.getElementById('bs-akses-form').addEventListener('submit', async (e) => {
        e.preventDefault(); loadingOverlay.style.display = 'flex';
        try { await set(ref(dbAturan, `akses/${document.getElementById('bs-akses-guru-id').value}`), bsTempAccessList.filter(i => i.mapel)); bsCloseModal('akses'); showNotification("Tersimpan."); } catch { showNotification("Gagal.", true); } finally { loadingOverlay.style.display = 'none'; }
    });

    function bsShowConfirmation(t, x, c) { document.getElementById('bs-confirm-title').textContent = t; document.getElementById('bs-confirm-text').textContent = x; document.getElementById('bs-confirm-ok').onclick = () => { bsCloseModal('confirm'); c(); }; bsOpenModal('confirm'); }

    Object.assign(window.bsApp, {
        editMapel: (i) => { document.getElementById('bs-mapel-form').dataset.id = i; document.getElementById('bs-mapel-name').value = bsState.mapels[i]; bsOpenModal('mapel'); },
        deleteMapel: (i) => bsShowConfirmation('Hapus Mapel', `Hapus "${bsState.mapels[i]}"?`, async () => { loadingOverlay.style.display='flex'; let u = [...bsState.mapels]; u.splice(i, 1); await set(ref(dbAturan, 'customMapels'), u); loadingOverlay.style.display='none'; }),
        emptyMapel: () => bsShowConfirmation('Kosongkan', 'Hapus semua mapel?', async () => { loadingOverlay.style.display='flex'; await remove(ref(dbAturan, 'customMapels')); loadingOverlay.style.display='none'; }),
        editGuru: (id) => { const g = bsState.gurus[id]; const f = document.getElementById('bs-guru-form'); f.dataset.id = id; f.querySelector('#bs-guru-nama').value = g.nama; f.querySelector('#bs-guru-username').value = g.username; f.querySelector('#bs-guru-password').value = g.password; bsOpenModal('guru'); },
        deleteGuru: (id) => bsShowConfirmation('Hapus Guru', `Hapus "${bsState.gurus[id].nama}"?`, async () => { loadingOverlay.style.display='flex'; await remove(ref(dbAturan, `gurus/${id}`)); await remove(ref(dbAturan, `akses/${id}`)); loadingOverlay.style.display='none'; }),
        emptyGuru: () => bsShowConfirmation('Kosongkan', 'Hapus semua guru?', async () => { loadingOverlay.style.display='flex'; await Promise.all([remove(ref(dbAturan, 'gurus')), remove(ref(dbAturan, 'akses'))]); loadingOverlay.style.display='none'; }),
        editUjian: (ta, id) => { const u = bsState.ujians[ta][id]; const f = document.getElementById('bs-ujian-form'); f.dataset.id = id; f.querySelector('#bs-ujian-name').value = u.name; document.getElementById('bs-ujian-modal-ta-select').value = ta.replace('-','/'); bsOpenModal('ujian'); },
        deleteUjian: (ta, id) => bsShowConfirmation('Hapus Topik', `Hapus "${bsState.ujians[ta][id].name}"?`, async () => { loadingOverlay.style.display='flex'; await remove(ref(dbAturan, `customUjians/${ta}/${id}`)); loadingOverlay.style.display='none'; }),
        toggleUjianStatus: async (ta, id) => { await update(ref(dbAturan, `customUjians/${ta}/${id}`), { active: !bsState.ujians[ta][id].active }); },
        deleteBankSoal: (b) => { bsShowConfirmation('Hapus Bank Soal', `Hapus ${b.mapel} (${b.kelas})?`, () => bsExecuteDeleteBankSoal(b)); }
    });

    async function bsExecuteDeleteBankSoal(b) {
        loadingOverlay.style.display = 'flex';
        if (!bsGithubToken) { showNotification('Token invalid.', true); loadingOverlay.style.display = 'none'; return; }
        try {
            const td = getDbForGrade(b.kelas), sta = b.keyTahun.replace(/[\.\#\$\[\]\/]/g, '-'), suj = b.keyUjian, skl = b.keyKelas, smp = b.keyMapel, dp = `${sta}/${suj}/${skl}/${smp}`;
            await bsRecursiveDeleteGithubFolder(dp);
            await Promise.all([remove(ref(td, `daftar_ujian/${b.keyTahun}/${suj}/${skl}/${smp}`)), remove(ref(td, `ujian/${b.keyTahun}/${suj}/${skl}/${smp}`))]);
            showNotification('Dihapus.');
        } catch (e) { showNotification(`Error: ${e.message}`, true); } finally { loadingOverlay.style.display = 'none'; }
    }

    document.getElementById('bs-mapel-form').addEventListener('submit', async (e) => { e.preventDefault(); loadingOverlay.style.display='flex'; const id = e.target.dataset.id, n = document.getElementById('bs-mapel-name').value.trim(); let u = [...bsState.mapels]; if (id) u[id] = n; else u.push(n); await set(ref(dbAturan, 'customMapels'), u); bsCloseModal('mapel'); e.target.reset(); delete e.target.dataset.id; loadingOverlay.style.display='none'; });
    document.getElementById('bs-guru-form').addEventListener('submit', async (e) => { e.preventDefault(); loadingOverlay.style.display='flex'; const id = e.target.dataset.id, d = { nama: document.getElementById('bs-guru-nama').value, username: document.getElementById('bs-guru-username').value, password: document.getElementById('bs-guru-password').value }; const tr = id ? ref(dbAturan, `gurus/${id}`) : push(ref(dbAturan, 'gurus')); await set(tr, d); bsCloseModal('guru'); e.target.reset(); delete e.target.dataset.id; loadingOverlay.style.display='none'; });
    document.getElementById('bs-ujian-form').addEventListener('submit', async (e) => { e.preventDefault(); loadingOverlay.style.display='flex'; const id = e.target.dataset.id, ta = document.getElementById('bs-ujian-modal-ta-select').value.replace('/', '-'), d = { name: document.getElementById('bs-ujian-name').value, active: id && bsState.ujians[ta] && bsState.ujians[ta][id] ? bsState.ujians[ta][id].active : true }; const tr = id ? ref(dbAturan, `customUjians/${ta}/${id}`) : push(ref(dbAturan, `customUjians/${ta}`)); await set(tr, d); bsCloseModal('ujian'); e.target.reset(); delete e.target.dataset.id; loadingOverlay.style.display='none'; });

    document.getElementById('upload-csv-btn').addEventListener('click', () => document.getElementById('csv-upload').click());
    document.getElementById('csv-upload').addEventListener('change', (e) => { const f = e.target.files[0]; if (!f) return; Papa.parse(f, { header: false, skipEmptyLines: true, complete: async (r) => { loadingOverlay.style.display='flex'; const ng = {}; for(let i = 1; i < r.data.length; i++) { const rw = r.data[i]; if (rw.length >= 4) { const gd = { nama: rw[1], username: rw[2], password: rw[3] }; ng[push(ref(dbAturan, 'gurus')).key] = gd; } } await update(ref(dbAturan, 'gurus'), ng); e.target.value = ''; loadingOverlay.style.display='none'; showNotification('Selesai.'); } }); });

    document.querySelectorAll('.bs-modal-overlay').forEach(m => m.addEventListener('click', e => { if (e.target === m) bsCloseModal(m.id.replace('bs-', '').replace('-modal', '')); }));
    document.querySelectorAll('.bs-close-btn, .bs-modal-cancel-btn').forEach(b => b.addEventListener('click', () => bsCloseModal(b.closest('.bs-modal-overlay').id.replace('bs-', '').replace('-modal', ''))));

    document.getElementById('add-mapel-btn').addEventListener('click', () => { document.getElementById('bs-mapel-form').reset(); delete document.getElementById('bs-mapel-form').dataset.id; bsOpenModal('mapel'); });
    document.getElementById('empty-mapel-btn').addEventListener('click', () => window.bsApp.emptyMapel());
    document.getElementById('add-guru-btn').addEventListener('click', () => { document.getElementById('bs-guru-form').reset(); delete document.getElementById('bs-guru-form').dataset.id; bsOpenModal('guru'); });
    document.getElementById('empty-guru-btn').addEventListener('click', () => window.bsApp.emptyGuru());
    document.getElementById('add-ujian-btn').addEventListener('click', () => { const f = document.getElementById('bs-ujian-form'); f.reset(); delete f.dataset.id; document.getElementById('bs-ujian-modal-ta-select').value = document.getElementById('bs-ujian-modal-ta-select').options[0].value; bsOpenModal('ujian'); });

    function setupRealtimeListeners() {
        let loadedListeners = 0;
        let initialLoadDone = false;
        let uiUpdateTimeout = null;

        const checkLoadComplete = () => {
            if (!initialLoadDone) {
                loadedListeners++;

                if (loadedListeners >= 6) {
                    initialLoadDone = true;
                    buildConsolidatedTokensMap();
                    initializeAppUI();
                    loadingOverlay.style.display = 'none';
                }
            } else {
                if (uiUpdateTimeout) return;
                uiUpdateTimeout = setTimeout(() => {
                    buildConsolidatedTokensMap();
                    updateAllDependentUI();
                    uiUpdateTimeout = null;
                }, 500);
            }
        };

        const onDataReceived = () => {
            tokenCache = [...rawTokens['7'], ...rawTokens['8'], ...rawTokens['9']];
            studentCache = [...rawStudents['7'], ...rawStudents['8'], ...rawStudents['9']];

            manageTokenListeners();
            checkLoadComplete();
        };

        const dbs = [
            { db: db7, label: '7' },
            { db: db8, label: '8' },
            { db: db9, label: '9' }
        ];

        dbs.forEach(({ db, label }) => {
            const tokenQuery = query(ref(db, 'tokens'), orderByChild('createdAt'), limitToLast(20));

            onValue(tokenQuery, (snapshot) => {
                const tokensList = [];
                snapshot.forEach(child => {
                    const data = child.val();
                    data.key = child.key;
                    data.firebaseGroup = label;
                    tokensList.push(data);
                });
                rawTokens[label] = tokensList;
                onDataReceived();
            }, (error) => {
                console.warn(`Gagal memuat Token dari server Kelas ${label}:`, error);
                showNotification(`Gagal memuat Token Kelas ${label}: ${error.code || error.message}`, true);
                checkLoadComplete();
            });

            onValue(ref(db, 'students'), (snapshot) => {
                const studentsList = [];
                snapshot.forEach(child => {
                    studentsList.push({ ...child.val(), key: child.key, firebaseGroup: label });
                });
                rawStudents[label] = studentsList;
                onDataReceived();
            }, (error) => {
                console.warn(`Gagal memuat Siswa dari server Kelas ${label}:`, error);
                showNotification(`Gagal memuat Siswa Kelas ${label}: ${error.code || error.message}`, true);
                checkLoadComplete();
            });
        });
    }

    function manageTokenListeners() {
        const activeTokens = tokenCache.filter(t => {
            if (t.isForceActive) return true;

            const now = Date.now();
            const startTime = new Date(t.startTime).getTime();
            const endTime = new Date(t.endTime).getTime();
            if (now >= startTime && now < (endTime + DASHBOARD_DISPLAY_GRACE_MS)) return true;

            const numericGrade = getNumericClass(t.kelas);
            const selectedId = lastSelectedTokens[numericGrade];
            if (selectedId && selectedId !== 'DEFAULT') {
                const [selToken, selKelas] = selectedId.split('_');
                if (t.token === selToken && t.kelas === selKelas) return true;
            }

            if (window.currentScoreGradeFilter === numericGrade) {
               return true;
            }

            return false;
        });

        const neededKeys = new Set(activeTokens.map(t => t.key));

        function triggerDebouncedUIUpdate() {
            if (!window.realtimeUIThrottle) {
                window.realtimeUIThrottle = setTimeout(() => {
                    if(window.requestAnimationFrame) window.requestAnimationFrame(updateAllDependentUI);
                    else updateAllDependentUI();
                    window.realtimeUIThrottle = null;
                }, 300);
            }
        }

        activeTokens.forEach(token => {
            const group = token.firebaseGroup;
            const key = token.key;
            const targetDb = getDbForGrade(group);

            if (!activeListeners[group].access[key]) {
                const r = ref(targetDb, `exam_access_status/${key}`);
                const callback = onValue(r, (snapshot) => {
                    const val = snapshot.val() || {};

                    let autoUpdates = {};
                    let hasAutoUpdates = false;
                    for (const stuId in val) {
                        const data = val[stuId];

                        if (data.lastAccessTimestamp) {
                            const trackingKey = `${key}_${stuId}`;

                            if (!localHeartbeatTracker[trackingKey] || localHeartbeatTracker[trackingKey].lastTimestampValue !== data.lastAccessTimestamp) {
                                localHeartbeatTracker[trackingKey] = {
                                    lastTimestampValue: data.lastAccessTimestamp,
                                    localTimeReceived: Date.now()
                                };
                            }
                        }

                        if (data.isLoggedIn && data.lastResetTime && data.examStartTime) {
                            const timeOffline = Date.now() - data.lastResetTime;

                            const newExamStartTime = data.examStartTime + timeOffline;

                            autoUpdates[`${stuId}/examStartTime`] = newExamStartTime;
                            autoUpdates[`${stuId}/lastResetTime`] = null;
                            hasAutoUpdates = true;

                            val[stuId].examStartTime = newExamStartTime;
                            delete val[stuId].lastResetTime;
                        }
                    }
                    if (hasAutoUpdates) {

                        update(r, autoUpdates).catch(err => console.error("Gagal auto-resume waktu:", err));
                    }

                    tokenAccessStatus[key] = val;
                    triggerDebouncedUIUpdate();
                });
                activeListeners[group].access[key] = { ref: r, cb: callback };
            }

            if (!activeListeners[group].submitted[key]) {
                const r = ref(targetDb, `submitted_exams/${key}`);
                const callback = onValue(r, (snapshot) => {
                    const val = snapshot.val() || {};
                    submittedExamsCache[key] = val;
                    triggerDebouncedUIUpdate();
                });
                activeListeners[group].submitted[key] = { ref: r, cb: callback };
            }
        });

        ['7', '8', '9'].forEach(group => {
            Object.keys(activeListeners[group].access).forEach(key => {
                if (!neededKeys.has(key)) {
                    off(activeListeners[group].access[key].ref, 'value', activeListeners[group].access[key].cb);
                    delete activeListeners[group].access[key];
                }
            });
            Object.keys(activeListeners[group].submitted).forEach(key => {
                if (!neededKeys.has(key)) {
                    off(activeListeners[group].submitted[key].ref, 'value', activeListeners[group].submitted[key].cb);
                    delete activeListeners[group].submitted[key];
                }
            });
        });
    }

    function updateStuckBadge() {
        const badge = document.getElementById('stuckStudentBadge');
        if (!badge) return;
        const now = Date.now();
        let count = 0;
        Object.keys(tokenAccessStatus).forEach(fbKey => {
            const perStudent = tokenAccessStatus[fbKey] || {};
            Object.keys(perStudent).forEach(studentIdPadded => {
                const a = perStudent[studentIdPadded];
                if (!a || !a.isLoggedIn) return;
                if (submittedExamsCache[fbKey]?.[studentIdPadded]?.isSubmitted) return;

                const last = a.lastAccessTimestamp || 0;
                let gap = 0;
                if (last > 0) {
                    const tracker = localHeartbeatTracker[`${fbKey}_${studentIdPadded}`];
                    gap = tracker ? now - tracker.localTimeReceived : now - last;
                    if ((now - last) > 300000) gap = now - last;
                }
                const status = (last > 0 && gap > 60000) ? 'Offline (Keluar aplikasi)' : 'Sedang mengerjakan';

                const jd = (a.jumlahDijawab === undefined) ? null : a.jumlahDijawab;
                const ts = (a.totalSoal === undefined) ? null : a.totalSoal;
                if (computeStuckThresholdMinutes(status, jd, ts, a.examStartTime, a.lastAnswerSaveTimestamp || 0)) count++;
            });
        });

        if (count > 0) {
            badge.textContent = count > 99 ? '99+' : String(count);
            badge.classList.add('show');
            badge.title = `${count} siswa lebih dari 10/15 menit tidak ada aktivitas, perlu dicek!`;
        } else {
            badge.classList.remove('show');
            badge.textContent = '';
        }
    }

    function updateAllDependentUI() {
        updateStuckBadge();
        const visibleSection = document.querySelector('#dashboardContent > .container[style*="display: block"], #dashboardContent > div > .container[style*="display: block"]');
        if (!visibleSection) return;

        updateDashboard();

        const actionMap = {
            'tokenSection': renderTokenTable,
            'studentStatusSection': () => renderStudentStatusTable(currentPageStatus),
            'studentSection': () => renderStudentManagementTable(currentPageManagement),
            'scoreSection': () => renderScoreTable(currentPageScore),
        };
        actionMap[visibleSection.id]?.();
    }

    function buildConsolidatedTokensMap() {
        consolidatedTokensMap.clear();
        tokenCache.forEach(tokenData => {
            const consolidatedKey = `${tokenData.token}_${tokenData.kelas}`;
            if (!consolidatedTokensMap.has(consolidatedKey)) {
                consolidatedTokensMap.set(consolidatedKey, { ...tokenData, firebaseKeys: new Set([tokenData.key]), firebaseGroups: new Set([tokenData.firebaseGroup]) });
            } else {
                const existing = consolidatedTokensMap.get(consolidatedKey);
                existing.firebaseKeys.add(tokenData.key);
                existing.firebaseGroups.add(tokenData.firebaseGroup);
                existing.isForceActive = existing.isForceActive || tokenData.isForceActive;
                existing.isActive = existing.isActive || tokenData.isActive;
            }
        });
    }

    window.login = async () => {
        const email = document.getElementById("email").value.trim();
        const password = document.getElementById("password").value.trim();
        const loginError = document.getElementById("loginError");
        loginError.innerText = "";
        loadingOverlay.style.display = 'flex';

        try {
            await Promise.all([
                setPersistence(authAturan, browserLocalPersistence),
                setPersistence(auth7, browserLocalPersistence),
                setPersistence(auth8, browserLocalPersistence),
                setPersistence(auth9, browserLocalPersistence)
            ]);

            localStorage.setItem('adminLoginTime', Date.now());

            const failures = [];
            const loginTasks = [
                signInWithEmailAndPassword(authAturan, email, password),
                signInWithEmailAndPassword(auth7, email, password).catch(err => failures.push(`Server Kelas 7: ${err.message}`)),
                signInWithEmailAndPassword(auth8, email, password).catch(err => failures.push(`Server Kelas 8: ${err.message}`)),
                signInWithEmailAndPassword(auth9, email, password).catch(err => failures.push(`Server Kelas 9: ${err.message}`))
            ];

            await Promise.all(loginTasks);

            if (failures.length > 0) {
                console.error("Login Failures:", failures);
                alert("PERINGATAN: Login berhasil ke Admin Utama, tapi gagal terhubung ke beberapa server kelas:\n" + failures.join('\n') + "\n\nData dari server tersebut tidak akan muncul.");
            }

        } catch (error) {
            console.error(error);
            loginError.innerText = "Email atau password salah.";
            loadingOverlay.style.display = 'none';
            localStorage.removeItem('adminLoginTime');
            signOut(authAturan); signOut(auth7); signOut(auth8); signOut(auth9);
        }
    };

    async function handleAddStudent(e) {
        e.preventDefault();
        const id = document.getElementById('newStudentId').value.trim();
        const name = document.getElementById('newStudentName').value.trim().toUpperCase().replace(/'/g, '');
        const studentClass = document.getElementById('newStudentClass').value.trim().toUpperCase();
        const room = document.getElementById('newStudentRoom').value.trim();
        const errorMsg = document.getElementById('addStudentErrorMsg');
        errorMsg.innerText = "";

        if (!VALID_ROMBELS.includes(studentClass)) return errorMsg.innerText = "Kelas tidak valid.";
        if (!/^\d+$/.test(id)) return errorMsg.innerText = "ID Siswa harus angka!";
        const paddedId = padStudentId(id);

        if (studentCache.some(s => s.id === paddedId && getNumericClass(s.class) === getNumericClass(studentClass) && s.class === studentClass)) { return errorMsg.innerText = "ID Siswa sudah ada di kelas ini."; }

        const data = { id: paddedId, name, class: studentClass, room: padRoomNumber(room) };
        try {
            const targetDb = getDbForGrade(studentClass);
            await push(ref(targetDb, 'students'), data);
            showNotification('Siswa berhasil ditambahkan.');
            closeAddStudentModal();
        }
        catch (error) { errorMsg.innerText = "Gagal: " + error.message; }
    }

    window.openEditStudentModal = (key, firebaseGroup) => {
        const student = rawStudents[firebaseGroup]?.find(s => s.key === key);
        if (!student) return;
        currentStudentKey = key;
        currentConsolidatedTokenInfo = { firebaseGroups: new Set([firebaseGroup]) };

        document.getElementById('modalStudentId').value = student.id;
        document.getElementById('modalStudentName').value = student.name;
        document.getElementById('modalStudentClass').value = student.class;
        document.getElementById('modalStudentRoom').value = student.room || '';
        document.getElementById('editStudentErrorMsg').innerText = "";
        document.getElementById('editStudentModal').style.display = 'flex';
    };

    window.confirmEditStudent = async () => {
        const id = document.getElementById('modalStudentId').value.trim();
        const name = document.getElementById('modalStudentName').value.trim().toUpperCase().replace(/'/g, '');
        const newClass = document.getElementById('modalStudentClass').value.trim().toUpperCase();
        const room = document.getElementById('modalStudentRoom').value.trim();
        const errorMsg = document.getElementById('editStudentErrorMsg');
        errorMsg.innerText = "";
        if (!VALID_ROMBELS.includes(newClass)) return errorMsg.innerText = "Kelas tidak valid.";

        const oldGroup = Array.from(currentConsolidatedTokenInfo.firebaseGroups)[0];
        const originalStudent = rawStudents[oldGroup]?.find(s => s.key === currentStudentKey);
        if (!originalStudent) return errorMsg.innerText = "Data siswa asli tidak ditemukan.";

        const paddedId = padStudentId(id);
        if ((paddedId !== originalStudent.id || newClass !== originalStudent.class) && studentCache.some(s => s.id === paddedId && s.class === newClass && s.key !== currentStudentKey)) { return errorMsg.innerText = "ID Siswa sudah ada di kelas tersebut."; }

        loadingOverlay.style.display = 'flex';
        const updatedData = { id: paddedId, name, class: newClass, room: padRoomNumber(room) };

        try {
            const newGroup = getNumericClass(newClass);

            if (oldGroup !== newGroup) {
                const oldDb = getDbForGrade(originalStudent.class);
                const newDb = getDbForGrade(newClass);

                await remove(ref(oldDb, 'students/' + currentStudentKey));
                await push(ref(newDb, 'students'), updatedData);
                showNotification(`Siswa dipindahkan dari Server ${oldGroup} ke ${newGroup}.`);
            } else {
                const targetDb = getDbForGrade(originalStudent.class);
                await update(ref(targetDb, 'students/' + currentStudentKey), updatedData);
                showNotification('Data siswa diperbarui.');
            }
            closeEditStudentModal();
        }
        catch (error) { errorMsg.innerText = "Gagal: " + error.message; } finally { loadingOverlay.style.display = 'none'; }
    };

    window.openDeleteStudentConfirmModal = (key, firebaseGroup) => {
        deleteStudentKey = key;
        currentConsolidatedTokenInfo = { firebaseGroups: new Set([firebaseGroup]) };
        document.getElementById('deleteStudentConfirmModal').style.display = 'flex';
    };

    window.confirmDeleteStudent = async () => {
        if (!deleteStudentKey) return;
        loadingOverlay.style.display = 'flex';
        try {
            const group = Array.from(currentConsolidatedTokenInfo.firebaseGroups)[0];
            const targetDb = getDbForGrade(group);

            await remove(ref(targetDb, 'students/' + deleteStudentKey));
            showNotification('Siswa berhasil dihapus.');
        }
        catch (error) { showNotification("Gagal: " + error.message, true); } finally { loadingOverlay.style.display = 'none'; closeDeleteStudentConfirmModal(); }
    };

    function showImportResult(importedCount, skippedCount, details) {
        document.getElementById('importResultSummary').innerHTML = `Berhasil: <b style="color:green;">${importedCount}</b>, Gagal: <b style="color:red;">${skippedCount}</b>`;
        const detailsList = document.getElementById('importResultDetails');
        detailsList.innerHTML = details.length > 0 ? details.map(d => `<li style="color:red;">${d}</li>`).join('') : "<li>Tidak ada detail kesalahan.</li>";
        document.getElementById('importResultModal').style.display = 'flex';
    }

    window.processCsvFile = async () => {
        if (isImporting) return;
        const file = document.getElementById('csvFileInput').files[0];
        const errorEl = document.getElementById('importFileError');
        errorEl.innerText = '';
        if (!file) return errorEl.innerText = 'Pilih file CSV.';
        if (!file.name.endsWith('.csv')) return errorEl.innerText = 'File harus berformat CSV.';

        isImporting = true;
        loadingOverlay.style.display = 'flex';
        const reader = new FileReader();
        reader.onload = async (e) => {
            const lines = e.target.result.split('\n').filter(line => line.trim());
            let imported = 0, skipped = 0, errors = [];
            const batchMap7 = {};
            const batchMap8 = {};
            const batchMap9 = {};

            if (lines.length <= 1) errors.push("File CSV kosong atau hanya header.");
            let delimiter = ',';
            if (lines.length > 0 && lines[0].includes(';')) { delimiter = ';'; }
            for (let i = 1; i < lines.length; i++) {
                const parts = lines[i].split(delimiter).map(p => p.trim());
                if (parts.length !== 4) { skipped++; errors.push(`Baris ${i+1}: Format kolom salah.`); continue; }
                const [id, name, sClass, room] = parts;
                if (!/^\d+$/.test(id) || !name || !VALID_ROMBELS.includes(sClass.toUpperCase())) { skipped++; errors.push(`Baris ${i+1}: Data tidak valid.`); continue; }
                const paddedId = padStudentId(id);
                if (studentCache.some(s => s.id === paddedId && s.class === sClass.toUpperCase())) { skipped++; errors.push(`Baris ${i+1}: ID ${id} sudah ada.`); continue; }

                const data = { id: paddedId, name: name.toUpperCase().replace(/'/g, ''), class: sClass.toUpperCase(), room: padRoomNumber(room) };

                const grade = getNumericClass(sClass);
                if (grade === '7') {
                     const newKey = push(ref(db7, 'students')).key;
                     batchMap7[`students/${newKey}`] = data;
                } else if (grade === '8') {
                     const newKey = push(ref(db8, 'students')).key;
                     batchMap8[`students/${newKey}`] = data;
                } else if (grade === '9') {
                     const newKey = push(ref(db9, 'students')).key;
                     batchMap9[`students/${newKey}`] = data;
                }
                imported++;
            }
            try {
                const promises = [];
                if(Object.keys(batchMap7).length > 0) promises.push(update(ref(db7), batchMap7));
                if(Object.keys(batchMap8).length > 0) promises.push(update(ref(db8), batchMap8));
                if(Object.keys(batchMap9).length > 0) promises.push(update(ref(db9), batchMap9));
                await Promise.all(promises);
                showNotification(`${imported} siswa berhasil diimpor!`);
            } catch (err) { errors.push(`Firebase Error: ${err.message}`); }
            isImporting = false;
            loadingOverlay.style.display = 'none';
            closeImportStudentModal();
            showImportResult(imported, skipped, errors);
        };
        reader.readAsText(file);
    };

    window.openEmptyStudentsModal = () => { document.getElementById('emptyStudentsPassword').value = ''; document.getElementById('emptyStudentsPasswordError').innerText = ''; document.getElementById('emptyStudentsModal').style.display = 'flex'; };

    window.confirmEmptyStudents = async () => {
        const password = document.getElementById('emptyStudentsPassword').value;
        await reauthenticateAndExecute(password, 'emptyStudentsPasswordError', async () => {
            const updates7 = {}; updates7['students'] = null; updates7['exam_access_status'] = null; updates7['submitted_exams'] = null; updates7['student_answers'] = null;
            const updates8 = { ...updates7 };
            const updates9 = { ...updates7 };

            const promises = [
                update(ref(db7), updates7),
                update(ref(db8), updates8),
                update(ref(db9), updates9)
            ];
            await Promise.all(promises);

            showNotification('Semua data peserta di semua server berhasil dikosongkan!');
            closeEmptyStudentsModal();
        });
    };

    window.promptEmptyTokens = () => {
        document.getElementById('adminPasswordConfirmation').value = '';
        document.getElementById('adminPasswordConfirmationError').innerText = '';
        document.getElementById('emptyTokensModal').style.display = 'flex';
    };

    window.closeEmptyTokensModal = () => {
        document.getElementById('emptyTokensModal').style.display = 'none';
    };

    window.confirmEmptyTokens = async () => {
        const password = document.getElementById('adminPasswordConfirmation').value;
        await reauthenticateAndExecute(password, 'adminPasswordConfirmationError', async () => {
            loadingOverlay.style.display = 'flex';
            try {
                const updates = {};
                updates['tokens'] = null;
                updates['exam_access_status'] = null;
                updates['submitted_exams'] = null;
                updates['student_answers'] = null;

                const promises = [
                    update(ref(db7), updates),
                    update(ref(db8), updates),
                    update(ref(db9), updates)
                ];

                await Promise.all(promises);
                showNotification('Semua token dan data ujian berhasil dihapus!');
                closeEmptyTokensModal();
            } catch (e) {
                showNotification('Gagal: ' + e.message, true);
            } finally {
                loadingOverlay.style.display = 'none';
            }
        });
    };

    function generateTokenFormHTML(type, uid) {
        const isEdit = type === 'edit';
        const title = isEdit ? 'Edit Token' : 'Tambah Token';
        const submitText = isEdit ? 'Simpan' : 'Tambah Token';

        const kelasInputHtml = isEdit
            ? `<input type="text" id="kelas_${uid}" placeholder="Berupa angka saja" required />`
            : `<select id="kelas_${uid}" required>
                <option value="" disabled selected>-- Pilih Kelas --</option>
                <option value="7">Kelas 7</option>
                <option value="8">Kelas 8</option>
                <option value="9">Kelas 9</option>
               </select>`;

        let bottomButtonsHtml = '';
        if (isEdit) {
            bottomButtonsHtml = `<button type="submit" onclick="submitSpecificTokenForm(event, '${type}', '${uid}')">${submitText}</button>`;
        } else {
            bottomButtonsHtml = `
                <button type="submit" onclick="submitSpecificTokenForm(event, '${type}', '${uid}')">${submitText}</button>
                <button type="button" onclick="duplicateTokenForm('${type}', '${uid}')" class="cancel-button"><i class="fas fa-copy"></i> Duplikat Token</button>
            `;
        }

        return `
            <button type="button" class="modal-close-btn" onclick="closeSpecificTokenForm('${type}', '${uid}')" title="Tutup Modal" style="position: absolute; top: 30px; right: 30px; font-size: 1.5em;"><i class="fas fa-times"></i></button>
            <h4>${title}</h4>
            <form id="form_${uid}" data-type="${type}">
                <label for="kelas_${uid}">Kelas</label>
                ${kelasInputHtml}
                
                <label for="tahunAjaran_${uid}">Tahun Ajaran</label>
                <select id="tahunAjaran_${uid}" required disabled></select>
                
                <label for="ujianName_${uid}">Nama Ujian</label>
                <select id="ujianName_${uid}" required disabled></select>
                
                <label for="mapel_${uid}">Mata Pelajaran</label>
                <select id="mapel_${uid}" required disabled></select>
                
                <div id="bankSoalInfo_${uid}" class="bank-soal-info">${isEdit ? '' : 'Pilih mata pelajaran untuk melihat detail bank soal.'}</div>
                
                <label for="token_${uid}">Token Ujian${!isEdit ? ' (Base Token)' : ''}</label>
                <input type="text" id="token_${uid}" ${!isEdit ? 'placeholder="Huruf/Angka Kapital"' : ''} required />
                
                <label for="startTime_${uid}">Waktu Token Dibuka</label>
                <input type="datetime-local" id="startTime_${uid}" required />
                
                <label for="durasi_${uid}">Durasi Ujian (Menit)</label>
                <input type="number" id="durasi_${uid}" placeholder="Contoh: 120" required min="1" />
                
                <p id="errorMsg_${uid}" class="error"></p>
                <div class="modal-buttons">
                    ${bottomButtonsHtml}
                </div>
            </form>
        `;
    }

    window.openAddTokenModal = () => {
        document.getElementById('addTokenModalContainer').innerHTML = '';
        spawnTokenForm('add');
        document.getElementById('addTokenModal').style.display = 'flex';
    };

    window.editTokenConsolidated = (baseToken, kelas) => {
        const tokenInfo = Array.from(consolidatedTokensMap.values()).find(t => t.token === unescape(baseToken) && t.kelas === kelas);
        if (!tokenInfo) return;

        const container = document.getElementById('editTokenModalContainer');
        if (container.children.length >= 3) {
            showNotification('Maksimal 3 form edit yang dapat ditampilkan bersamaan.', true);
            return;
        }

        spawnTokenForm('edit', null, tokenInfo);
        document.getElementById('editModal').style.display = 'flex';
    };

    function spawnTokenForm(type, sourceData = null, tokenInfoContext = null) {
        const containerId = type === 'add' ? 'addTokenModalContainer' : 'editTokenModalContainer';
        const container = document.getElementById(containerId);

        if (container.children.length >= 3) {
            showNotification('Maksimal 3 modal yang dapat ditampilkan bersamaan.', true);
            return;
        }

        const uid = generateRandomKey(6);
        const content = document.createElement('div');
        content.className = 'modal-content';
        content.id = `modal-content-${uid}`;

        if (type === 'edit') {
            editFormContexts.set(uid, tokenInfoContext);
        }

        content.innerHTML = generateTokenFormHTML(type, uid);
        container.appendChild(content);

        const form = document.getElementById(`form_${uid}`);
        const kelasInput = document.getElementById(`kelas_${uid}`);
        const taSel = document.getElementById(`tahunAjaran_${uid}`);
        const ujianSel = document.getElementById(`ujianName_${uid}`);
        const mapelSel = document.getElementById(`mapel_${uid}`);

        kelasInput.addEventListener('change', () => scopedPopulateDropdowns(uid));
        kelasInput.addEventListener('keyup', () => { if(type === 'edit') scopedPopulateDropdowns(uid); });
        taSel.addEventListener('change', () => scopedPopulateDropdowns(uid));
        ujianSel.addEventListener('change', () => scopedPopulateDropdowns(uid));
        mapelSel.addEventListener('change', () => scopedDisplayBankSoal(uid));

        let initialData = sourceData;
        if (type === 'edit' && !sourceData && tokenInfoContext) {
            initialData = {
                kelas: tokenInfoContext.kelas,
                ta: tokenInfoContext.tahunAjaran,
                ujian: tokenInfoContext.ujianName,
                mapel: tokenInfoContext.subject,
                token: tokenInfoContext.token,
                startTime: tokenInfoContext.startTime,
                endTime: tokenInfoContext.endTime,
                durationMinutes: tokenInfoContext.durationMinutes
            };
        }

        if (initialData) {
            kelasInput.value = initialData.kelas;
            scopedPopulateDropdowns(uid, initialData.ta, initialData.ujian, initialData.mapel);
            document.getElementById(`token_${uid}`).value = initialData.token;
            document.getElementById(`startTime_${uid}`).value = initialData.startTime;

            let durasi = initialData.durationMinutes;
            if (!durasi && initialData.startTime && initialData.endTime) {
                durasi = Math.round((new Date(initialData.endTime).getTime() - new Date(initialData.startTime).getTime()) / 60000);
            }
            document.getElementById(`durasi_${uid}`).value = durasi || '';
        } else {
            scopedPopulateDropdowns(uid);
        }
    }

    window.duplicateTokenForm = (type, sourceUid) => {
        const startTime = document.getElementById(`startTime_${sourceUid}`).value;
        const durasi = parseInt(document.getElementById(`durasi_${sourceUid}`).value) || 0;
        let endTime = '';

        if (startTime && durasi) {
            const endObj = new Date(new Date(startTime).getTime() + durasi * 60000);
            const pad = (n) => String(n).padStart(2, '0');
            endTime = `${endObj.getFullYear()}-${pad(endObj.getMonth() + 1)}-${pad(endObj.getDate())}T${pad(endObj.getHours())}:${pad(endObj.getMinutes())}`;
        }

        const sourceData = {
            kelas: document.getElementById(`kelas_${sourceUid}`).value,
            ta: document.getElementById(`tahunAjaran_${sourceUid}`).value,
            ujian: document.getElementById(`ujianName_${sourceUid}`).value,
            mapel: document.getElementById(`mapel_${sourceUid}`).value,
            token: document.getElementById(`token_${sourceUid}`).value,
            startTime: startTime,
            durationMinutes: durasi,
            endTime: endTime
        };

        if (type === 'add') {
            spawnTokenForm('add', sourceData);
        } else if (type === 'edit') {
            const context = editFormContexts.get(sourceUid);
            spawnTokenForm('edit', sourceData, context);
        }
    };

    window.closeSpecificTokenForm = (type, uid) => {
        const content = document.getElementById(`modal-content-${uid}`);
        if (content) content.remove();

        if (type === 'edit') {
            editFormContexts.delete(uid);
        }

        const containerId = type === 'add' ? 'addTokenModalContainer' : 'editTokenModalContainer';
        const modalId = type === 'add' ? 'addTokenModal' : 'editModal';
        const container = document.getElementById(containerId);

        if (container.children.length === 0) {
            document.getElementById(modalId).style.display = 'none';
        }
    };

    function scopedPopulateDropdowns(uid, forcedTa = null, forcedUjian = null, forcedMapel = null) {
        const kelasVal = document.getElementById(`kelas_${uid}`).value;
        const taSel = document.getElementById(`tahunAjaran_${uid}`);
        const ujianSel = document.getElementById(`ujianName_${uid}`);
        const mapelSel = document.getElementById(`mapel_${uid}`);

        const selectedTa = forcedTa || taSel.value;
        const selectedUjian = forcedUjian || ujianSel.value;
        const selectedMapel = forcedMapel || mapelSel.value;

        const resetSelect = (select, placeholder) => { select.innerHTML = `<option value="" disabled selected>${placeholder}</option>`; select.disabled = true; };

        if (!kelasVal) { resetSelect(taSel, '-- Pilih Tahun Ajaran --'); resetSelect(ujianSel, '-- Pilih Nama Ujian --'); resetSelect(mapelSel, '-- Pilih Mata Pelajaran --'); scopedDisplayBankSoal(uid); return; }

        const bankSoalKelas = bsBankSoalCache[`${getNumericClass(kelasVal)}`] || [];

        let tersediaTahun = new Set();
        let tersediaUjian = new Set();
        let tersediaMapel = new Set();

        bankSoalKelas.forEach(b => {
             tersediaTahun.add(b.tahunAjaran);
             if (selectedTa && b.tahunAjaran === selectedTa) {
                 tersediaUjian.add(b.ujian);
                 if (selectedUjian && b.ujian === selectedUjian) {
                     tersediaMapel.add(b.mapel);
                 }
             }
        });

        resetSelect(taSel, '-- Pilih Tahun Ajaran --');
        Array.from(tersediaTahun).sort().reverse().forEach(thn => { taSel.innerHTML += `<option value="${thn.replace(/-/g, '/')}">${thn.replace(/-/g, '/')}</option>`; });
        taSel.disabled = tersediaTahun.size === 0;
        if (selectedTa && taSel.querySelector(`option[value="${selectedTa}"]`)) taSel.value = selectedTa;

        resetSelect(ujianSel, '-- Pilih Nama Ujian --');
        if (taSel.value) {
             bankSoalKelas.filter(b => b.tahunAjaran === taSel.value.replace(/\//g, '-')).forEach(b => tersediaUjian.add(b.ujian));
             Array.from(tersediaUjian).sort().forEach(ujian => { ujianSel.innerHTML += `<option value="${ujian}">${ujian}</option>`; });
             ujianSel.disabled = false;
        }
        if (selectedUjian && ujianSel.querySelector(`option[value="${selectedUjian}"]`)) ujianSel.value = selectedUjian;

        resetSelect(mapelSel, '-- Pilih Mata Pelajaran --');
        if (taSel.value && ujianSel.value) {
             bankSoalKelas.filter(b => b.tahunAjaran === taSel.value.replace(/\//g, '-') && b.ujian === ujianSel.value).forEach(b => tersediaMapel.add(b.mapel));
             Array.from(tersediaMapel).sort().forEach(mapel => { mapelSel.innerHTML += `<option value="${escapeHtml(mapel)}">${escapeHtml(mapel)}</option>`; });
             mapelSel.disabled = false;
        }
        if (selectedMapel && mapelSel.querySelector(`option[value="${selectedMapel}"]`)) mapelSel.value = selectedMapel;

        scopedDisplayBankSoal(uid);
    }

    function scopedDisplayBankSoal(uid) {
        const kelas = document.getElementById(`kelas_${uid}`).value;
        const ta = document.getElementById(`tahunAjaran_${uid}`).value;
        const ujian = document.getElementById(`ujianName_${uid}`).value;
        const mapel = document.getElementById(`mapel_${uid}`).value;
        const infoDiv = document.getElementById(`bankSoalInfo_${uid}`);

        if (!kelas || !ta || !ujian || !mapel) { infoDiv.textContent = 'Lengkapi pilihan untuk melihat detail bank soal.'; infoDiv.className = 'bank-soal-info'; return; }

        const numericClass = getNumericClass(kelas);
        const bankSoalDataArray = bsBankSoalCache[numericClass] || [];
        const bankSoalData = bankSoalDataArray.find(b => b.tahunAjaran === ta.replace(/\//g, '-') && b.ujian === ujian && b.mapel === mapel);

        if (bankSoalData) {
            const soalCount = bankSoalData.jmlSoal;

            let countPG = 0, countPGK = 0, countBS = 0;
            if (bankSoalData.kunjab) {
                const matches = bankSoalData.kunjab.match(/\[.*?\]|[^,]+/g) || [];
                const keys = matches.map(m => m.replace(/\[|\]/g, ''));

                keys.forEach(k => {
                    if (k.includes(',')) {
                        const parts = k.split(',');
                        const isBS = parts.every(p => p.trim().toUpperCase() === 'B' || p.trim().toUpperCase() === 'S');

                        if (isBS && parts.length === 3) {
                            countBS++;
                        } else {
                            countPGK++;
                        }
                    } else {
                        countPG++;
                    }
                });
            }

            let detailHtml = '';
            if (bankSoalData.kunjab) {
                detailHtml = `<br><span style="font-size: 0.9em; color: #555;">(PG: <b>${countPG}</b> | PG Kompleks: <b>${countPGK}</b> | B/S: <b>${countBS}</b>)</span>`;
            }

            infoDiv.innerHTML = `Bank soal ditemukan: <b>${soalCount} soal</b>${detailHtml}<br>Update: ${bankSoalData.updateTerakhir}`;
            infoDiv.className = 'bank-soal-info found';
        } else {
            infoDiv.textContent = 'Bank soal tidak ditemukan untuk pilihan ini.';
            infoDiv.className = 'bank-soal-info not-found';
        }
    }

    window.submitSpecificTokenForm = async (e, type, uid) => {
        e.preventDefault();

        const formEl = document.getElementById(`form_${uid}`);
        if (!formEl.checkValidity()) { formEl.reportValidity(); return; }

        const kelas = document.getElementById(`kelas_${uid}`).value.trim();
        const tahunAjaran = document.getElementById(`tahunAjaran_${uid}`).value;
        const ujianName = document.getElementById(`ujianName_${uid}`).value;
        const subject = document.getElementById(`mapel_${uid}`).value;
        const tokenStr = document.getElementById(`token_${uid}`).value.trim().toUpperCase();
        const startTime = document.getElementById(`startTime_${uid}`).value;
        const durationMinutesRaw = document.getElementById(`durasi_${uid}`).value;
        const errorMsg = document.getElementById(`errorMsg_${uid}`);
        errorMsg.innerText = "";

        if (!kelas || !tahunAjaran || !ujianName || !subject || !tokenStr || !startTime || !durationMinutesRaw) { return errorMsg.innerText = "Semua field harus diisi!"; }

        const durationMinutes = parseInt(durationMinutesRaw, 10);
        if (isNaN(durationMinutes) || durationMinutes <= 0) return errorMsg.innerText = "Durasi harus lebih dari 0 menit!";

        const startTimeObj = new Date(startTime);
        const endTimeObj = new Date(startTimeObj.getTime() + durationMinutes * 60000);

        const pad = (n) => String(n).padStart(2, '0');
        const endTime = `${endTimeObj.getFullYear()}-${pad(endTimeObj.getMonth() + 1)}-${pad(endTimeObj.getDate())}T${pad(endTimeObj.getHours())}:${pad(endTimeObj.getMinutes())}`;

        if (type === 'add') {
            if (tokenCache.some(item => item.token === tokenStr && getNumericClass(item.kelas) === getNumericClass(kelas))) { return errorMsg.innerText = "Token sudah ada untuk kelas ini!"; }
            loadingOverlay.style.display = 'flex';
            const data = { subject, kelas, token: tokenStr, tahunAjaran, ujianName, startTime, endTime, durationMinutes, createdAt: Date.now(), isActive: false, isForceActive: false };
            try {
                const targetDb = getDbForGrade(kelas);
                await push(ref(targetDb, 'tokens'), data);
                showNotification('Token berhasil ditambahkan ke Server ' + getNumericClass(kelas));
                closeSpecificTokenForm('add', uid);
            } catch (err) { errorMsg.innerText = "Gagal menyimpan token: " + err.message; } finally { loadingOverlay.style.display = 'none'; }

        } else if (type === 'edit') {
            const contextInfo = editFormContexts.get(uid);
            if (!contextInfo) return errorMsg.innerText = "Error: Konteks form hilang.";

            const oldKelas = contextInfo.kelas;
            const oldToken = contextInfo.token;

            if (tokenCache.some(item => item.token === tokenStr && item.kelas === kelas && !(item.token === oldToken && item.kelas === oldKelas))) { return errorMsg.innerText = "Token sudah ada untuk kelas ini!"; }

            loadingOverlay.style.display = 'flex';
            const updatedData = { ...contextInfo, kelas, tahunAjaran, ujianName, subject, token: tokenStr, startTime, endTime, durationMinutes };
            delete updatedData.firebaseKeys;
            delete updatedData.firebaseGroups;
            delete updatedData.key;

            try {
                const oldDbGrade = getNumericClass(oldKelas);
                const newDbGrade = getNumericClass(kelas);

                if (oldDbGrade !== newDbGrade) {
                    const oldDb = getDbForGrade(oldKelas);
                    const newDb = getDbForGrade(kelas);
                    const deletePromises = Array.from(contextInfo.firebaseKeys).map(fbKey => remove(ref(oldDb, `tokens/${fbKey}`)));
                    await Promise.all(deletePromises);
                    await push(ref(newDb, 'tokens'), updatedData);
                    showNotification(`Token dipindahkan dari Server ${oldDbGrade} ke ${newDbGrade}!`);
                } else {
                    const targetDb = getDbForGrade(oldKelas);
                    const updatePromises = Array.from(contextInfo.firebaseKeys).map(fbKey => {
                        return update(ref(targetDb, `tokens/${fbKey}`), updatedData);
                    });
                    await Promise.all(updatePromises);
                    showNotification('Token berhasil diedit!');
                }
                closeSpecificTokenForm('edit', uid);
            } catch (err) { errorMsg.innerText = "Gagal menyimpan: " + err.message; } finally { loadingOverlay.style.display = 'none'; }
        }
    };

    window.closeAddTokenModal = () => {
        document.getElementById('addTokenModalContainer').innerHTML = '';
        document.getElementById('addTokenModal').style.display = 'none';
    };
    window.closeEditModal = () => {
        document.getElementById('editTokenModalContainer').innerHTML = '';
        editFormContexts.clear();
        document.getElementById('editModal').style.display = 'none';
    };

    window.openExamStatusModal = () => {
        populateExamSelectionDropdowns();
        document.getElementById('examStatusModal').style.display = 'flex';
    };
    window.closeExamStatusModal = () => {
        document.getElementById('examStatusModal').style.display = 'none';
    };

    window.onclick = (event) => {
        if (event.target.classList.contains('modal')) {
            if (event.target.id === 'addTokenModal') window.closeAddTokenModal();
            else if (event.target.id === 'editModal') window.closeEditModal();
            else if (event.target.id === 'examStatusModal') window.closeExamStatusModal();
            else event.target.style.display = 'none';
        }
    };

    window.attachEventListeners = function() {
        document.getElementById('tokenSearchSubject').addEventListener('keyup', renderTokenTable);
        document.getElementById('scoreSearchName').addEventListener('keyup', () => renderScoreTable(1));
        document.getElementById('scoreSearchClass').addEventListener('keyup', () => renderScoreTable(1));

        const studentSearchInput = document.getElementById('studentSearchInput');
        if (studentSearchInput) { studentSearchInput.addEventListener('keyup', () => renderStudentManagementTable(1)); }

        const studentStatusSearchInput = document.getElementById('studentStatusSearchInput');
        if (studentStatusSearchInput) { studentStatusSearchInput.addEventListener('keyup', () => renderStudentStatusTable(1)); }

        document.getElementById('addStudentForm').addEventListener('submit', handleAddStudent);

        const confirmationPasswordInputs = [
            { id: 'bulkActionPassword', action: window.confirmBulkAction },
            { id: 'deleteAnswerPassword', action: window.confirmDeleteAnswer },
            { id: 'emptyStudentsPassword', action: window.confirmEmptyStudents },
            { id: 'adminPasswordConfirmation', action: window.confirmEmptyTokens },
            { id: 'restoreAdminPassword', action: window.checkRestoreAdminPassword }
        ];

        confirmationPasswordInputs.forEach(item => {
            const input = document.getElementById(item.id);
            if (input) {
                input.addEventListener('keydown', (e) => {
                    if (e.key === 'Enter') { e.preventDefault(); item.action(); }
                });
            }
        });

        document.body.addEventListener('click', function(e) {
            if (e.target.classList.contains('toggle-password')) {
                const input = e.target.previousElementSibling;
                if(input && (input.type === 'password' || input.type === 'text')) {
                    const type = input.getAttribute('type') === 'password' ? 'text' : 'password';
                    input.setAttribute('type', type);
                    e.target.classList.toggle('fa-eye');
                    e.target.classList.toggle('fa-eye-slash');
                }
            }
        });

        const emailInput = document.getElementById('email');
        const passwordInput = document.getElementById('password');
        if (emailInput) { emailInput.addEventListener('keydown', function(e) { if (e.key === 'Enter') { e.preventDefault(); if(passwordInput) passwordInput.focus(); } }); }
        if (passwordInput) { passwordInput.addEventListener('keydown', function(e) { if (e.key === 'Enter') { e.preventDefault(); window.login(); } }); }
    };

    document.addEventListener('DOMContentLoaded', () => {
        itemsPerPageSelect.value = localStorage.getItem('selectedItemsPerPage') || '50';
        window.attachEventListeners();
    });

    window.loadScoresForGrade = async (grade) => {
        loadingOverlay.style.display = 'flex';
        try {
            const targetDb = getDbForGrade(grade);

            const relevantTokens = tokenCache.filter(t => getNumericClass(t.kelas) === grade);

            if (relevantTokens.length === 0) {
                 window.currentScoreGradeFilter = grade;
                 renderScoreTable(1);
                 showNotification(`Belum ada data ujian untuk kelas ${grade}.`, false);
                 return;
            }

            const fetchPromises = relevantTokens.map(async token => {
                try {

                    const submittedSnap = await get(ref(targetDb, `submitted_exams/${token.key}`));
                    const submittedVal = submittedSnap.val() || {};

                    const fetchMissingAnswers = [];
                    const missingStudentIds = [];

                    for (const studentId in submittedVal) {
                        if (submittedVal[studentId].isSubmitted && submittedVal[studentId].nilai === undefined) {
                            missingStudentIds.push(studentId);

                            fetchMissingAnswers.push(get(ref(targetDb, `student_answers/${token.key}/${studentId}`)));
                        }
                    }

                    let answersVal = null;
                    if (fetchMissingAnswers.length > 0) {
                        answersVal = {};
                        const snaps = await Promise.all(fetchMissingAnswers);
                        snaps.forEach((snap, idx) => {
                            if(snap.exists()) {
                                answersVal[missingStudentIds[idx]] = snap.val();
                            }
                        });
                    }

                    return {
                        key: token.key,
                        answersVal: answersVal,
                        submittedVal: submittedVal,
                        tokenData: token,
                        targetDb: targetDb
                    };
                } catch (e) {
                    console.warn(`Gagal fetch data token ${token.token}`, e);
                    return null;
                }
            });

            const results = await Promise.all(fetchPromises);

            results.forEach(res => {
                if (res) {
                    let submittedData = res.submittedVal;

                    if (res.answersVal) {
                        const numericClass = getNumericClass(res.tokenData.kelas);
                        const bankSoalArray = bsBankSoalCache[numericClass] || [];
                        const targetTa = res.tokenData.tahunAjaran.replace(/\//g, '-');
                        const bankSoalData = bankSoalArray.find(b => b.tahunAjaran === targetTa && b.ujian === res.tokenData.ujianName && b.mapel === res.tokenData.subject);
                        let kunjab = bankSoalData?.kunjab;

                        if (kunjab) {
                            const updates = {};

                            for (const studentId in res.answersVal) {
                                const ans = res.answersVal[studentId]?.answers;
                                if (ans) {
                                    const calcScore = calculateScore(ans, kunjab);

                                    updates[`submitted_exams/${res.key}/${studentId}/nilai`] = calcScore;

                                    submittedData[studentId].nilai = calcScore;
                                }
                            }
                            if (Object.keys(updates).length > 0) {

                                update(ref(res.targetDb), updates).catch(err => console.error("Gagal patch nilai otomatis:", err));
                            }
                        }

                        if (!studentAnswersCache[res.key]) studentAnswersCache[res.key] = {};
                        Object.assign(studentAnswersCache[res.key], res.answersVal);
                    }

                    submittedExamsCache[res.key] = submittedData;
                }
            });

            window.currentScoreGradeFilter = grade;
            showNotification(`Data nilai kelas ${grade} berhasil dimuat.`, false);

            renderScoreTable(1);
        } catch (error) {
            console.error(error);
            showNotification("Gagal memuat nilai: " + error.message, true);
        } finally {
            loadingOverlay.style.display = 'none';
        }
    };

    window.refreshDataNilai = async () => {
        if(window.currentScoreGradeFilter === 'ALL') {
            showNotification("Pilih kelas terlebih dahulu.", true);
            return;
        }
        await window.loadScoresForGrade(window.currentScoreGradeFilter);
    };

    window.showSection = (sectionId) => {
        document.querySelectorAll('#dashboardContent > .container, #dashboardContent > div > .container').forEach(s => s.style.display = 'none');
        document.getElementById(sectionId).style.display = 'block';

        if (sectionId === 'bankSoalSection') {
            document.getElementById(sectionId).style.display = 'flex';
        }

        document.querySelectorAll('.sidebar-nav button').forEach(b => b.classList.remove('active'));
        const activeBtn = document.querySelector(`.sidebar-nav button[data-section-id="${sectionId}"]`);
        if (activeBtn) activeBtn.classList.add('active');
        if (sectionId === 'bankSoalSection') syncBankSoalSubmenuActive();

        clearSelection();
        clearManagementSelection();

        if (sectionId === 'scoreSection') {
            window.currentScoreGradeFilter = 'ALL';
            resetScoreTable();
        }

        const actionMap = {
            'dashboardSection': updateDashboard,
            'bankSoalSection': () => {},
            'tokenSection': renderTokenTable,
            'rulesSection': () => { updateSetlokasiStatusDisplay(); renderMinDurationSettingsTable(); renderShuffleSettingsTable(); },
            'setSelectClassSection': renderCustomButtonTable,
            'studentStatusSection': () => renderStudentStatusTable(currentPageStatus),
            'studentSection': () => renderStudentManagementTable(currentPageManagement),
            'scoreSection': () => { }
        };
        actionMap[sectionId]?.();

        if (tokenCache.length > 0) manageTokenListeners();
    };

    window.handleMenuClick = (buttonElement) => {
        const sectionId = buttonElement.dataset.sectionId;
        const action = buttonElement.dataset.action;
        if (action === 'promptLogout') { window.promptLogout(); }
        else if (sectionId) { window.showSection(sectionId); }
    };

    function renderTokenTable() {
        tokenTableBody.innerHTML = '';
        let consolidatedTokens = Array.from(consolidatedTokensMap.values());
        const searchSubject = document.getElementById('tokenSearchSubject').value.trim().toUpperCase();
        if (searchSubject) {
            consolidatedTokens = consolidatedTokens.filter(token => token.subject.toUpperCase().includes(searchSubject));
        }

        consolidatedTokens.sort((a, b) => {
            const timeA = new Date(a.startTime).getTime();
            const timeB = new Date(b.startTime).getTime();
            if (timeA !== timeB) return timeA - timeB;
            const subjectCompare = a.subject.localeCompare(b.subject);
            if (subjectCompare !== 0) return subjectCompare;
            const classA = parseInt(String(a.kelas).match(/\d+/)?.[0] || '0', 10);
            const classB = parseInt(String(b.kelas).match(/\d+/)?.[0] || '0', 10);
            return classA - classB;
        });

        const nowTime = Date.now();

        consolidatedTokens.forEach((data, index) => {
            const row = document.createElement('tr');

            const isExpired = !data.isForceActive && (nowTime >= new Date(data.endTime).getTime());
            if (isExpired) {
                row.classList.add('expired-row');
            }

            const studentsInClass = studentCache.filter(s => getNumericClass(s.class) === getNumericClass(data.kelas));
            let sudahSubmitCount = 0;
            let sudahAksesCount = 0;
            studentsInClass.forEach(student => {
                let hasAccessed = false;
                for (const fbKey of data.firebaseKeys) {
                    if (tokenAccessStatus[fbKey]?.[padStudentId(student.id)]) hasAccessed = true;
                    if (submittedExamsCache[fbKey]?.[padStudentId(student.id)]?.isSubmitted) {
                        sudahSubmitCount++;
                        break;
                    }
                }
                if (hasAccessed) sudahAksesCount++;
            });
            const progresHtml = `Status Submit: <b>${sudahSubmitCount}/${sudahAksesCount}</b><br>Belum Login: <b>${studentsInClass.length - sudahAksesCount}</b>`;
            const isCurrentlyActive = data.isForceActive || data.isActive;
            const statusClass = isCurrentlyActive ? 'on' : 'off';
            const statusText = isCurrentlyActive ? 'ON' : 'OFF';
            const tokenDisplayHtml = `${data.token} <span class="token-status ${statusClass}" onclick="promptToggleForceActive('${escape(data.token)}', '${data.kelas}', ${isCurrentlyActive})">(${statusText})</span>`;

            const ujianTaDisplay = `<div style="white-space: normal; line-height: 1.3;"><b>${escapeHtmlAttributeForJsString(data.ujianName || '-')}</b><br><span style="font-size: 0.85em; color: #7f8c8d;">${escapeHtmlAttributeForJsString(data.tahunAjaran || '-')}</span></div>`;

            row.innerHTML = `
                <td>${index + 1}</td>
                <td class="mapel-cell"><div class="subject-display">${escapeHtmlAttributeForJsString(data.subject)}</div></td>
                <td>${data.kelas}</td>
                <td>${ujianTaDisplay}</td>
                <td>${tokenDisplayHtml}</td>
                <td class="time-cell">${formatDisplayTime(data.startTime)}</td>
                <td class="time-cell">${formatDisplayTime(data.endTime)}</td>
                <td class="duration-cell">${data.durationMinutes ? `${data.durationMinutes} menit` : '-'}</td>
                <td><div style="text-align: left; line-height: 1.5; font-size: 13px;">${progresHtml}</div></td>
                <td>
                    <div class="action-buttons-group">
                        <button class="icon-button edit" onclick="editTokenConsolidated('${escape(data.token)}', '${data.kelas}')" title="Edit Token"><i class="fas fa-edit"></i></button>
                        <button class="icon-button delete" onclick="promptDeleteConsolidated('${escape(data.token)}', '${data.kelas}')" title="Hapus Token"><i class="fas fa-trash-alt"></i></button>
                    </div>
                </td>`;
            tokenTableBody.appendChild(row);
        });
    }

    async function reauthenticateAndExecute(password, errorElementId, actionFunction) {
        const user = authAturan.currentUser;
        const errorElement = document.getElementById(errorElementId);
        errorElement.innerText = '';
        if (!user || !user.email) return errorElement.innerText = 'Sesi tidak valid. Silakan login ulang.';
        if (!password) return errorElement.innerText = 'Password diperlukan.';

        loadingOverlay.style.display = 'flex';
        try {
            await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, password));
            await actionFunction();
        } catch (error) { errorElement.innerText = 'Password salah. Verifikasi gagal.'; } finally { loadingOverlay.style.display = 'none'; }
    }

    window.promptToggleForceActive = (token, kelas, isCurrentlyActive) => {
        const consolidatedToken = Array.from(consolidatedTokensMap.values()).find(t => t.token === unescape(token) && t.kelas === kelas);
        if (!consolidatedToken) return;
        currentConsolidatedTokenInfo = consolidatedToken;
        if (isCurrentlyActive) { document.getElementById('forceInactiveModal').style.display = 'flex'; }
        else { document.getElementById('forceActiveModal').style.display = 'flex'; }
    };

    window.confirmForceActive = async () => {
        if (!currentConsolidatedTokenInfo) return;
        loadingOverlay.style.display = 'flex';
        try {
            const updatePromises = [];
            for (const key of currentConsolidatedTokenInfo.firebaseKeys) {
                const group = Array.from(currentConsolidatedTokenInfo.firebaseGroups)[0];
                const targetDb = getDbForGrade(group || currentConsolidatedTokenInfo.kelas);
                updatePromises.push(update(ref(targetDb, `tokens/${key}`), { isForceActive: true, isActive: true }));
            }
            await Promise.all(updatePromises);
            showNotification('Token diaktifkan secara paksa.');
            manageTokenListeners();
        } catch (error) { showNotification('Gagal mengaktifkan token: ' + error.message, true); } finally { loadingOverlay.style.display = 'none'; closeForceActiveModal(); }
    };

    window.confirmForceInactive = async () => {
        if (!currentConsolidatedTokenInfo) return;
        loadingOverlay.style.display = 'flex';
        try {
            const updatePromises = [];
            for (const key of currentConsolidatedTokenInfo.firebaseKeys) {
                const group = Array.from(currentConsolidatedTokenInfo.firebaseGroups)[0];
                const targetDb = getDbForGrade(group || currentConsolidatedTokenInfo.kelas);
                updatePromises.push(update(ref(targetDb, `tokens/${key}`), { isForceActive: false }));
            }
            await Promise.all(updatePromises);
            showNotification('Mode paksa dinonaktifkan.');
            periksaAndUpdateStatusToken();
            manageTokenListeners();
        } catch(e) { showNotification('Gagal: ' + e.message, true); } finally { loadingOverlay.style.display = 'none'; closeForceInactiveModal(); }
    };

    window.promptDeleteConsolidated = (baseToken, kelas) => {
        const token = Array.from(consolidatedTokensMap.values()).find(t => t.token === unescape(baseToken) && t.kelas === kelas);
        if (!token) return;
        currentConsolidatedTokenInfo = token;
        document.getElementById('deleteModal').style.display = 'flex';
    };

    window.confirmDelete = async () => {
        if (!currentConsolidatedTokenInfo) return;
        loadingOverlay.style.display = 'flex';
        try {
            const group = Array.from(currentConsolidatedTokenInfo.firebaseGroups)[0];
            const targetDb = getDbForGrade(group || currentConsolidatedTokenInfo.kelas);

            const deletePromises = Array.from(currentConsolidatedTokenInfo.firebaseKeys).flatMap(fbKey => {
                return [
                    remove(ref(targetDb, `tokens/${fbKey}`)),
                    remove(ref(targetDb, `exam_access_status/${fbKey}`)),
                    remove(ref(targetDb, `submitted_exams/${fbKey}`)),
                    remove(ref(targetDb, `student_answers/${fbKey}`))
                ];
            });
            await Promise.all(deletePromises);
            showNotification('Token dan semua data terkait berhasil dihapus!');
        } catch (err) { showNotification("Gagal menghapus: " + err.message, true); } finally { loadingOverlay.style.display = 'none'; closeDeleteModal(); }
    };

    window.toggleStudentManagementSelection = (key) => {
        if (selectedManagementKeys.has(key)) { selectedManagementKeys.delete(key); } else { selectedManagementKeys.add(key); }
        updateManagementBulkControlVisibility();
        const selectAllCheckbox = document.getElementById('selectAllManagement');
        if (selectAllCheckbox) {
             const studentsForPage = filteredStudentsManagement.slice((currentPageManagement - 1) * selectedItemsPerPage, currentPageManagement * selectedItemsPerPage);
             const allSelected = studentsForPage.length > 0 && studentsForPage.every(s => selectedManagementKeys.has(s.key));
             selectAllCheckbox.checked = allSelected;
        }
    };

    window.toggleSelectAllManagement = (checkbox) => {
        const isChecked = checkbox.checked;
        const studentsForPage = filteredStudentsManagement.slice((currentPageManagement - 1) * selectedItemsPerPage, currentPageManagement * selectedItemsPerPage);
        studentsForPage.forEach(student => {
            if (isChecked) { selectedManagementKeys.add(student.key); } else { selectedManagementKeys.delete(student.key); }
        });
        updateManagementBulkControlVisibility();
        renderStudentManagementTable(currentPageManagement);
    };

    window.clearManagementSelection = () => {
        selectedManagementKeys.clear();
        updateManagementBulkControlVisibility();
        renderStudentManagementTable(currentPageManagement);
    };

    function updateManagementBulkControlVisibility() {
        if (selectedManagementKeys.size > 0) {
            floatingManagementBulkActions.classList.add('visible');
            selectedManagementCountDisplay.innerText = `${selectedManagementKeys.size} Terpilih`;
        } else {
            floatingManagementBulkActions.classList.remove('visible');
        }
    }

    window.openBulkEditStudentModal = () => {
        document.getElementById('bulkEditCount').innerText = selectedManagementKeys.size;
        document.getElementById('bulkEditClass').value = '';
        document.getElementById('bulkEditRoom').value = '';
        document.getElementById('bulkEditStudentModal').style.display = 'flex';
    };

    window.closeBulkEditStudentModal = () => {
        document.getElementById('bulkEditStudentModal').style.display = 'none';
    };

    window.confirmBulkEditStudent = async () => {
        const newClassRaw = document.getElementById('bulkEditClass').value.trim().toUpperCase();
        const newRoomRaw = document.getElementById('bulkEditRoom').value.trim();

        if (!newClassRaw && !newRoomRaw) {
            showNotification('Tidak ada data yang diisi untuk diubah.', true);
            return;
        }

        if (newClassRaw && !VALID_ROMBELS.includes(newClassRaw)) {
            showNotification('Kelas tidak valid.', true);
            return;
        }

        loadingOverlay.style.display = 'flex';
        try {
            const updates7 = {}, updates8 = {}, updates9 = {};

            for (const key of selectedManagementKeys) {
                const student = studentCache.find(s => s.key === key);
                if (!student) continue;

                const finalClass = newClassRaw || student.class;
                const finalRoom = newRoomRaw ? padRoomNumber(newRoomRaw) : student.room;

                const oldGrade = getNumericClass(student.class);
                const newGrade = getNumericClass(finalClass);

                const newData = {
                    id: student.id,
                    name: student.name,
                    class: finalClass,
                    room: finalRoom
                };

                if (oldGrade === newGrade) {

                    if (newGrade === '7') updates7[`students/${key}`] = newData;
                    if (newGrade === '8') updates8[`students/${key}`] = newData;
                    if (newGrade === '9') updates9[`students/${key}`] = newData;
                } else {

                    if (oldGrade === '7') updates7[`students/${key}`] = null;
                    if (oldGrade === '8') updates8[`students/${key}`] = null;
                    if (oldGrade === '9') updates9[`students/${key}`] = null;

                    if (newGrade === '7') updates7[`students/${key}`] = newData;
                    if (newGrade === '8') updates8[`students/${key}`] = newData;
                    if (newGrade === '9') updates9[`students/${key}`] = newData;
                }
            }

            const promises = [];
            if (Object.keys(updates7).length > 0) promises.push(update(ref(db7), updates7));
            if (Object.keys(updates8).length > 0) promises.push(update(ref(db8), updates8));
            if (Object.keys(updates9).length > 0) promises.push(update(ref(db9), updates9));

            await Promise.all(promises);

            showNotification(`Berhasil mengedit ${selectedManagementKeys.size} peserta.`);
            closeBulkEditStudentModal();
            clearManagementSelection();
        } catch (e) {
            showNotification("Gagal edit massal: " + e.message, true);
        } finally {
            loadingOverlay.style.display = 'none';
        }
    };

    window.openBulkDeleteStudentModal = () => {
        document.getElementById('bulkDeleteCount').innerText = selectedManagementKeys.size;
        document.getElementById('bulkDeleteStudentModal').style.display = 'flex';
    };

    window.closeBulkDeleteStudentModal = () => {
        document.getElementById('bulkDeleteStudentModal').style.display = 'none';
    };

    window.confirmBulkDeleteStudent = async () => {
        loadingOverlay.style.display = 'flex';
        try {
            const updates7 = {}, updates8 = {}, updates9 = {};
            for (const key of selectedManagementKeys) {
                const student = studentCache.find(s => s.key === key);
                if (!student) continue;
                const grade = getNumericClass(student.class);
                if (grade === '7') updates7[`students/${key}`] = null;
                if (grade === '8') updates8[`students/${key}`] = null;
                if (grade === '9') updates9[`students/${key}`] = null;
            }

            const promises = [];
            if (Object.keys(updates7).length > 0) promises.push(update(ref(db7), updates7));
            if (Object.keys(updates8).length > 0) promises.push(update(ref(db8), updates8));
            if (Object.keys(updates9).length > 0) promises.push(update(ref(db9), updates9));

            await Promise.all(promises);
            showNotification(`Berhasil menghapus ${selectedManagementKeys.size} peserta.`);
            closeBulkDeleteStudentModal();
            clearManagementSelection();
        } catch (e) {
            showNotification("Gagal hapus massal: " + e.message, true);
        } finally {
            loadingOverlay.style.display = 'none';
        }
    };

    window.renderStudentManagementTable = function(page = 1) {
        currentPageManagement = page;
        localStorage.setItem('currentPageManagement', currentPageManagement);
        let studentsToDisplay = [...studentCache].sort((a,b) => {
            const classComparison = a.class.toString().localeCompare(b.class.toString(), undefined, {numeric: true, sensitivity: 'base'});
            if (classComparison !== 0) return classComparison;
            return a.name.toString().localeCompare(b.name.toString(), undefined, {sensitivity: 'base'});
        });

        const searchInput = document.getElementById('studentSearchInput').value.trim().toUpperCase();
        if (searchInput) {
            studentsToDisplay = studentsToDisplay.filter(s => s.id.toUpperCase().includes(searchInput) || s.name.toUpperCase().includes(searchInput) || s.class.toUpperCase().includes(searchInput));
        }

        filteredStudentsManagement = studentsToDisplay;
        const totalPages = Math.ceil(filteredStudentsManagement.length / selectedItemsPerPage);
        const studentsForPage = filteredStudentsManagement.slice((page - 1) * selectedItemsPerPage, page * selectedItemsPerPage);

        studentTableBody.innerHTML = '';

        const allSelected = studentsForPage.length > 0 && studentsForPage.every(s => selectedManagementKeys.has(s.key));
        const selectAllCheckbox = document.getElementById('selectAllManagement');
        if(selectAllCheckbox) selectAllCheckbox.checked = allSelected;
        updateManagementBulkControlVisibility();

        studentsForPage.forEach((student, index) => {
            const row = document.createElement('tr');
            const isChecked = selectedManagementKeys.has(student.key);

            row.innerHTML = `
                <td style="text-align: center;">
                    <div style="display: flex; align-items: center; justify-content: center; gap: 5px;">
                        <input type="checkbox" class="management-checkbox" value="${student.key}" style="margin: 0; width: 16px; height: 16px;" ${isChecked ? 'checked' : ''} onchange="toggleStudentManagementSelection('${student.key}')">
                        <span>${(page - 1) * selectedItemsPerPage + index + 1}</span>
                    </div>
                </td>
                <td>${escapeHtml(student.id)}</td>
                <td>${escapeHtml(student.name)}</td>
                <td>${escapeHtml(student.class)}</td>
                <td>${padRoomNumber(student.room)}</td>
                <td>
                    <div class="action-buttons-group">
                        <button class="icon-button edit" onclick="openEditStudentModal('${student.key}', '${student.firebaseGroup}')" title="Edit Data Siswa"><i class="fas fa-edit"></i></button>
                        <button class="icon-button delete" onclick="openDeleteStudentConfirmModal('${student.key}', '${student.firebaseGroup}')" title="Hapus Siswa"><i class="fas fa-trash-alt"></i></button>
                    </div>
                </td>`;
            studentTableBody.appendChild(row);
        });
        renderPaginationControls(studentPaginationDiv, page, totalPages, 'renderStudentManagementTable');
    }

    window.renderStudentStatusTable = function(page = 1) {
        currentPageStatus = page;
        localStorage.setItem('currentPageStatus', currentPageStatus);
        const tokenKeysForDisplay = [];
        let anySelected = false;

        const selectedExamInfoDiv = document.getElementById('selectedExamInfo');
        let infoHtml = '<h4 style="margin: 0 0 8px 0; color: #0d47a1; font-size: 1em;"> <i class="fas fa-info-circle"></i> Filter Ujian Aktif:</h4><div style="display: flex; flex-wrap: wrap; gap: 10px;">';
        let hasInfoToDisplay = false;

        Object.entries(lastSelectedTokens).forEach(([grade, id]) => {
            if (id !== 'DEFAULT') {
                const [token, kelas] = id.split('_');
                const consolidated = Array.from(consolidatedTokensMap.values()).find(t => t.token === token && t.kelas === kelas);
                if (consolidated) {
                    anySelected = true;
                    tokenKeysForDisplay.push(...Array.from(consolidated.firebaseKeys));
                    hasInfoToDisplay = true;
                    infoHtml += `<div style="background: white; padding: 6px 12px; border-radius: 4px; border: 1px solid #bbdefb; font-size: 0.9em; display: flex; align-items: center; gap: 8px; box-shadow: 0 1px 2px rgba(0,0,0,0.05);"><span style="font-weight: bold; color: #1565c0; background-color: #e3f2fd; padding: 2px 6px; border-radius: 3px;">Kelas ${grade}</span><span style="font-weight: 500; color: #333;">${consolidated.subject}</span><span style="color: #7f8c8d; font-size: 0.85em;">•</span><span style="color: #e67e22; font-weight: bold; font-family: monospace; font-size: 1.05em;">${consolidated.token}</span><button onclick="clearExamFilter('${grade}')" style="background: none; border: none; cursor: pointer; color: #ef5350; padding: 2px 0 2px 8px; margin: 0; font-size: 1.1em; display: flex; align-items: center; transition: color 0.2s;" onmouseover="this.style.color='#c62828'" onmouseout="this.style.color='#ef5350'" title="Hapus Filter Kelas ${grade}"><i class="fas fa-times"></i></button></div>`;
                }
            }
        });
        infoHtml += '</div>';

        if (selectedExamInfoDiv) {
            if (hasInfoToDisplay) { selectedExamInfoDiv.innerHTML = infoHtml; selectedExamInfoDiv.style.display = 'block'; }
            else { selectedExamInfoDiv.style.display = 'none'; }
        }

        if (!anySelected) {
            studentStatusInitialMessage.style.display = 'block';
            studentStatusTableContainer.style.display = 'none';
            studentStatusPaginationDiv.innerHTML = '';
            if(floatingBulkActions) floatingBulkActions.classList.remove('visible');
            return;
        }

        studentStatusInitialMessage.style.display = 'none';
        studentStatusTableContainer.style.display = 'block';

        let studentsToDisplay = studentCache.filter(student => {
            const studentGrade = getNumericClass(student.class);
            return tokenCache.some(tc => tokenKeysForDisplay.includes(tc.key) && getNumericClass(tc.kelas) === studentGrade);
        });

        const searchInput = document.getElementById('studentStatusSearchInput').value.trim().toUpperCase();
        if (searchInput) {
            studentsToDisplay = studentsToDisplay.filter(s => s.id.toUpperCase().includes(searchInput) || s.name.toUpperCase().includes(searchInput) || s.class.toUpperCase().includes(searchInput));
        }

        let studentsWithStatus = studentsToDisplay.map(student => {
            const studentIdPadded = padStudentId(student.id);
            let isLoggedInAny = false, isSubmittedAny = false, hasAccessedAny = false;
            let activeFbKey = null, examStartTime = null, durationMinutes = null, lastResetTime = null, lastAccessTimestamp = 0;
            let jumlahDijawab = null, totalSoal = null, lastAnswerSaveTimestamp = 0;

            tokenKeysForDisplay.forEach(fbKey => {
                const token = tokenCache.find(t => t.key === fbKey);
                if (token && getNumericClass(token.kelas) === getNumericClass(student.class)) {
                    const accessData = tokenAccessStatus[fbKey]?.[studentIdPadded];
                    if (submittedExamsCache[fbKey]?.[studentIdPadded]?.isSubmitted) isSubmittedAny = true;
                    if (accessData) {
                        if (accessData.examStartTime) {
                            examStartTime = accessData.examStartTime;
                            durationMinutes = token.durationMinutes;
                            activeFbKey = fbKey;
                        }
                        if (accessData.lastResetTime) lastResetTime = accessData.lastResetTime;
                        if (accessData.isLoggedIn) isLoggedInAny = true;
                        if (accessData.accessCount > 0) hasAccessedAny = true;
                        if (accessData.lastAccessTimestamp) lastAccessTimestamp = Math.max(lastAccessTimestamp, accessData.lastAccessTimestamp);
                        if (accessData.jumlahDijawab !== undefined) jumlahDijawab = accessData.jumlahDijawab;
                        if (accessData.totalSoal !== undefined) totalSoal = accessData.totalSoal;
                        if (accessData.lastAnswerSaveTimestamp) lastAnswerSaveTimestamp = Math.max(lastAnswerSaveTimestamp, accessData.lastAnswerSaveTimestamp);
                    }
                }
            });

            let timeSinceLastPing = 0;
            if (lastAccessTimestamp > 0 && activeFbKey) {
                const trackingKey = `${activeFbKey}_${studentIdPadded}`;
                const localTracker = localHeartbeatTracker[trackingKey];

                if (localTracker) {
                    timeSinceLastPing = Date.now() - localTracker.localTimeReceived;
                } else {
                    timeSinceLastPing = Date.now() - lastAccessTimestamp;
                }

                if ((Date.now() - lastAccessTimestamp) > 300000) {
                    timeSinceLastPing = Date.now() - lastAccessTimestamp;
                }
            }

            let computedStatus = 'Belum Login';
            if (isSubmittedAny) computedStatus = 'Sudah submit';
            else if (isLoggedInAny) {
                if (lastAccessTimestamp > 0 && timeSinceLastPing > 60000) {
                    computedStatus = 'Offline (Keluar aplikasi)';
                } else {
                    computedStatus = 'Sedang mengerjakan';
                }
            }
            else if (hasAccessedAny) computedStatus = 'Belum Login (reset)';

            const stuckMinutes = computeStuckThresholdMinutes(computedStatus, jumlahDijawab, totalSoal, examStartTime, lastAnswerSaveTimestamp);
            const isStuck = !!stuckMinutes;

            return {
                ...student,
                _computedStatus: computedStatus,
                _activeFbKey: activeFbKey,
                _examStartTime: examStartTime,
                _durationMinutes: durationMinutes,
                _lastResetTime: lastResetTime,
                _lastAccessTimestamp: lastAccessTimestamp,
                _timeSinceLastPing: timeSinceLastPing,
                _jumlahDijawab: jumlahDijawab,
                _totalSoal: totalSoal,
                _lastAnswerSaveTimestamp: lastAnswerSaveTimestamp,
                _isStuck: isStuck,
                _stuckMinutes: stuckMinutes
            };
        });

        const statusFilter = document.getElementById('studentStatusFilterStatus').value;
        if (statusFilter !== 'ALL') {
            studentsWithStatus = studentsWithStatus.filter(s => {
                if (statusFilter === 'BELUM_LOGIN') return s._computedStatus === 'Belum Login' || s._computedStatus === 'Belum Login (reset)';
                if (statusFilter === 'SEDANG_MENGERJAKAN') return s._computedStatus === 'Sedang mengerjakan';
                if (statusFilter === 'OFFLINE') return s._computedStatus === 'Offline (Keluar aplikasi)';
                if (statusFilter === 'SUDAH_SUBMIT') return s._computedStatus === 'Sudah submit';
                return true;
            });
        }

        studentsWithStatus.sort((a,b) => {
            const isStuckA = a._isStuck ? 1 : 0;
            const isStuckB = b._isStuck ? 1 : 0;
            if (isStuckA !== isStuckB) return isStuckB - isStuckA;

            const isOfflineA = a._computedStatus === 'Offline (Keluar aplikasi)' ? 1 : 0;
            const isOfflineB = b._computedStatus === 'Offline (Keluar aplikasi)' ? 1 : 0;
            if (isOfflineA !== isOfflineB) return isOfflineB - isOfflineA;

            const classComparison = a.class.toString().localeCompare(b.class.toString(), undefined, {numeric: true, sensitivity: 'base'});
            if (classComparison !== 0) return classComparison;
            return a.name.toString().localeCompare(b.name.toString(), undefined, {sensitivity: 'base'});
        });

        window.filteredStudentsStatus = studentsWithStatus;
        const totalPages = Math.ceil(studentsWithStatus.length / selectedItemsPerPage);
        const studentsForPage = studentsWithStatus.slice((page - 1) * selectedItemsPerPage, page * selectedItemsPerPage);

        const fragment = document.createDocumentFragment();
        const allSelected = studentsForPage.length > 0 && studentsForPage.every(s => selectedStatusKeys.has(s.key));
        const selectAllCheckbox = document.getElementById('selectAllStatus');
        if(selectAllCheckbox) selectAllCheckbox.checked = allSelected;
        updateBulkControlVisibility();

        studentsForPage.forEach((student, index) => {
            const status = student._computedStatus;
            const isChecked = selectedStatusKeys.has(student.key);
            const stateHash = `${status}_${student._examStartTime}_${student._lastResetTime}_${isChecked}_${index}_${student._jumlahDijawab}_${student._totalSoal}_${student._stuckMinutes}`;

            let row = document.getElementById(`status-row-${student.key}`);

            if (row && row.getAttribute('data-state-hash') === stateHash) {

                fragment.appendChild(row);
            } else {
                if (!row) {
                    row = document.createElement('tr');
                    row.id = `status-row-${student.key}`;
                }
                row.setAttribute('data-state-hash', stateHash);

                let currentTimerValue = '--:--:--';
                const existingTimer = row.querySelector('.live-student-timer');
                if (existingTimer && existingTimer.innerText !== '--:--:--') {
                     currentTimerValue = existingTimer.innerText;
                }

                const statusColor = student._isStuck ? '#c0392b' : ({'Sudah submit': '#27ae60', 'Sedang mengerjakan': '#f39c12', 'Offline (Keluar aplikasi)': '#c0392b', 'Belum Login (reset)': '#8e44ad', 'Belum Login': '#e74c3c'}[status] || 'black');
                const statusDisplayText = student._isStuck ? `Lebih ${student._stuckMinutes} menit tidak ada aktivitas (Server Terputus), Perlu dicek!` : status;
                const statusCellHtml = `<td style="color: ${statusColor}; font-weight: bold;" ${student._isStuck ? `title="Status tercatat sistem: ${status}. Tidak ada progres jawaban baru masuk, kemungkinan device siswa terputus dari server."` : ''}>${statusDisplayText}</td>`;

                let sisaWaktuHtml = '<td style="text-align: center; color: #7f8c8d;">-</td>';
                if (status === 'Sudah submit') {
                    sisaWaktuHtml = '<td style="text-align: center; color: #27ae60; font-weight: bold;">Selesai</td>';
                } else if (status === 'Belum Login (reset)' && student._examStartTime && student._durationMinutes && student._lastResetTime) {
                    const targetEndTime = student._examStartTime + (student._durationMinutes * 60 * 1000);
                    const remainingMs = targetEndTime - student._lastResetTime;
                    if (remainingMs > 0) {
                        sisaWaktuHtml = `<td style="text-align: center; color: #f39c12; font-weight: bold;" title="Waktu Dijeda">${formatSecondsToHMS(Math.floor(remainingMs / 1000))} (Jeda)</td>`;
                    } else {
                        sisaWaktuHtml = `<td style="text-align: center; color: #e74c3c; font-weight: bold;">00:00:00</td>`;
                    }
                } else if ((status === 'Sedang mengerjakan' || status === 'Offline (Keluar aplikasi)') && student._examStartTime && student._durationMinutes) {
                    const targetEndTime = student._examStartTime + (student._durationMinutes * 60 * 1000);
                    sisaWaktuHtml = `<td style="text-align: center;"><span class="live-student-timer" data-endtime="${targetEndTime}" data-student-id="${student.id}" data-class="${student.class}" data-token-key="${student._activeFbKey}" style="font-family: monospace; font-size: 1.1em; font-weight: bold; color: ${status === 'Offline (Keluar aplikasi)' ? '#c0392b' : '#d35400'};">${currentTimerValue}</span></td>`;
                }

                const isWorking = status === 'Sedang mengerjakan' || status === 'Offline (Keluar aplikasi)';
                const isSubmitted = status === 'Sudah submit';
                const isResetStatus = status === 'Belum Login (reset)';
                const resetDisabled = !isWorking;
                const submitDisabled = !(isWorking || isResetStatus);
                const deleteDisabled = !isSubmitted;
                const actionButtonsHtml = `<button class="icon-button reset" onclick="promptResetStudent('${student.key}', '${student.id}', '${escape(student.name)}', '${student.class}')" title="Reset Status Login" ${resetDisabled ? 'disabled' : ''}><i class="fas fa-redo"></i></button><button class="icon-button submit" onclick="promptSubmitAnswer('${student.key}', '${student.id}', '${escape(student.name)}', '${student.class}')" title="Kirim Jawaban Manual" ${submitDisabled ? 'disabled' : ''}><i class="fas fa-paper-plane"></i></button><button class="icon-button erase" onclick="promptDeleteAnswer('${student.key}', '${student.id}', '${escape(student.name)}', '${student.class}')" title="Hapus Jawaban" ${deleteDisabled ? 'disabled' : ''}><i class="fas fa-eraser"></i></button>`;

                let progresHtml = '<td style="text-align: center; color: #bdc3c7;">-</td>';
                const stuckBadge = student._isStuck ? ` <i class="fas fa-triangle-exclamation" style="color:#c0392b;" title="Lebih ${student._stuckMinutes} menit tidak ada aktivitas. Cek koneksi/device siswa ini."></i>` : '';
                if (isSubmitted) {
                    progresHtml = '<td style="text-align: center; color: #27ae60;">Terkirim</td>';
                } else if (isWorking) {
                    const jd = student._jumlahDijawab;
                    const ts = student._totalSoal;
                    if (jd !== null && jd !== undefined && ts) {
                        const progresColor = jd <= 0 ? '#e74c3c' : (jd >= ts ? '#27ae60' : '#f39c12');
                        progresHtml = `<td style="text-align: center; font-weight: bold; color: ${progresColor};">${jd}/${ts}${stuckBadge}</td>`;
                    } else {

                        progresHtml = `<td style="text-align: center; font-weight: bold; color: #e74c3c;" title="Belum ada data progres masuk dari device siswa">-/-${stuckBadge}</td>`;
                    }
                }

                row.innerHTML = `<td style="text-align: center;"><div style="display: flex; align-items: center; justify-content: center; gap: 5px;"><input type="checkbox" class="status-checkbox" value="${student.key}" style="margin: 0; width: 16px; height: 16px;" ${isChecked ? 'checked' : ''} onchange="toggleStudentStatusSelection('${student.key}')"><span>${(page - 1) * selectedItemsPerPage + index + 1}</span></div></td><td>${escapeHtml(student.id)}</td><td>${escapeHtml(student.name)}</td><td>${escapeHtml(student.class)}</td><td>${padRoomNumber(student.room)}</td>${statusCellHtml}${sisaWaktuHtml}${progresHtml}<td><div class="action-buttons-group">${actionButtonsHtml}</div></td>`;
                fragment.appendChild(row);
            }
        });

        studentStatusTableBody.innerHTML = '';
        studentStatusTableBody.appendChild(fragment);
        renderPaginationControls(studentStatusPaginationDiv, page, totalPages, 'renderStudentStatusTable');
    }

    window.toggleStudentStatusSelection = (key) => {
        if (selectedStatusKeys.has(key)) { selectedStatusKeys.delete(key); } else { selectedStatusKeys.add(key); }
        updateBulkControlVisibility();
        const selectAllCheckbox = document.getElementById('selectAllStatus');
        if (selectAllCheckbox) {
             const studentsForPage = filteredStudentsStatus.slice((currentPageStatus - 1) * selectedItemsPerPage, currentPageStatus * selectedItemsPerPage);
             const allSelected = studentsForPage.length > 0 && studentsForPage.every(s => selectedStatusKeys.has(s.key));
             selectAllCheckbox.checked = allSelected;
        }
    };

    window.clearExamFilter = (grade) => {
        lastSelectedTokens[grade] = 'DEFAULT';
        localStorage.setItem('lastSelectedTokens', JSON.stringify(lastSelectedTokens));
        const dropdown = document.getElementById(`grade${grade}TokenSelect`);
        if (dropdown) dropdown.value = 'DEFAULT';
        renderStudentStatusTable(1);
        manageTokenListeners();
    };

    window.toggleSelectAllStatus = (checkbox) => {
        const isChecked = checkbox.checked;
        const studentsForPage = filteredStudentsStatus.slice((currentPageStatus - 1) * selectedItemsPerPage, currentPageStatus * selectedItemsPerPage);
        studentsForPage.forEach(student => {
            if (isChecked) { selectedStatusKeys.add(student.key); } else { selectedStatusKeys.delete(student.key); }
        });
        updateBulkControlVisibility();
        renderStudentStatusTable(currentPageStatus);
    };

    window.clearSelection = () => {
        selectedStatusKeys.clear();
        updateBulkControlVisibility();
        renderStudentStatusTable(currentPageStatus);
    };

    function updateBulkControlVisibility() {
        if (selectedStatusKeys.size > 0) { floatingBulkActions.classList.add('visible'); selectedCountDisplay.innerText = `${selectedStatusKeys.size} Terpilih`; }
        else { floatingBulkActions.classList.remove('visible'); }
    }

    window.initiateBulkReset = () => { prepareBulkAction('RESET'); };
    window.initiateBulkSubmit = () => { prepareBulkAction('SUBMIT'); };
    window.initiateBulkDelete = () => { prepareBulkAction('DELETE'); };

    function prepareBulkAction(actionType) {
        pendingBulkActionType = actionType;
        pendingBulkActionStudents = [];
        const tokenKeysForDisplay = [];
        Object.values(lastSelectedTokens).forEach(id => {
            if (id !== 'DEFAULT') {
                const [token, kelas] = id.split('_');
                const consolidated = Array.from(consolidatedTokensMap.values()).find(t => t.token === token && t.kelas === kelas);
                if (consolidated) tokenKeysForDisplay.push(...Array.from(consolidated.firebaseKeys));
            }
        });

        selectedStatusKeys.forEach(studentKey => {
            const student = studentCache.find(s => s.key === studentKey);
            if (!student) return;
            let status = 'Belum Login';
            const studentIdPadded = padStudentId(student.id);
            let isLoggedInAny = false, isSubmittedAny = false, hasAccessedAny = false;
            let lastAccessTimestamp = 0;
            let activeFbKeyBulk = null;

            tokenKeysForDisplay.forEach(fbKey => {
                const token = tokenCache.find(t => t.key === fbKey);
                if(token && getNumericClass(token.kelas) === getNumericClass(student.class)) {
                    const accessData = tokenAccessStatus[fbKey]?.[studentIdPadded];
                    if (submittedExamsCache[fbKey]?.[studentIdPadded]?.isSubmitted) isSubmittedAny = true;
                    if (accessData) {
                        activeFbKeyBulk = fbKey;
                        if (accessData.isLoggedIn) isLoggedInAny = true;
                        if (accessData.accessCount > 0) hasAccessedAny = true;
                        if (accessData.lastAccessTimestamp) lastAccessTimestamp = Math.max(lastAccessTimestamp, accessData.lastAccessTimestamp);
                    }
                }
            });

            let timeSinceLastPing = 0;
            if (lastAccessTimestamp > 0 && activeFbKeyBulk) {
                 const trackingKey = `${activeFbKeyBulk}_${studentIdPadded}`;
                 const localTracker = localHeartbeatTracker[trackingKey];
                 if (localTracker) timeSinceLastPing = Date.now() - localTracker.localTimeReceived;
                 else timeSinceLastPing = Date.now() - lastAccessTimestamp;
                 if ((Date.now() - lastAccessTimestamp) > 300000) timeSinceLastPing = Date.now() - lastAccessTimestamp;
            }

            if (isSubmittedAny) status = 'Sudah submit';
            else if (isLoggedInAny) {
                if (lastAccessTimestamp > 0 && timeSinceLastPing > 60000) status = 'Offline (Keluar aplikasi)';
                else status = 'Sedang mengerjakan';
            }
            else if (hasAccessedAny) status = 'Belum Login (reset)';

            let isValid = false;
            if (actionType === 'RESET') { if (status === 'Sedang mengerjakan' || status === 'Offline (Keluar aplikasi)') isValid = true; }
            else if (actionType === 'SUBMIT') { if (status === 'Sedang mengerjakan' || status === 'Belum Login (reset)' || status === 'Offline (Keluar aplikasi)') isValid = true; }
            else if (actionType === 'DELETE') { if (status === 'Sudah submit') isValid = true; }
            if (isValid) { pendingBulkActionStudents.push({ student: student, status: status }); }
        });

        if (pendingBulkActionStudents.length === 0) {
            let requiredStatusMsg = '';
            if (actionType === 'RESET') requiredStatusMsg = "'Sedang mengerjakan'";
            if (actionType === 'SUBMIT') requiredStatusMsg = "'Sedang mengerjakan' atau 'Belum Login (reset)'";
            if (actionType === 'DELETE') requiredStatusMsg = "'Sudah submit'";
            showNotification(`Tidak ada siswa terpilih yang memenuhi syarat (Status harus: ${requiredStatusMsg}).`, true);
            return;
        }

        let title = ''; let statusColor = '';
        if (actionType === 'RESET') { title = 'Reset Login Massal'; statusColor = '#f39c12'; }
        else if (actionType === 'SUBMIT') { title = 'Kirim Jawaban Massal'; statusColor = '#27ae60'; }
        else { title = 'Hapus Jawaban Massal'; statusColor = '#e74c3c'; }

        document.getElementById('bulkActionTitle').innerText = title;
        document.getElementById('bulkActionMessage').innerHTML = `Anda akan melakukan <b>${title}</b>. <br>Dari <b>${selectedStatusKeys.size}</b> siswa yang dipilih, hanya <b>${pendingBulkActionStudents.length}</b> siswa yang memenuhi syarat.`;
        const tbody = document.getElementById('bulkActionTableBody');
        tbody.innerHTML = '';
        pendingBulkActionStudents.forEach(item => {
            const row = document.createElement('tr');
            row.innerHTML = `<td>${escapeHtml(item.student.id)}</td><td>${escapeHtml(item.student.name)}</td><td>${escapeHtml(item.student.class)}</td><td style="color: ${statusColor}; font-weight: bold;">${item.status}</td>`;
            tbody.appendChild(row);
        });

        const passwordContainer = document.getElementById('bulkActionPasswordContainer');
        const passwordInput = document.getElementById('bulkActionPassword');
        const passwordError = document.getElementById('bulkActionPasswordError');
        passwordInput.value = ''; passwordError.innerText = '';
        if (actionType === 'DELETE') { passwordContainer.style.display = 'block'; } else { passwordContainer.style.display = 'none'; }
        document.getElementById('bulkActionModal').style.display = 'flex';
    }

    window.closeBulkActionModal = () => { document.getElementById('bulkActionModal').style.display = 'none'; pendingBulkActionType = null; pendingBulkActionStudents = []; document.getElementById('bulkActionPasswordContainer').style.display = 'none'; };

    window.confirmBulkAction = async () => {
        if (!pendingBulkActionType || pendingBulkActionStudents.length === 0) return;
        if (pendingBulkActionType === 'DELETE') {
            const password = document.getElementById('bulkActionPassword').value;
            const errorElement = document.getElementById('bulkActionPasswordError');
            errorElement.innerText = '';
            if (!password) { errorElement.innerText = 'Password diperlukan untuk menghapus data.'; return; }
            loadingOverlay.style.display = 'flex';
            try { const user = authAturan.currentUser; await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, password)); }
            catch (error) { loadingOverlay.style.display = 'none'; errorElement.innerText = 'Password salah. Verifikasi gagal.'; return; }
        } else { loadingOverlay.style.display = 'flex'; }

        try {
            const updatesByDb = { '7': {}, '8': {}, '9': {} };

            const tokenKeysForDisplay = [];
             Object.values(lastSelectedTokens).forEach(id => {
                if (id !== 'DEFAULT') {
                    const [token, kelas] = id.split('_');
                    const consolidated = Array.from(consolidatedTokensMap.values()).find(t => t.token === token && t.kelas === kelas);
                    if (consolidated) tokenKeysForDisplay.push(...Array.from(consolidated.firebaseKeys));
                }
            });

            pendingBulkActionStudents.forEach(item => {
                const studentIdPadded = padStudentId(item.student.id);
                const relevantFbKeys = tokenKeysForDisplay.filter(fbKey => {
                     const token = tokenCache.find(t => t.key === fbKey);
                     return token && getNumericClass(token.kelas) === getNumericClass(item.student.class);
                });

                relevantFbKeys.forEach(fbKey => {
                    const token = tokenCache.find(t => t.key === fbKey);
                    const group = token ? token.firebaseGroup : getNumericClass(item.student.class);

                    if (updatesByDb[group]) {
                        if (pendingBulkActionType === 'RESET') {
                            updatesByDb[group][`exam_access_status/${fbKey}/${studentIdPadded}/isLoggedIn`] = false;
                            updatesByDb[group][`exam_access_status/${fbKey}/${studentIdPadded}/lastResetTime`] = Date.now();
                        }
                        else if (pendingBulkActionType === 'SUBMIT') { updatesByDb[group][`submitted_exams/${fbKey}/${studentIdPadded}`] = { isSubmitted: true, timestamp: Date.now() }; updatesByDb[group][`exam_access_status/${fbKey}/${studentIdPadded}/isLoggedIn`] = false; }
                        else if (pendingBulkActionType === 'DELETE') { updatesByDb[group][`submitted_exams/${fbKey}/${studentIdPadded}`] = null; updatesByDb[group][`student_answers/${fbKey}/${studentIdPadded}`] = null; updatesByDb[group][`exam_access_status/${fbKey}/${studentIdPadded}`] = null; }
                    }
                });
            });

            const promises = [];
            if(Object.keys(updatesByDb['7']).length > 0) promises.push(update(ref(db7), updatesByDb['7']));
            if(Object.keys(updatesByDb['8']).length > 0) promises.push(update(ref(db8), updatesByDb['8']));
            if(Object.keys(updatesByDb['9']).length > 0) promises.push(update(ref(db9), updatesByDb['9']));

            await Promise.all(promises);

            showNotification(`Aksi massal berhasil dilakukan pada ${pendingBulkActionStudents.length} siswa.`);
            selectedStatusKeys.clear();
            updateBulkControlVisibility();
            renderStudentStatusTable(currentPageStatus);
        } catch (error) { showNotification("Gagal melakukan aksi massal: " + error.message, true); } finally { loadingOverlay.style.display = 'none'; closeBulkActionModal(); }
    };

    function renderPaginationControls(container, currentPage, totalPages, renderFunction) {
        container.innerHTML = '';
        if (totalPages <= 1) return;
        const prevButton = document.createElement('button');
        prevButton.innerText = 'Sebelumnya';
        prevButton.disabled = currentPage === 1;
        prevButton.onclick = () => window[renderFunction](currentPage - 1);
        container.appendChild(prevButton);
        container.appendChild(document.createElement('span')).innerText = `Halaman ${currentPage} dari ${totalPages}`;
        const nextButton = document.createElement('button');
        nextButton.innerText = 'Berikutnya';
        nextButton.disabled = currentPage === totalPages;
        nextButton.onclick = () => window[renderFunction](currentPage + 1);
        container.appendChild(nextButton);
    }

    window.updateItemsPerPage = (value) => {
        selectedItemsPerPage = parseInt(value, 10);
        localStorage.setItem('selectedItemsPerPage', selectedItemsPerPage);
        renderStudentManagementTable(1);
        renderStudentStatusTable(1);
        renderScoreTable(1);
    };

    window.populateExamSelectionDropdowns = populateExamSelectionDropdowns;

    window.saveSelectedExamTokens = () => {
        lastSelectedTokens = { '7': grade7TokenSelect.value, '8': grade8TokenSelect.value, '9': grade9TokenSelect.value };
        localStorage.setItem('lastSelectedTokens', JSON.stringify(lastSelectedTokens));
        showNotification('Pilihan ujian disimpan.');
        manageTokenListeners();

        closeExamStatusModal();
        renderStudentStatusTable(1);
    };

    function populateExamSelectionDropdowns() {
        const gradeDropdowns = { '7': grade7TokenSelect, '8': grade8TokenSelect, '9': grade9TokenSelect };
        const currentSelections = {};
        Object.keys(gradeDropdowns).forEach(grade => { currentSelections[grade] = gradeDropdowns[grade].value; });
        Object.values(gradeDropdowns).forEach(d => d.innerHTML = '<option value="DEFAULT">[Kosong]</option>');
        Array.from(consolidatedTokensMap.values()).sort((a,b) => a.subject.localeCompare(b.subject)).forEach(t => {
            const dropdown = gradeDropdowns[getNumericClass(t.kelas)];
            if(dropdown) dropdown.innerHTML += `<option value="${t.token}_${t.kelas}">${t.subject} (Kls ${t.kelas}) - ${t.isActive || t.isForceActive ? '(Aktif)' : ''}</option>`;
        });
        Object.entries(gradeDropdowns).forEach(([grade, dropdown]) => {
            const savedValue = lastSelectedTokens[grade];
            const currentValue = currentSelections[grade];
            const isCurrentValid = currentValue && dropdown.querySelector(`option[value="${currentValue}"]`);
            const isSavedValid = savedValue && dropdown.querySelector(`option[value="${savedValue}"]`);
            if (isCurrentValid) { dropdown.value = currentValue; }
            else if (isSavedValid) { dropdown.value = savedValue; }
            else { dropdown.value = 'DEFAULT'; }
        });
    }

    function periksaAndUpdateStatusToken() {
        const now = new Date();
        let statusChanged = false;
        tokenCache.forEach(token => {
            const newIsActive = token.isForceActive || (now >= new Date(token.startTime) && now < new Date(token.endTime));
            if (token.isActive !== newIsActive) {
                const group = token.firebaseGroup;
                const targetDb = getDbForGrade(group);
                update(ref(targetDb, `tokens/${token.key}`), { isActive: newIsActive });
                statusChanged = true;
            }
        });
        if (statusChanged) manageTokenListeners();
    }

    window.promptResetStudent = (key, id, name, sClass) => { studentKeyForAction = key; studentIdForAction = id; studentNameForAction = unescape(name); studentClassForAction = sClass; document.getElementById('resetStudentNameDisplay').innerText = unescape(name); document.getElementById('resetStudentIdDisplay').innerText = id; document.getElementById('resetStudentModal').style.display = 'flex'; };

    window.confirmResetStudent = async () => {
        if (!studentIdForAction || !studentClassForAction) return;
        const studentGrade = getNumericClass(studentClassForAction);
        const selectedTokenId = lastSelectedTokens[studentGrade];
        if (!selectedTokenId || selectedTokenId === 'DEFAULT') { showNotification(`Silakan pilih ujian di menu 'Status Ujian' untuk kelas ${studentGrade} terlebih dahulu.`, true); closeResetStudentModal(); return; }
        const [token, kelas] = selectedTokenId.split('_');
        const consolidatedToken = Array.from(consolidatedTokensMap.values()).find(t => t.token === token && t.kelas === kelas);
        if (!consolidatedToken) { showNotification("Token yang dipilih tidak valid atau tidak ditemukan.", true); closeResetStudentModal(); return; }

        loadingOverlay.style.display = 'flex';
        try {
            const targetDb = getDbForGrade(studentGrade);
            const updates = {};
            const studentIdPadded = padStudentId(studentIdForAction);
            for (const fbKey of consolidatedToken.firebaseKeys) {
                updates[`exam_access_status/${fbKey}/${studentIdPadded}/isLoggedIn`] = false;
                updates[`exam_access_status/${fbKey}/${studentIdPadded}/lastResetTime`] = Date.now();
            }
            await update(ref(targetDb), updates);
            showNotification(`Status login siswa ${studentIdForAction} berhasil direset untuk ujian yang dipilih.`);
        } catch (error) { showNotification("Gagal mereset: " + error.message, true); } finally { loadingOverlay.style.display = 'none'; closeResetStudentModal(); }
    };

    window.promptSubmitAnswer = (key, id, name, sClass) => { studentKeyForAction = key; studentIdForAction = id; studentNameForAction = unescape(name); studentClassForAction = sClass; document.getElementById('submitStudentNameDisplay').innerText = unescape(name); document.getElementById('submitStudentIdDisplay').innerText = id; document.getElementById('submitAnswerModal').style.display = 'flex'; };
    window.confirmSubmitAnswer = async () => {
        if (!studentIdForAction || !studentClassForAction) return;
        const studentGrade = getNumericClass(studentClassForAction);
        const selectedTokenId = lastSelectedTokens[studentGrade];
        if (!selectedTokenId || selectedTokenId === 'DEFAULT') { showNotification(`Silakan pilih ujian di menu 'Status Ujian' untuk kelas ${studentGrade} terlebih dahulu.`, true); closeSubmitAnswerModal(); return; }
        const [token, kelas] = selectedTokenId.split('_');
        const consolidatedToken = Array.from(consolidatedTokensMap.values()).find(t => t.token === token && t.kelas === kelas);
        if (!consolidatedToken) { showNotification("Token yang dipilih tidak valid atau tidak ditemukan.", true); closeSubmitAnswerModal(); return; }
        loadingOverlay.style.display = 'flex';
        try {
            const targetDb = getDbForGrade(studentGrade);
            const updates = {};
            const studentIdPadded = padStudentId(studentIdForAction);
            for (const fbKey of consolidatedToken.firebaseKeys) { updates[`submitted_exams/${fbKey}/${studentIdPadded}`] = { isSubmitted: true, timestamp: Date.now() }; updates[`exam_access_status/${fbKey}/${studentIdPadded}/isLoggedIn`] = false; }
            await update(ref(targetDb), updates);
            showNotification(`Jawaban siswa ${studentIdForAction} untuk ujian yang dipilih berhasil disubmit.`);
        } catch (error) { showNotification("Gagal: " + error.message, true); } finally { loadingOverlay.style.display = 'none'; closeSubmitAnswerModal(); }
    };

    window.promptDeleteAnswer = (key, id, name, sClass) => { studentKeyForAction = key; studentIdForAction = id; studentNameForAction = unescape(name); studentClassForAction = sClass; document.getElementById('deleteAnswerStudentNameDisplay').innerText = unescape(name); document.getElementById('deleteAnswerStudentIdDisplay').innerText = id; document.getElementById('deleteAnswerPassword').value = ''; document.getElementById('deleteAnswerPasswordError').innerText = ''; document.getElementById('deleteAnswerModal').style.display = 'flex'; };
    window.confirmDeleteAnswer = async () => {
        const password = document.getElementById('deleteAnswerPassword').value;
        await reauthenticateAndExecute(password, 'deleteAnswerPasswordError', async () => {
            if (!studentIdForAction || !studentClassForAction) return;
            const studentGrade = getNumericClass(studentClassForAction);
            const selectedTokenId = lastSelectedTokens[studentGrade];
            if (!selectedTokenId || selectedTokenId === 'DEFAULT') { showNotification(`Silakan pilih ujian di menu 'Status Ujian' untuk kelas ${studentGrade} terlebih dahulu.`, true); closeDeleteAnswerModal(); return; }
            const [token, kelas] = selectedTokenId.split('_');
            const consolidatedToken = Array.from(consolidatedTokensMap.values()).find(t => t.token === token && t.kelas === kelas);
            if (!consolidatedToken) { showNotification("Token yang dipilih tidak valid atau tidak ditemukan.", true); closeDeleteAnswerModal(); return; }

            const targetDb = getDbForGrade(studentGrade);
            const updates = {};
            const studentIdPadded = padStudentId(studentIdForAction);
            for (const fbKey of consolidatedToken.firebaseKeys) { updates[`submitted_exams/${fbKey}/${studentIdPadded}`] = null; updates[`student_answers/${fbKey}/${studentIdPadded}`] = null; updates[`exam_access_status/${fbKey}/${studentIdPadded}`] = null; }
            await update(ref(targetDb), updates);
            showNotification(`Semua jawaban siswa ${studentIdForAction} untuk ujian yang dipilih telah dihapus.`);
            closeDeleteAnswerModal();
        });
    };

    function loadSetlokasiSettings() { return new Promise(r => onValue(ref(dbAturan, 'setlokasi'), s => { const val=s.val()||{}; isLocationEnabledAdmin=val.isLocationEnabled||!1; allowedRadiusMeterAdmin=(val.allowedRadiusKm||0.075)*1000; currentLocationKeyAdmin=val.currentKey||''; keyLastGeneratedAdmin=val.keyLastGenerated||0; if(isLocationEnabledAdmin && Date.now()-keyLastGeneratedAdmin > FIFTEEN_MINUTES_IN_MS) update(ref(dbAturan,'setlokasi'),{currentKey:generateRandomKey(5),keyLastGenerated:Date.now()}); r(); }, {onlyOnce:!0})); }

    function loadMinDurationSettings() { return new Promise(r => onValue(ref(dbAturan, 'min_duration_settings'), s => { const val=s.val()||{}; isMinDurationEnabledAdmin=val.isMinDurationEnabled||!1; minSubmitDurationSecondsAdmin=val.minDurationSeconds||1800; r(); }, {onlyOnce:!0})); }

    function loadShuffleSettings() { return new Promise(r => onValue(ref(dbAturan, 'acaksoalpilgan'), s => { shuffleSettingsCache=s.val()||{soal:!0,pilgan:!0}; r(); }, {onlyOnce:!0})); }

    function renderShuffleSettingsTable() { shuffleSettingsTableBody.innerHTML = `<tr><td>Acak Urutan Soal</td><td style="color:${shuffleSettingsCache.soal?'green':'red'};font-weight:bold;">${shuffleSettingsCache.soal?'ON':'OFF'}</td><td><label class="switch"><input type="checkbox" onchange="toggleShuffleSetting('soal')" ${shuffleSettingsCache.soal?'checked':''}><span class="slider"></span></label></td></tr><tr><td>Acak Urutan Pilihan Ganda</td><td style="color:${shuffleSettingsCache.pilgan?'green':'red'};font-weight:bold;">${shuffleSettingsCache.pilgan?'ON':'OFF'}</td><td><label class="switch"><input type="checkbox" onchange="toggleShuffleSetting('pilgan')" ${shuffleSettingsCache.pilgan?'checked':''}><span class="slider"></span></label></td></tr>`; }

    window.toggleShuffleSetting = async (setting) => { const path = `acaksoalpilgan/${setting}`; const newValue = !shuffleSettingsCache[setting]; loadingOverlay.style.display = 'flex'; try { await update(ref(dbAturan, { [path]: newValue })); showNotification(`Pengaturan '${setting}' berhasil diperbarui.`); await loadShuffleSettings(); renderShuffleSettingsTable(); } catch (error) { showNotification(`Gagal memperbarui pengaturan: ${error.message}`, true); } finally { loadingOverlay.style.display = 'none'; } };

    const CUSTOM_BUTTON_COLORS = { blue: 'BIRU', orange: 'ORANGE', maroon: 'MAROON' };
    const customButtonsRef = () => ref(dbAturan, 'publicSettings/customButtons');

    function loadCustomButtons() { return new Promise(r => onValue(customButtonsRef(), s => { customButtonsCache = s.val() || {}; r(); }, { onlyOnce: true })); }

    function renderCustomButtonTable() {
        const body = document.getElementById('customButtonTableBody');
        const items = Object.entries(customButtonsCache).sort((a, b) => (a[1].createdAt || 0) - (b[1].createdAt || 0));
        if (items.length === 0) { body.innerHTML = '<tr><td colspan="6" style="text-align:center;color:#7f8c8d;font-style:italic;">Belum ada tombol custom.</td></tr>'; return; }
        body.innerHTML = items.map(([id, b]) => {
            const color = CUSTOM_BUTTON_COLORS[b.color] ? b.color : 'blue';
            const url = escapeHtml(b.url);
            return `<tr><td style="font-weight:bold;">${escapeHtml(b.name)}</td><td style="text-align:center;"><span class="color-badge ${color}">${CUSTOM_BUTTON_COLORS[color]}</span></td><td class="link-cell"><a href="${url}" target="_blank" rel="noopener">${url}</a></td><td style="text-align:center;color:${b.enabled ? 'green' : 'red'};font-weight:bold;">${b.enabled ? 'ON' : 'OFF'}</td><td style="text-align:center;"><label class="switch"><input type="checkbox" onchange="toggleCustomButton('${id}')" ${b.enabled ? 'checked' : ''}><span class="slider"></span></label></td><td><div class="action-buttons-group"><button class="icon-button edit" onclick="openCustomButtonModal('${id}')" title="Edit"><i class="fas fa-edit"></i></button><button class="icon-button delete" onclick="deleteCustomButton('${id}')" title="Hapus"><i class="fas fa-trash-alt"></i></button></div></td></tr>`;
        }).join('');
    }

    window.openCustomButtonModal = (id) => {
        const form = document.getElementById('customButtonForm');
        form.reset();
        form.dataset.id = id || '';
        document.getElementById('customButtonErrorMsg').innerText = '';
        document.getElementById('customButtonModalTitle').innerText = id ? 'Edit Tombol' : 'Tambah Tombol';
        if (id && customButtonsCache[id]) {
            const b = customButtonsCache[id];
            document.getElementById('customButtonName').value = b.name || '';
            document.getElementById('customButtonUrl').value = b.url || '';
            const radio = form.querySelector(`input[name="customButtonColor"][value="${b.color}"]`);
            if (radio) radio.checked = true;
        }
        document.getElementById('customButtonModal').style.display = 'flex';
    };
    window.closeCustomButtonModal = () => document.getElementById('customButtonModal').style.display = 'none';

    document.getElementById('customButtonName').addEventListener('input', (e) => { e.target.value = e.target.value.toUpperCase(); });

    document.getElementById('customButtonForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        const id = e.target.dataset.id;
        const name = document.getElementById('customButtonName').value.trim().toUpperCase();
        let url = document.getElementById('customButtonUrl').value.trim();
        const color = e.target.querySelector('input[name="customButtonColor"]:checked').value;
        if (!name || !url) { document.getElementById('customButtonErrorMsg').innerText = 'Nama dan link tidak boleh kosong!'; return; }
        if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
        loadingOverlay.style.display = 'flex';
        try {
            if (id) await update(ref(dbAturan, `publicSettings/customButtons/${id}`), { name, color, url });
            else await push(customButtonsRef(), { name, color, url, enabled: true, createdAt: Date.now() });
            closeCustomButtonModal();
            showNotification(id ? 'Tombol berhasil diperbarui!' : 'Tombol berhasil ditambahkan!');
            await loadCustomButtons();
            renderCustomButtonTable();
        } catch (error) { showNotification('Gagal: ' + error.message, true); }
        finally { loadingOverlay.style.display = 'none'; }
    });

    window.toggleCustomButton = async (id) => {
        const b = customButtonsCache[id];
        if (!b) return;
        loadingOverlay.style.display = 'flex';
        try {
            await update(ref(dbAturan, `publicSettings/customButtons/${id}`), { enabled: !b.enabled });
            await loadCustomButtons();
        } catch (error) { showNotification('Gagal: ' + error.message, true); }
        finally { loadingOverlay.style.display = 'none'; renderCustomButtonTable(); }
    };

    window.deleteCustomButton = (id) => {
        const b = customButtonsCache[id];
        if (!b) return;
        window.openGenericConfirmModal('Hapus Tombol', `Yakin ingin menghapus tombol "${b.name}"?`, async () => {
            loadingOverlay.style.display = 'flex';
            try {
                await remove(ref(dbAturan, `publicSettings/customButtons/${id}`));
                showNotification('Tombol dihapus!');
                await loadCustomButtons();
                renderCustomButtonTable();
            } catch (error) { showNotification('Gagal: ' + error.message, true); }
            finally { loadingOverlay.style.display = 'none'; }
        });
    };

    function updateSetlokasiStatusDisplay() { const statusText = isLocationEnabledAdmin ? 'ON' : 'OFF'; const statusColor = isLocationEnabledAdmin ? 'green' : 'red'; locationSettingsTableBody.innerHTML = `<tr><td>${currentLocationKeyAdmin}</td><td>${defaultLocationCoordinate}</td><td>${allowedRadiusMeterAdmin}m</td><td style="color:${statusColor};font-weight:bold;">${statusText}</td><td><button class="icon-button edit" onclick="openSetlokasiModal()"><i class="fas fa-edit"></i></button></td></tr>`; }
    function renderMinDurationSettingsTable() { const statusText = isMinDurationEnabledAdmin ? 'ON' : 'OFF'; const statusColor = isMinDurationEnabledAdmin ? 'green' : 'red'; const displayString = `${formatSecondsToHMS(minSubmitDurationSecondsAdmin)} (${minSubmitDurationSecondsAdmin/60} menit)`; minDurationSettingsTableBody.innerHTML = `<tr><td>${displayString}</td><td style="color:${statusColor};font-weight:bold;">${statusText}</td><td><button class="icon-button edit" onclick="openSetMinDurationModal()"><i class="fas fa-edit"></i></button></td></tr>`; }

    window.openSetlokasiModal = () => document.getElementById('setlokasiModal').style.display = 'flex';
    window.closeSetlokasiModal = () => document.getElementById('setlokasiModal').style.display = 'none';
    window.openGantiRadiusModal = () => { document.getElementById('gantiRadiusModal').style.display = 'flex'; document.getElementById('radiusMeter').value = allowedRadiusMeterAdmin; closeSetlokasiModal(); };
    window.closeGantiRadiusModal = () => document.getElementById('gantiRadiusModal').style.display = 'none';
    window.aktifkanLokasi = async () => { await update(ref(dbAturan, 'setlokasi'), { isLocationEnabled: true }); showNotification('Lokasi diaktifkan.'); closeSetlokasiModal(); await loadSetlokasiSettings(); updateSetlokasiStatusDisplay(); };
    window.nonaktifkanLokasi = async () => { await update(ref(dbAturan, 'setlokasi'), { isLocationEnabled: false }); showNotification('Lokasi dinonaktifkan.'); closeSetlokasiModal(); await loadSetlokasiSettings(); updateSetlokasiStatusDisplay(); };
    window.gantiRadiusDanAktifkan = async () => { const r = parseInt(document.getElementById('radiusMeter').value); if(isNaN(r) || r<=0) return; await update(ref(dbAturan, 'setlokasi'), { allowedRadiusKm: r / 1000, isLocationEnabled: true }); showNotification(`Radius diubah jadi ${r}m & diaktifkan.`); closeGantiRadiusModal(); await loadSetlokasiSettings(); updateSetlokasiStatusDisplay(); };

    window.openSetMinDurationModal = () => { document.getElementById('setMinDurationModal').style.display = 'flex'; document.getElementById('minDurationMinutesInput').value = minSubmitDurationSecondsAdmin / 60; };
    window.closeSetMinDurationModal = () => document.getElementById('setMinDurationModal').style.display = 'none';
    window.aktifkanMinDuration = async () => { await update(ref(dbAturan, 'min_duration_settings'), { isMinDurationEnabled: true }); showNotification('Durasi minimal diaktifkan.'); closeSetMinDurationModal(); await loadMinDurationSettings(); renderMinDurationSettingsTable(); };
    window.nonaktifkanMinDuration = async () => { await update(ref(dbAturan, 'min_duration_settings'), { isMinDurationEnabled: false }); showNotification('Durasi minimal dinonaktifkan.'); closeSetMinDurationModal(); await loadMinDurationSettings(); renderMinDurationSettingsTable(); };
    window.setMinDurationAndActivate = async () => { const m = parseInt(document.getElementById('minDurationMinutesInput').value); if(isNaN(m)) return; await update(ref(dbAturan, 'min_duration_settings'), { minDurationSeconds: m * 60, isMinDurationEnabled: true }); showNotification(`Durasi minimal diubah & diaktifkan.`); closeSetMinDurationModal(); await loadMinDurationSettings(); renderMinDurationSettingsTable(); };

    function updateDashboard() { if(document.getElementById('dashboardSection').style.display === 'block') { updateHighlightCards(); renderProgressCards(); } }

    function updateHighlightCards() {
        const now = Date.now();

        let upcomingOrActiveTokens = { '7': 0, '8': 0, '9': 0 };
        let expiredTokens = { '7': 0, '8': 0, '9': 0 };

        Array.from(consolidatedTokensMap.values()).forEach(t => {
            const grade = getNumericClass(t.kelas);
            if (!grade) return;

            const isExpired = !t.isForceActive && (now >= new Date(t.endTime).getTime());

            if (!isExpired) {
                if(upcomingOrActiveTokens[grade] !== undefined) upcomingOrActiveTokens[grade]++;
            } else {
                if(expiredTokens[grade] !== undefined) expiredTokens[grade]++;
            }
        });

        let students = { '7': 0, '8': 0, '9': 0 };
        studentCache.forEach(s => {
            const grade = getNumericClass(s.class);
            if (students[grade] !== undefined) students[grade]++;
        });

        const locStatus = isLocationEnabledAdmin ? 'ON' : 'OFF';
        const locColor = isLocationEnabledAdmin ? '#27ae60' : '#e74c3c';

        const soalStatus = shuffleSettingsCache.soal ? 'ON' : 'OFF';
        const soalColor = shuffleSettingsCache.soal ? '#27ae60' : '#e74c3c';

        const pilganStatus = shuffleSettingsCache.pilgan ? 'ON' : 'OFF';
        const pilganColor = shuffleSettingsCache.pilgan ? '#27ae60' : '#e74c3c';

        const durasiMenit = Math.floor(minSubmitDurationSecondsAdmin / 60);
        const durasiStatus = isMinDurationEnabledAdmin ? `${durasiMenit}m (ON)` : `${durasiMenit}m (OFF)`;
        const durasiColor = isMinDurationEnabledAdmin ? '#27ae60' : '#e74c3c';

        highlightCardsContainer.innerHTML = `
            <div class="highlight-card" style="align-items: stretch; cursor: pointer;" onclick="showSection('tokenSection')" title="Buka Menu Token">
                <span class="icon" style="background-color: #27ae60;"><i class="fas fa-play-circle"></i></span>
                <div class="info" style="width: 100%; display: flex; flex-direction: column; justify-content: center;">
                    <p style="font-weight:bold; margin: 0 0 8px 0; color:#2c3e50; font-size: 1.1em;">Jumlah Token</p>
                    <div style="font-size: 0.9em; color:#34495e; display:grid; grid-template-columns: 1fr 1fr 1fr; gap:5px; text-align:center;">
                        <div style="background:#f8f9fa; padding:5px 2px; border-radius:4px;">Kls 7<br><b style="font-size:1.3em; color:#27ae60;">${upcomingOrActiveTokens['7']}</b></div>
                        <div style="background:#f8f9fa; padding:5px 2px; border-radius:4px;">Kls 8<br><b style="font-size:1.3em; color:#27ae60;">${upcomingOrActiveTokens['8']}</b></div>
                        <div style="background:#f8f9fa; padding:5px 2px; border-radius:4px;">Kls 9<br><b style="font-size:1.3em; color:#27ae60;">${upcomingOrActiveTokens['9']}</b></div>
                    </div>
                </div>
            </div>
            
            <div class="highlight-card" style="align-items: stretch; cursor: pointer;" onclick="showSection('tokenSection')" title="Buka Menu Token">
                <span class="icon" style="background-color: #7f8c8d;"><i class="fas fa-stop-circle"></i></span>
                <div class="info" style="width: 100%; display: flex; flex-direction: column; justify-content: center;">
                    <p style="font-weight:bold; margin: 0 0 8px 0; color:#2c3e50; font-size: 1.1em;">Token Kadaluarsa</p>
                    <div style="font-size: 0.9em; color:#34495e; display:grid; grid-template-columns: 1fr 1fr 1fr; gap:5px; text-align:center;">
                        <div style="background:#f8f9fa; padding:5px 2px; border-radius:4px;">Kls 7<br><b style="font-size:1.3em; color:#7f8c8d;">${expiredTokens['7']}</b></div>
                        <div style="background:#f8f9fa; padding:5px 2px; border-radius:4px;">Kls 8<br><b style="font-size:1.3em; color:#7f8c8d;">${expiredTokens['8']}</b></div>
                        <div style="background:#f8f9fa; padding:5px 2px; border-radius:4px;">Kls 9<br><b style="font-size:1.3em; color:#7f8c8d;">${expiredTokens['9']}</b></div>
                    </div>
                </div>
            </div>

            <div class="highlight-card" style="align-items: stretch; cursor: pointer;" onclick="showSection('studentSection')" title="Buka Menu Peserta">
                <span class="icon" style="background-color: #3498db;"><i class="fas fa-users"></i></span>
                <div class="info" style="width: 100%; display: flex; flex-direction: column; justify-content: center;">
                    <p style="font-weight:bold; margin: 0 0 8px 0; color:#2c3e50; font-size: 1.1em;">Total Peserta</p>
                    <div style="font-size: 0.9em; color:#34495e; display:grid; grid-template-columns: 1fr 1fr 1fr; gap:5px; text-align:center;">
                        <div style="background:#f8f9fa; padding:5px 2px; border-radius:4px;">Kls 7<br><b style="font-size:1.2em; color:#3498db;">${students['7']}</b></div>
                        <div style="background:#f8f9fa; padding:5px 2px; border-radius:4px;">Kls 8<br><b style="font-size:1.2em; color:#3498db;">${students['8']}</b></div>
                        <div style="background:#f8f9fa; padding:5px 2px; border-radius:4px;">Kls 9<br><b style="font-size:1.2em; color:#3498db;">${students['9']}</b></div>
                    </div>
                </div>
            </div>

            <div class="highlight-card" style="align-items: stretch; cursor: pointer;" onclick="showSection('rulesSection')" title="Buka Menu Aturan Global">
                <span class="icon" style="background-color: #f39c12;"><i class="fas fa-cogs"></i></span>
                <div class="info" style="width: 100%; display: flex; flex-direction: column; justify-content: center;">
                    <p style="font-weight:bold; margin: 0 0 8px 0; color:#2c3e50; font-size: 1.1em;">Status Aturan</p>
                    <div style="font-size: 0.85em; color:#34495e; display:grid; grid-template-columns: 1fr 1fr; gap:5px; line-height: 1.2;">
                        <div style="background:#f8f9fa; padding:4px 6px; border-radius:4px; display:flex; justify-content:space-between; align-items:center;"><span>Lokasi:</span> <b style="color:${locColor}; font-size:1.1em;">${locStatus}</b></div>
                        <div style="background:#f8f9fa; padding:4px 6px; border-radius:4px; display:flex; justify-content:space-between; align-items:center;"><span>Durasi Kirim:</span> <b style="color:${durasiColor}; font-size:1.1em;">${durasiStatus}</b></div>
                        <div style="background:#f8f9fa; padding:4px 6px; border-radius:4px; display:flex; justify-content:space-between; align-items:center;"><span>Acak Soal:</span> <b style="color:${soalColor}; font-size:1.1em;">${soalStatus}</b></div>
                        <div style="background:#f8f9fa; padding:4px 6px; border-radius:4px; display:flex; justify-content:space-between; align-items:center;"><span>Acak Pilgan:</span> <b style="color:${pilganColor}; font-size:1.1em;">${pilganStatus}</b></div>
                    </div>
                </div>
            </div>
        `;
    }

    function renderProgressCards() {
        const activeTokens = Array.from(consolidatedTokensMap.values()).filter(t => {
            if (t.isForceActive) return true;
            const endTime = new Date(t.endTime).getTime();
            const startTime = new Date(t.startTime).getTime();
            const now = Date.now();
            return (now >= startTime && now < (endTime + DASHBOARD_DISPLAY_GRACE_MS));
        });

        if(activeTokens.length === 0) {
            progressCardsContainer.innerHTML = '<p>Tidak ada ujian yang sedang aktif.</p>';
            Object.values(countdownIntervals).forEach(clearInterval);
            countdownIntervals = {};
            return;
        }

        const activeKeys = new Set(activeTokens.map(t => t.key));
        const existingCards = progressCardsContainer.querySelectorAll('.progress-card');
        existingCards.forEach(card => {
            const key = card.id.replace('card-', '');
            if (!activeKeys.has(key)) {
                if(countdownIntervals[key]) clearInterval(countdownIntervals[key]);
                delete countdownIntervals[key];
                card.remove();
            }
        });

        activeTokens.forEach(token => {
            const studentsInClass = studentCache.filter(s => getNumericClass(s.class) === getNumericClass(token.kelas));
            let submitted = 0, working = 0;
            studentsInClass.forEach(student => {
                 let isSubmitted = false, isLoggedIn = false;
                 for (const fbKey of token.firebaseKeys) {
                     if (submittedExamsCache[fbKey]?.[padStudentId(student.id)]?.isSubmitted) { isSubmitted = true; break; }
                     if(tokenAccessStatus[fbKey]?.[padStudentId(student.id)]?.isLoggedIn) { isLoggedIn = true; }
                 }
                 if(isSubmitted) submitted++;
                 else if (isLoggedIn) working++;
            });

            const bodyContent = `
                ${createProgressBar('Submit', submitted, studentsInClass.length, '#27ae60')}
                ${createProgressBar('Mengerjakan', working, studentsInClass.length, '#f39c12')}
                ${createProgressBar('Belum Login', studentsInClass.length - submitted - working, studentsInClass.length, '#bdc3c7')}
            `;

            let card = document.getElementById(`card-${token.key}`);

            if (!card) {
                card = document.createElement('div');
                card.className = 'progress-card';
                card.id = `card-${token.key}`;
                card.dataset.forceActive = token.isForceActive;
                card.innerHTML = `
                    <div class="progress-card-header"><h4>${token.subject} - KLS ${token.kelas}</h4><span class="token-code">${token.token}</span></div>
                    <div class="progress-card-body" id="body-${token.key}">
                        ${bodyContent}
                    </div>
                    <div class="progress-card-footer">
                        <div class="status-text" id="status-${token.key}"></div>
                        <button class="text-button light-blue" style="padding:5px 10px;font-size:0.8em;" onclick="navigateToStudentManagement('${getNumericClass(token.kelas)}', '${escape(token.token)}')">Kelola</button>
                    </div>`;
                progressCardsContainer.appendChild(card);
                startCardTimer(token);
            } else {
                const bodyEl = document.getElementById(`body-${token.key}`);
                if(bodyEl) bodyEl.innerHTML = bodyContent;
                if (card.dataset.forceActive !== String(token.isForceActive)) {
                    card.dataset.forceActive = token.isForceActive;
                    startCardTimer(token);
                }
            }
        });
    }

    function startCardTimer(token) {
        const statusEl = document.getElementById(`status-${token.key}`);
        if (!statusEl) return;
        if (countdownIntervals[token.key]) clearInterval(countdownIntervals[token.key]);
        if (token.isForceActive) { statusEl.innerHTML = "<span class='forced'>PAKSA AKTIF</span>"; }
        else {
            const updateTimer = () => {
                const dist = new Date(token.endTime) - new Date();
                if (dist < 0) {
                    clearInterval(countdownIntervals[token.key]);
                    if (Math.abs(dist) < DASHBOARD_DISPLAY_GRACE_MS) { statusEl.innerHTML = "<span class='expired'>WAKTU HABIS (Monitoring)</span>"; }
                    else { statusEl.innerHTML = "<span class='expired'>WAKTU HABIS</span>"; }
                } else { statusEl.innerHTML = `<span class="countdown">${formatSecondsToHMS(Math.floor(dist/1000))}</span>`; }
            };
            updateTimer();
            countdownIntervals[token.key] = setInterval(updateTimer, 1000);
        }
    }

    function createProgressBar(label, value, total, color) { const p = total > 0 ? (value / total) * 100 : 0; return `<div class="progress-item"><div class="progress-text-info"><span>${label}</span><span>${value}/${total} (${Math.round(p)}%)</span></div><div class="progress-bar-container"><div class="progress-bar-fill" style="width:${p}%;background-color:${color};">${p > 15 ? `${Math.round(p)}%` : ''}</div></div></div>`; }

    window.navigateToStudentManagement = (kelasRaw, tokenString) => {
        const kelas = String(kelasRaw);
        const specificToken = tokenString ? unescape(tokenString) : null;
        const token = Array.from(consolidatedTokensMap.values()).find(t => {
            const isTargetClass = getNumericClass(t.kelas) === kelas;
            if (!isTargetClass) return false;
            if (specificToken) { return t.token === specificToken; }
            if (t.isForceActive) return true;
            const endTime = new Date(t.endTime).getTime();
            const now = Date.now();
            return (t.isActive || (now >= new Date(t.startTime).getTime() && now < (endTime + DASHBOARD_DISPLAY_GRACE_MS)));
        });

        const newValue = token ? `${token.token}_${token.kelas}` : 'DEFAULT';
        lastSelectedTokens[kelas] = newValue;
        localStorage.setItem('lastSelectedTokens', JSON.stringify(lastSelectedTokens));
        const dropdown = document.getElementById(`grade${kelas}TokenSelect`);
        if (dropdown) { dropdown.value = newValue; const option = dropdown.querySelector(`option[value="${newValue}"]`); if (option) option.selected = true; }
        showSection('studentStatusSection');
    }

    window.performBackup = async () => {
        showNotification('Mempersiapkan data backup dari semua server...');
        loadingOverlay.style.display = 'flex';
        try {
            const [snapAturan, snap7, snap8, snap9] = await Promise.all([
                get(ref(dbAturan)),
                get(ref(db7)),
                get(ref(db8)),
                get(ref(db9))
            ]);

            const fullBackup = {
                backupInfo: { createdAt: new Date().toISOString(), version: '3.0', type: 'multi-db' },
                data: {
                    'DB_ATURAN': snapAturan.val() || {},
                    'DB_7': snap7.val() || {},
                    'DB_8': snap8.val() || {},
                    'DB_9': snap9.val() || {}
                }
            };

            const blob = new Blob([JSON.stringify(fullBackup, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `backup-multi-server-smpn2pjg-${new Date().toISOString().slice(0,10)}.json`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
            showNotification('Unduhan backup telah dimulai.');
        } catch (error) { console.error("Backup failed:", error); showNotification('Gagal membuat backup: ' + error.message, true); } finally { loadingOverlay.style.display = 'none'; }
    };

    window.openRestorePasswordModal = () => document.getElementById('restorePasswordModal').style.display = 'flex';
    window.closeRestorePasswordModal = () => document.getElementById('restorePasswordModal').style.display = 'none';
    window.checkRestoreAdminPassword = async () => {
        const password = document.getElementById('restoreAdminPassword').value;
        await reauthenticateAndExecute(password, 'restoreAdminPasswordError', () => {
             closeRestorePasswordModal();
             document.getElementById('restoreModal').style.display = 'flex';
        });
    };
    window.closeRestoreModal = () => document.getElementById('restoreModal').style.display = 'none';
    window.confirmRestoreInternal = () => { openGenericConfirmModal('Konfirmasi Pemulihan', 'Yakin ingin memulihkan data? Ini akan MENIMPA SEMUA DATA.', async () => {
        const file = document.getElementById('backupFileInput').files[0];
        if (!file) { document.getElementById('restoreFileError').innerText = "Silakan pilih file backup."; return; }
        loadingOverlay.style.display = 'flex';
        const reader = new FileReader();
        reader.onload = async (e) => {
            try {
                const backupData = JSON.parse(e.target.result);
                let promises = [];
                if (backupData.data && backupData.data['DB_ATURAN']) {
                    promises.push(set(ref(dbAturan), backupData.data['DB_ATURAN']));
                    promises.push(set(ref(db7), backupData.data['DB_7']));
                    promises.push(set(ref(db8), backupData.data['DB_8']));
                    promises.push(set(ref(db9), backupData.data['DB_9']));
                } else {
                     promises.push(set(ref(dbAturan), backupData.data || backupData));
                }

                await Promise.all(promises);
                showNotification('Data berhasil dipulihkan! Halaman akan dimuat ulang.');
                setTimeout(() => location.reload(), 2000);
            } catch (error) { document.getElementById('restoreFileError').innerText = "Gagal memulihkan: " + error.message; } finally { loadingOverlay.style.display = 'none'; }
        };
        reader.readAsText(file);
     });
    };

    function loadLastSelectedTokens() {
        try {
            lastSelectedTokens = JSON.parse(localStorage.getItem('lastSelectedTokens')) || { '7': 'DEFAULT', '8': 'DEFAULT', '9': 'DEFAULT' };
        } catch (e) {
            lastSelectedTokens = { '7': 'DEFAULT', '8': 'DEFAULT', '9': 'DEFAULT' };
        }
        return Promise.resolve();
    }

    function loadBankSoal() {

        return Promise.resolve();
    }

    window.openGenericConfirmModal = (title, message, onConfirm) => { document.getElementById('genericConfirmTitle').innerText = title; document.getElementById('genericConfirmMessage').innerText = message; currentConfirmAction = onConfirm; document.getElementById('genericConfirmModal').style.display = 'flex'; };
    window.closeGenericConfirmModal = () => { document.getElementById('genericConfirmModal').style.display = 'none'; currentConfirmAction = null; };
    window.handleGenericConfirm = () => { if (currentConfirmAction) currentConfirmAction(); closeGenericConfirmModal(); };

    window.openAddStudentModal = () => { document.getElementById('addStudentForm').reset(); document.getElementById('addStudentModal').style.display = 'flex'; };
    window.closeAddStudentModal = () => document.getElementById('addStudentModal').style.display = 'none';
    window.closeDeleteModal = () => document.getElementById('deleteModal').style.display = 'none';
    window.closeForceActiveModal = () => document.getElementById('forceActiveModal').style.display = 'none';
    window.closeForceInactiveModal = () => document.getElementById('forceInactiveModal').style.display = 'none';
    window.closeAccessDetailModal = () => document.getElementById('accessDetailModal').style.display = 'none';
    window.closeEditStudentModal = () => { document.getElementById('editStudentModal').style.display = 'none'; currentStudentKey = null; };
    window.closeDeleteStudentConfirmModal = () => { document.getElementById('deleteStudentConfirmModal').style.display = 'none'; deleteStudentKey = null; };
    window.openImportStudentModal = () => { document.getElementById('importStudentModal').style.display = 'flex'; document.getElementById('csvFileInput').value = ''; document.getElementById('importFileError').innerText = 'Pilih file CSV.'; };
    window.closeImportStudentModal = () => document.getElementById('importStudentModal').style.display = 'none';
    window.closeImportResultModal = () => document.getElementById('importResultModal').style.display = 'none';
    window.promptLogout = () => document.getElementById('logoutConfirmModal').style.display = 'flex';
    window.closeLogoutModal = () => document.getElementById('logoutConfirmModal').style.display = 'none';
    window.confirmLogout = () => {
        sidebar.style.display = 'none';
        signOut(authAturan); signOut(auth7); signOut(auth8); signOut(auth9);
        localStorage.removeItem('adminLoginTime');
        localStorage.clear();
        location.reload();
    };
    window.closeResetStudentModal = () => { document.getElementById('resetStudentModal').style.display = 'none'; studentKeyForAction = null; };
    window.closeSubmitAnswerModal = () => { document.getElementById('submitAnswerModal').style.display = 'none'; studentKeyForAction = null; };
    window.closeDeleteAnswerModal = () => { document.getElementById('deleteAnswerModal').style.display = 'none'; studentKeyForAction = null; };
    window.closePrintCardModal = () => {
        document.getElementById('printCardModal').style.display = 'none';
        const frame = document.getElementById('printCardFrame');
        if (frame) frame.src = 'about:blank';
    };
    window.addEventListener('message', (e) => {
        if (e.origin === window.location.origin && e.data && e.data.type === 'kartu-close') window.closePrintCardModal();
    });
    window.openPrintCardModal = () => { loadAndSetPrintCardUrl(); document.getElementById('printCardModal').style.display = 'flex'; };

    window.openCopyPrintModal = (tableId, modalTitle) => {
        currentTableIdToCopy = tableId;
        document.getElementById('copyPrintModalTitle').innerText = modalTitle;
        const genericOptions = document.getElementById('genericExportOptions');
        const scoreOptions = document.getElementById('scoreExportOptions');
        const tokenOptions = document.getElementById('tokenExportOptions');
        genericOptions.style.display = 'none'; scoreOptions.style.display = 'none'; tokenOptions.style.display = 'none';
        if (tableId === 'scoreTable') { scoreOptions.style.display = 'flex'; } else if (tableId === 'tokenTable') { tokenOptions.style.display = 'flex'; } else { genericOptions.style.display = 'block'; }
        document.getElementById('copyPrintModal').style.display = 'flex';
    };
    window.closeCopyPrintModal = () => { document.getElementById('copyPrintModal').style.display = 'none'; };

    window.copyTableToClipboard = () => {
        let textToCopy = '';
        if (currentTableIdToCopy === 'tokenTable') {
            const header = `NO\tMAPEL\tKELAS\tUJIAN/T.A.\tTOKEN\tDIBUKA\tDITUTUP\tDURASI\n`;
            let body = '';
            let consolidatedTokens = Array.from(consolidatedTokensMap.values()).sort((a, b) => {
                const timeA = new Date(a.startTime).getTime();
                const timeB = new Date(b.startTime).getTime();
                if (timeA !== timeB) return timeA - timeB;
                const subjectDiff = a.subject.localeCompare(b.subject);
                if (subjectDiff !== 0) return subjectDiff;
                const classA = parseInt(String(a.kelas).match(/\d+/)?.[0] || '0', 10);
                const classB = parseInt(String(b.kelas).match(/\d+/)?.[0] || '0', 10);
                return classA - classB;
            });
            consolidatedTokens.forEach((data, index) => {
                const ujianTaText = `${data.ujianName || '-'} (${data.tahunAjaran || '-'})`;
                body += `${index + 1}\t${data.subject}\t${data.kelas}\t${ujianTaText}\t${data.token}\t${formatDisplayTime(data.startTime)}\t${formatDisplayTime(data.endTime)}\t${data.durationMinutes} menit\n`;
            });
            textToCopy = header + body;
        } else if (currentTableIdToCopy === 'scoreTable') {
            let studentsForCopy = filteredScores;
            let relevantTokens = tokenCache.filter(t => getNumericClass(t.kelas) === window.currentScoreGradeFilter);

            relevantTokens.sort((a, b) => {
                if (a.tahunAjaran !== b.tahunAjaran) return (b.tahunAjaran || '').localeCompare(a.tahunAjaran || '');
                if (a.ujianName !== b.ujianName) return (a.ujianName || '').localeCompare(b.ujianName || '');
                return (a.subject || '').localeCompare(b.subject || '');
            });

            const uniqueColsMap = new Map();
            relevantTokens.forEach(t => {
                const colId = `${t.tahunAjaran}_${t.ujianName}_${t.subject}`;
                if (!uniqueColsMap.has(colId)) {
                    uniqueColsMap.set(colId, { id: colId, ta: t.tahunAjaran, ujian: t.ujianName, mapel: t.subject });
                }
            });
            const examColumns = Array.from(uniqueColsMap.values());

            let header = `NO\tNAMA SISWA\tKELAS${examColumns.map(col => `\t${generateSmartAbbreviation(col.mapel)} (${col.ujian})`).join('')}\n`;
            let body = '';
            studentsForCopy.forEach((student, index) => {
                let rowData = `${index + 1}\t${student.name}\t${student.class}`;
                examColumns.forEach(col => {
                    let score = '-';
                    const tokenInfo = Array.from(consolidatedTokensMap.values()).find(t =>
                        t.tahunAjaran === col.ta &&
                        t.ujianName === col.ujian &&
                        t.subject === col.mapel &&
                        getNumericClass(t.kelas) === getNumericClass(student.class)
                    );
                    if(tokenInfo){
                        for(const fbKey of Array.from(tokenInfo.firebaseKeys)){
                             const studentIdPadded = padStudentId(student.id);
                             if(submittedExamsCache[fbKey]?.[studentIdPadded]?.isSubmitted) {
                                 const submitData = submittedExamsCache[fbKey][studentIdPadded];
                                 if (submitData.nilai !== undefined) {

                                     score = submitData.nilai;
                                 } else {

                                     const answerData = studentAnswersCache[fbKey]?.[studentIdPadded];
                                     const numericClass = getNumericClass(tokenInfo.kelas);
                                     const bankSoalArray = bsBankSoalCache[numericClass] || [];
                                     const targetTa = tokenInfo.tahunAjaran.replace(/\//g, '-');
                                     const bankSoalData = bankSoalArray.find(b => b.tahunAjaran === targetTa && b.ujian === tokenInfo.ujianName && b.mapel === tokenInfo.subject);
                                     let kunjab = bankSoalData?.kunjab;

                                     if (answerData && kunjab) {
                                         score = calculateScore(answerData.answers, kunjab);
                                     } else {
                                         score = 'Tersimpan';
                                     }
                                 }
                                 break;
                             }
                        }
                    }
                    rowData += `\t${score}`;
                });
                body += rowData + '\n';
            });
            textToCopy = header + body;
        } else {
            const table = document.getElementById(currentTableIdToCopy);
            if (!table) return showNotification('Tabel tidak ditemukan.', true);
            textToCopy = Array.from(table.querySelectorAll('tr')).map(row =>
                Array.from(row.querySelectorAll('th, td')).map(cell => cell.innerText.trim()).join('\t')
            ).join('\n');
        }

        const textArea = document.createElement("textarea");
        textArea.value = textToCopy;
        textArea.style.position = "fixed";
        textArea.style.left = "-9999px";
        textArea.style.top = "0";
        document.body.appendChild(textArea);
        textArea.focus();
        textArea.select();
        try { const successful = document.execCommand('copy'); if(successful) { showNotification('Tabel berhasil disalin.'); } else { showNotification('Gagal menyalin tabel (Browser memblokir).', true); } } catch (err) { console.error('Copy gagal', err); showNotification('Gagal menyalin tabel.', true); }
        document.body.removeChild(textArea);
        closeCopyPrintModal();
    };

    function generateSmartAbbreviation(subjectName) {
        if (!subjectName) return '-';
        const words = subjectName.trim().split(/\s+/);
        if (words.length === 1) { return words[0]; }
        else if (words.length === 2) { return `${words[0][0]}. ${words[1]}`; }
        else {
            let result = "";
            for(let i = 0; i < words.length - 1; i++) { result += `${words[i][0]}. `; }
            result += words[words.length - 1];
            return result;
        }
    }

    function renderScoreTable(page = 1) {
        currentPageScore = page;
        localStorage.setItem('currentPageScore', currentPageScore);

        if (window.currentScoreGradeFilter === 'ALL') return resetScoreTable();

        document.getElementById('scorePrintBtn').style.display = 'inline-block';
        scoreTableMessage.style.display = 'none';
        document.getElementById('scoreTable').style.display = 'table';

        let studentsForGrade = studentCache.filter(s => getNumericClass(s.class) === window.currentScoreGradeFilter);
        const searchName = document.getElementById('scoreSearchName').value.trim().toUpperCase();
        if (searchName) studentsForGrade = studentsForGrade.filter(s => s.name.toUpperCase().includes(searchName));
        const searchClass = document.getElementById('scoreSearchClass').value.trim().toUpperCase();
        if (searchClass) studentsForGrade = studentsForGrade.filter(s => s.class.toUpperCase().includes(searchClass));

        filteredScores = studentsForGrade.sort((a,b) => a.class.localeCompare(b.class) || a.name.localeCompare(b.name));
        let relevantTokens = tokenCache.filter(t => getNumericClass(t.kelas) === window.currentScoreGradeFilter);

        relevantTokens.sort((a, b) => {
            if (a.tahunAjaran !== b.tahunAjaran) return (b.tahunAjaran || '').localeCompare(a.tahunAjaran || '');
            if (a.ujianName !== b.ujianName) return (a.ujianName || '').localeCompare(b.ujianName || '');
            return (a.subject || '').localeCompare(b.subject || '');
        });

        const uniqueColsMap = new Map();
        relevantTokens.forEach(t => {
            const colId = `${t.tahunAjaran}_${t.ujianName}_${t.subject}`;
            if (!uniqueColsMap.has(colId)) {
                uniqueColsMap.set(colId, { id: colId, ta: t.tahunAjaran, ujian: t.ujianName, mapel: t.subject });
            }
        });
        const examColumns = Array.from(uniqueColsMap.values());

        scoreTableHeader.innerHTML = `<tr><th>NO</th><th>NAMA SISWA</th><th>KELAS</th>${examColumns.map(col => `<th class="vertical-header" title="${escapeHtml(col.mapel)} - ${escapeHtml(col.ujian)} (${escapeHtml(col.ta)})"><div class="v-text">${escapeHtml(generateSmartAbbreviation(col.mapel))} <span style="font-weight:normal; font-size:0.9em;">(${escapeHtml(col.ujian)})</span></div></th>`).join('')}</tr>`;

        const scoresForPage = filteredScores.slice((page - 1) * selectedItemsPerPage, page * selectedItemsPerPage);
        scoreTableBody.innerHTML = '';
        scoresForPage.forEach((student, index) => {
            const row = document.createElement('tr');
            let rowContent = `<td>${(page - 1) * selectedItemsPerPage + index + 1}</td><td>${escapeHtml(student.name)}</td><td>${escapeHtml(student.class)}</td>`;
            examColumns.forEach(col => {
                let score = '-';
                let isExpired = false;
                const tokenInfo = Array.from(consolidatedTokensMap.values()).find(t =>
                    t.tahunAjaran === col.ta &&
                    t.ujianName === col.ujian &&
                    t.subject === col.mapel &&
                    getNumericClass(t.kelas) === getNumericClass(student.class)
                );
                if (tokenInfo) {
                    if (new Date() > new Date(tokenInfo.endTime)) { isExpired = true; }
                    for(const fbKey of Array.from(tokenInfo.firebaseKeys)) {
                        const studentIdPadded = padStudentId(student.id);
                        if(submittedExamsCache[fbKey]?.[studentIdPadded]?.isSubmitted) {
                            const submitData = submittedExamsCache[fbKey][studentIdPadded];

                            if (submitData.nilai !== undefined) {

                                score = submitData.nilai;
                            } else {

                                const answerData = studentAnswersCache[fbKey]?.[studentIdPadded];
                                const numericClass = getNumericClass(tokenInfo.kelas);

                                const bankSoalArray = bsBankSoalCache[numericClass] || [];
                                const targetTa = tokenInfo.tahunAjaran.replace(/\//g, '-');
                                const bankSoalData = bankSoalArray.find(b => b.tahunAjaran === targetTa && b.ujian === tokenInfo.ujianName && b.mapel === tokenInfo.subject);

                                let kunjab = bankSoalData?.kunjab;

                                if (answerData && kunjab) {
                                    score = calculateScore(answerData.answers, kunjab);
                                } else {
                                    score = 'Tersimpan';
                                }
                            }
                            break;
                        }
                    }
                }
                let cellStyle = '';
                if (score === '-' && isExpired) { cellStyle = 'style="background-color: #fadbd8; color: #c0392b; font-weight: bold;" title="Ujian telah berakhir namun nilai kosong"'; }
                rowContent += `<td ${cellStyle}>${score}</td>`;
            });
            row.innerHTML = rowContent;
            scoreTableBody.appendChild(row);
        });
        renderPaginationControls(scorePaginationDiv, page, Math.ceil(filteredScores.length / selectedItemsPerPage), 'renderScoreTable');
    }

    function calculateScore(studentAnswersInput, answerKeyString) {
        if (!answerKeyString || !studentAnswersInput) return 0;
        try {

            const matches = answerKeyString.match(/\[.*?\]|[^,]+/g) || [];
            const correctAnswers = matches.map(m => m.replace(/\[|\]/g, ''));

            let studentAnswers;
            if (typeof studentAnswersInput === 'string') {
                studentAnswers = JSON.parse(studentAnswersInput);
            } else {
                studentAnswers = studentAnswersInput;
            }

            if (!Array.isArray(studentAnswers)) return 0;

            let correctCount = 0;
            const loopLimit = Math.min(correctAnswers.length, studentAnswers.length);
            for (let i = 0; i < loopLimit; i++) {

                if (studentAnswers[i] && studentAnswers[i].trim().toUpperCase() === correctAnswers[i].trim().toUpperCase()) {
                    correctCount++;
                }
            }
            return parseFloat(((correctCount / correctAnswers.length) * 100).toFixed(2)) || 0;
        } catch (e) { return 0; }
    }

    function resetScoreTable() {
        scoreTableHeader.innerHTML = '';
        scoreTableBody.innerHTML = '';
        scorePaginationDiv.innerHTML = '';
        scoreTableMessage.style.display = 'block';
        document.getElementById('scoreTable').style.display = 'none';
        document.getElementById('scorePrintBtn').style.display = 'none';
    }

    function updateTime() {
      const display = new Date().toLocaleString('id-ID', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).replace(/\./g, ':');
      document.getElementById("currentTime").innerText = display;
      const adminTimeEl = document.getElementById("adminDateTime");
      if(adminTimeEl) adminTimeEl.innerText = display;
    }
    setInterval(updateTime, 1000);
    updateTime();

    const autoSubmitInProgress = new Set();

    setInterval(updateStuckBadge, 5000);

    setInterval(() => {
        const timerElements = document.querySelectorAll('.live-student-timer');
        const now = Date.now();

        timerElements.forEach(el => {
            const endTime = parseInt(el.getAttribute('data-endtime'), 10);
            const studentId = el.getAttribute('data-student-id');
            const sClass = el.getAttribute('data-class');
            const tokenKey = el.getAttribute('data-token-key');

            const remainingMs = endTime - now;

            if (remainingMs <= 0) {
                el.innerText = '00:00:00';
                el.style.color = '#e74c3c';
                el.classList.remove('live-student-timer');

                const trackingKey = `${tokenKey}_${studentId}`;

                if (!autoSubmitInProgress.has(trackingKey)) {
                    autoSubmitInProgress.add(trackingKey);
                    executeAutoSubmitSiswa(studentId, sClass, tokenKey, trackingKey);
                }
            } else {

                el.innerText = formatSecondsToHMS(Math.floor(remainingMs / 1000));

                if (remainingMs <= 300000) {
                    el.style.color = '#e74c3c';
                }
            }
        });

        if (document.getElementById('studentStatusSection').style.display === 'block') {
            let shouldRefresh = false;
            if (window.filteredStudentsStatus) {
                for (let i = 0; i < window.filteredStudentsStatus.length; i++) {
                    let s = window.filteredStudentsStatus[i];
                    if (s._computedStatus === 'Sedang mengerjakan' && s._lastAccessTimestamp > 0) {
                        let currentPingGap = 0;
                        const trackingKey = `${s._activeFbKey}_${padStudentId(s.id)}`;
                        const localTracker = localHeartbeatTracker[trackingKey];

                        if (localTracker) {
                            currentPingGap = now - localTracker.localTimeReceived;
                        } else {
                            currentPingGap = now - s._lastAccessTimestamp;
                        }

                        if (currentPingGap > 60000) {
                            shouldRefresh = true;
                            break;
                        }

                        if (!s._isStuck && computeStuckThresholdMinutes(s._computedStatus, s._jumlahDijawab, s._totalSoal, s._examStartTime, s._lastAnswerSaveTimestamp)) {
                            shouldRefresh = true;
                            break;
                        }
                    }
                }
            }
            if (shouldRefresh) {
                renderStudentStatusTable(currentPageStatus);
            }
        }
    }, 1000);

    async function executeAutoSubmitSiswa(studentId, sClass, fbKeyToSubmit, trackingKey) {
        const studentGrade = getNumericClass(sClass);
        const targetDb = getDbForGrade(studentGrade);
        const studentIdPadded = padStudentId(studentId);

        const updates = {};
        updates[`submitted_exams/${fbKeyToSubmit}/${studentIdPadded}`] = { isSubmitted: true, timestamp: Date.now() };
        updates[`exam_access_status/${fbKeyToSubmit}/${studentIdPadded}/isLoggedIn`] = false;

        try {
            await update(ref(targetDb), updates);

            showNotification(`Waktu habis! Jawaban siswa ID ${studentId} otomatis dikirim.`, false);

        } catch (error) {
            console.error(`Gagal auto-submit siswa ${studentId}:`, error);
        } finally {

            setTimeout(() => { autoSubmitInProgress.delete(trackingKey); }, 5000);
        }
    }

    setInterval(() => {
        if (authAturan.currentUser && isLocationEnabledAdmin) loadSetlokasiSettings();
        periksaAndUpdateStatusToken();
    }, 10 * 1000);