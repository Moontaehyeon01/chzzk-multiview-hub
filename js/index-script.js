// ─── 💡 계정별 독립된 스토리지 키 생성 엔진 ───
// 접근 토큰은 로그인할 때마다 바뀌므로, 바뀌지 않는 네이버 회원 고유 ID 로 키를 만듭니다.
function getStorageKey() {
    const isLoggedIn = localStorage.getItem("isNaverLoggedIn");
    const naverUserId = localStorage.getItem("naver_user_id");

    if (isLoggedIn === "true" && naverUserId) {
        const userKey = naverUserId.replace(/[^a-zA-Z0-9_-]/g, "");
        return `chzzk_streamers_${userKey}`;
    }
    return 'chzzk_streamers_guest';
}

// ─── 🛡️ API 에서 받은 글자를 HTML 로 넣기 전에 특수문자를 바꿔 둡니다 ───
// 방송 제목 · 채널 소개는 스트리머가 직접 쓰는 글이라, 그대로 innerHTML 에 넣으면 스크립트가 실행될 수 있습니다.
function escapeHtml(value) {
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

const CHANNEL_ID_PATTERN = /^[0-9a-f]{32}$/i;

let streamerList = [];

function loadStreamerList() {
    const key = getStorageKey();
    streamerList = JSON.parse(localStorage.getItem(key)) || [];

    if (!localStorage.getItem(key)) {
        localStorage.setItem(key, JSON.stringify([]));
    }
}

const REFRESH_INTERVAL = 30;
let timeLeft = REFRESH_INTERVAL;
let timerInterval = null;
let clockInterval = null;

// ─── 🔄 돔 로드 완료 시 구동 인터페이스 ───
window.onload = async function () {
    await parseNaverToken();
    await ensureNaverUserId();
    loadStreamerList();
    renderAuthArea();
    renderDashboard();
    startTimer();
    startLiveClock();
};

// ─── 🔑 네이버 ID 로그인 / 로그아웃 인증 통합 엔진 ───
function loginWithNaver() {
    const clientId = "j3tH6p6wtV4x1UQsiygr";
    // 지금 열려 있는 주소 기준으로 index.html 로 돌아오게 합니다 (예: http://localhost:3000/index.html).
    // 이 주소는 네이버 개발자 센터의 Callback URL 에 등록되어 있어야 합니다.
    const redirectUri = encodeURIComponent(new URL("index.html", window.location.href).href);
    const state = Math.random().toString(36).slice(2, 11);

    const naverAuthUrl = `https://nid.naver.com/oauth2.0/authorize?response_type=token&client_id=${clientId}&redirect_uri=${redirectUri}&state=${state}`;
    window.location.href = naverAuthUrl;
}

async function parseNaverToken() {
    const hash = window.location.hash;
    if (hash && hash.includes("access_token")) {
        const params = new URLSearchParams(hash.replace("#", "?"));
        const token = params.get("access_token");
        window.history.replaceState({}, document.title, window.location.pathname);

        if (token) {
            const userId = await fetchNaverUserId(token);
            if (userId) {
                localStorage.setItem("isNaverLoggedIn", "true");
                localStorage.setItem("naver_token", token);
                localStorage.setItem("naver_user_id", userId);
            } else {
                alert("네이버 회원 정보를 불러오지 못해 로그인하지 못했습니다. 서버가 켜져 있는지 확인하세요.");
            }
        }
    }
}

// 서버 프록시를 거쳐 네이버 회원 고유 ID 를 받아 옵니다.
async function fetchNaverUserId(token) {
    try {
        const response = await fetch("http://localhost:3000/api/naver/me", {
            headers: { Authorization: `Bearer ${token}` }
        });
        if (!response.ok) return null;
        const data = await response.json();
        return data.id || null;
    } catch (error) {
        console.error("네이버 회원 정보 조회 실패:", error);
        return null;
    }
}

// 이번 수정 전에 로그인해 둔 경우처럼 회원 ID 가 없으면 저장된 토큰으로 한 번 더 받아 옵니다.
async function ensureNaverUserId() {
    if (localStorage.getItem("isNaverLoggedIn") !== "true" || localStorage.getItem("naver_user_id")) return;

    const token = localStorage.getItem("naver_token");
    const userId = token ? await fetchNaverUserId(token) : null;
    if (userId) {
        localStorage.setItem("naver_user_id", userId);
    } else {
        // 토큰이 만료되었으면 로그아웃 상태로 돌립니다.
        localStorage.removeItem("isNaverLoggedIn");
        localStorage.removeItem("naver_token");
    }
}

function renderAuthArea() {
    const isLoggedIn = localStorage.getItem("isNaverLoggedIn");
    const authArea = document.getElementById('auth-area');
    if (!authArea) return;

    if (isLoggedIn === "true") {
        authArea.innerHTML = `
            <div style="display: inline-flex; align-items: center; gap: 15px;">
                <span style="color: #00ffa3; font-size: 13px; font-weight: bold;">🟢 네이버 로그인 연동됨</span>
                <button onclick="logoutNaver()" style="background: #ff4b4b; color: white; border: none; padding: 6px 12px; border-radius: 6px; cursor: pointer; font-weight: bold; font-size: 12px;">연동 해제</button>
            </div>
        `;
    } else {
        authArea.innerHTML = `
            <button onclick="loginWithNaver()" style="background-color: #03C75A; color: white; border: none; padding: 8px 16px; border-radius: 6px; font-weight: bold; cursor: pointer; display: flex; align-items: center; gap: 6px; font-size: 13px;">
                <span style="font-weight: 900;">N</span> 네이버 아이디로 로그인
            </button>
        `;
    }
}

function logoutNaver() {
    localStorage.removeItem("isNaverLoggedIn");
    localStorage.removeItem("naver_token");
    localStorage.removeItem("naver_user_id");
    streamerList = [];

    const logoutWindow = window.open(
        "https://nid.naver.com/nidlogin.logout",
        "naver_logout_hidden",
        "width=10,height=10,left=9999,top=9999,resizable=no,scrollbars=no,status=no"
    );

    if (logoutWindow) {
        setTimeout(() => {
            logoutWindow.close();
            location.reload();
        }, 200);
    } else {
        location.reload();
    }
}

function clickNavMenu(menuName) {
    if (menuName === '팔로우') {
        window.location.href = "index.html";
    } else if (menuName === '멀티뷰') {
        window.location.href = "multiview.html";
    }
}

function startTimer() {
    if (timerInterval) clearInterval(timerInterval);
    timeLeft = REFRESH_INTERVAL;
    document.getElementById('countdown-text').innerText = timeLeft;

    timerInterval = setInterval(() => {
        timeLeft--;
        document.getElementById('countdown-text').innerText = timeLeft;

        if (timeLeft <= 0) {
            timeLeft = REFRESH_INTERVAL;
            renderDashboard();
        }
    }, 1000);
}

function startLiveClock() {
    if (clockInterval) clearInterval(clockInterval);
    clockInterval = setInterval(() => {
        const liveBadges = document.querySelectorAll('.status-badge.live');
        liveBadges.forEach(badge => {
            const openDateStr = badge.getAttribute('data-opendate');
            if (openDateStr) {
                badge.innerText = `● 방송중 (${calculateLiveDuration(openDateStr)})`;
            }
        });
    }, 1000);
}

function calculateLiveDuration(openDateStr) {
    if (!openDateStr) return "00:00:00";
    const openDate = new Date(openDateStr.replace(/-/g, '/'));
    const now = new Date();

    let diffSeconds = Math.floor((now - openDate) / 1000);
    if (diffSeconds < 0) diffSeconds = 0;

    const hours = String(Math.floor(diffSeconds / 3600)).padStart(2, '0');
    const minutes = String(Math.floor((diffSeconds % 3600) / 60)).padStart(2, '0');
    const seconds = String(diffSeconds % 60).padStart(2, '0');

    return `${hours}:${minutes}:${seconds}`;
}

function closeModal() {
    document.getElementById('search-modal').classList.remove('show');
}

const GLOBAL_DEFAULT_AVATAR = "https://img.icons8.com/windows/512/00ffa3/user-male-circle.png";

async function addStreamer() {
    const input = document.getElementById('channel-id-input');
    const inputValue = input.value.trim();

    if (!inputValue) {
        alert('스트리머 이름이나 채널 ID를 입력하세요.');
        return;
    }

    if (CHANNEL_ID_PATTERN.test(inputValue)) {
        executeRegistration(inputValue);
        input.value = "";
        return;
    }

    try {
        const response = await fetch(`http://localhost:3000/api/chzzk-search?keyword=${encodeURIComponent(inputValue)}`);
        if (!response.ok) throw new Error("검색 연동 에러");

        const searchData = await response.json();
        const foundChannels = searchData.content?.data;

        if (!foundChannels || foundChannels.length === 0) {
            alert(`'${inputValue}' 스트리머를 찾을 수 없습니다.\n치지직에 등록된 정확한 활동명을 적어주세요.`);
            return;
        }

        const resultsContainer = document.getElementById('modal-search-results');
        resultsContainer.innerHTML = "";

        foundChannels.forEach(item => {
            const ch = item.channel;
            const chName = ch.channelName;
            const chId = ch.channelId;

            let chImg = ch.channelImageUrl;
            if (!chImg || chImg.includes("default_thumbnail") || chImg === "undefined") {
                chImg = GLOBAL_DEFAULT_AVATAR;
            }

            const chDesc = ch.channelDescription || "등록된 채널 소개가 없습니다.";

            const row = document.createElement('div');
            row.className = "search-result-item";
            row.onclick = function () {
                executeRegistration(chId, chName);
                closeModal();
                input.value = "";
            };

            row.innerHTML = `
                <img class="search-avatar" src="${escapeHtml(chImg)}" alt="avatar" onerror="this.onerror=null; this.src='${GLOBAL_DEFAULT_AVATAR}';">
                <div class="search-info">
                    <div class="search-name">${escapeHtml(chName)}</div>
                    <div class="search-sub">${escapeHtml(chDesc)}</div>
                </div>
                <div class="add-action-text">+ 추가</div>
            `;
            resultsContainer.appendChild(row);
        });

        document.getElementById('search-modal').classList.add('show');

    } catch (error) {
        console.error(error);
        alert("치지직 검색 허브 통신 실패. 백엔드가 구동 중인지 확인하세요.");
    }
}

function executeRegistration(id, name = "") {
    if (streamerList.includes(id)) {
        alert('이미 대시보드에 등록된 스트리머입니다.');
        return;
    }

    streamerList.push(id);
    localStorage.setItem(getStorageKey(), JSON.stringify(streamerList));

    if (name) console.log(`최종 등록 채널: ${name} (${id})`);
    renderDashboard();
    startTimer();
}

function deleteStreamer(event, channelId) {
    event.stopPropagation();
    streamerList = streamerList.filter(id => id !== channelId);
    localStorage.setItem(getStorageKey(), JSON.stringify(streamerList));
    renderDashboard();
    startTimer();
}

// ─── 🔥 [병렬 최적화] 메인 대시보드 렌더링 구역 ───
async function renderDashboard() {
    const grid = document.getElementById('dashboard-grid');
    const cacheBuster = Date.now();

    const totalCount = streamerList.length;
    document.getElementById('total-streamers-count').innerText = `${totalCount}명`;
    document.getElementById('live-streamers-count').innerText = `0명`;

    if (totalCount === 0) {
        grid.innerHTML = `<p style="grid-column: 1/-1; text-align:center; color:#666;">등록된 스트리머가 없습니다.</p>`;
        return;
    }

    // 💡 순차적 await을 피하고 Promise.all을 활용하여 모든 채널 동시 병렬 패치 처리
    const fetchPromises = streamerList.map(async (channelId) => {
        try {
            const response = await fetch(`http://localhost:3000/api/chzzk/${channelId}`);
            if (!response.ok) throw new Error(`서버 오류 (${response.status})`);
            const data = await response.json();
            return { channelId, success: true, data: data.content };
        } catch (error) {
            return { channelId, success: false, error };
        }
    });

    const results = await Promise.all(fetchPromises);
    const tempFragment = document.createDocumentFragment();
    let liveCount = 0;

    results.forEach(({ channelId, success, data }) => {
        if (!success || !data) {
            const errorCard = document.createElement('div');
            errorCard.className = 'streamer-card';
            errorCard.style.padding = '20px';
            errorCard.onclick = () => window.open(`https://chzzk.naver.com/live/${channelId}`, '_blank');
            errorCard.innerHTML = `
                <p style="color:#ff4b4b; margin:0 0 10px 0;">⚠️ 로드 실패</p>
                <small style="color:#777; word-break:break-all;">ID: ${escapeHtml(channelId)}</small>
                <button class="delete-btn" style="margin-top:auto; text-align:right;">삭제</button>
            `;
            errorCard.querySelector('.delete-btn').addEventListener('click', (event) => deleteStreamer(event, channelId));
            tempFragment.appendChild(errorCard);
            return;
        }

        const streamerName = data.channel?.channelName || "알 수 없는 스트리머";
        const isLive = data.status === "OPEN";
        const liveTitle = data.liveTitle || "방송 제목이 없습니다.";
        const viewerCount = data.concurrentUserCount ? data.concurrentUserCount.toLocaleString() : "0";
        const openDate = data.openDate;

        // 아이콘 중복 노출 버그 완벽 수정
        const liveCategory = data.liveCategoryValue
            ? `🕹️ ${data.liveCategoryValue}`
            : (isLive ? "🎮 종합 게임" : "💤 오프라인");

        if (isLive) liveCount++;

        let thumbnailUrl = "";
        if (isLive) {
            thumbnailUrl = data.liveImageUrl ? data.liveImageUrl.replace("{type}", "1080") : GLOBAL_DEFAULT_AVATAR;
            thumbnailUrl += thumbnailUrl.includes('?') ? `&t=${cacheBuster}` : `?t=${cacheBuster}`;
        } else {
            thumbnailUrl = data.channel?.channelImageUrl;
            if (!thumbnailUrl || thumbnailUrl.includes("default_thumbnail") || thumbnailUrl === "undefined") {
                thumbnailUrl = GLOBAL_DEFAULT_AVATAR;
            }
        }

        const card = document.createElement('div');
        card.className = `streamer-card ${isLive ? 'is-live' : ''}`;
        card.onclick = () => window.open(`https://chzzk.naver.com/live/${channelId}`, '_blank');

        card.innerHTML = `
            <div class="thumbnail-box">
                <img src="${escapeHtml(thumbnailUrl)}" alt="thumbnail" onerror="this.onerror=null; this.src='${GLOBAL_DEFAULT_AVATAR}';">
                ${isLive ? `<div class="viewer-tag">🔴 ${viewerCount}명</div>` : `<div class="offline-tag">OFFLINE</div>`}
            </div>
            <div class="card-info">
                <div class="streamer-name">${escapeHtml(streamerName)}</div>
                <div class="stream-title">${isLive ? escapeHtml(liveTitle) : '방송 종료 상태입니다.'}</div>

                <div class="stream-category" style="font-size: 12px; color: #00ffa3; margin-bottom: 8px; font-weight: bold; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">
                    ${escapeHtml(liveCategory)}
                </div>

                <div class="status-footer">
                    <span class="status-badge ${isLive ? 'live' : 'off'}" data-opendate="${escapeHtml(openDate || '')}">
                        ${isLive ? `● 방송중 (${calculateLiveDuration(openDate)})` : '● 오프라인'}
                    </span>
                    <button class="delete-btn">삭제</button>
                </div>
            </div>
        `;
        card.querySelector('.delete-btn').addEventListener('click', (event) => deleteStreamer(event, channelId));
        tempFragment.appendChild(card);
    });

    document.getElementById('live-streamers-count').innerText = `${liveCount}명`;
    grid.innerHTML = "";
    grid.appendChild(tempFragment);
}