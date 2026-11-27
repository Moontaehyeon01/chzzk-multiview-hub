// 접근 토큰은 로그인할 때마다 바뀌므로, 바뀌지 않는 네이버 회원 고유 ID 로 키를 만듭니다 (index-script.js 와 같은 규칙).
function getStorageKey() {
    const isLoggedIn = localStorage.getItem("isNaverLoggedIn");
    const naverUserId = localStorage.getItem("naver_user_id");

    if (isLoggedIn === "true" && naverUserId) {
        const userKey = naverUserId.replace(/[^a-zA-Z0-9_-]/g, "");
        return `chzzk_streamers_${userKey}`;
    }
    return 'chzzk_streamers_guest';
}

// API 에서 받은 글자를 HTML 로 넣기 전에 특수문자를 바꿔 둡니다 (방송 제목 등에 스크립트가 들어와도 실행되지 않게).
function escapeHtml(value) {
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

let streamerList = [];
let activePlayers = {};
let cachedStreamerData = {};

function loadStreamerList() {
    const key = getStorageKey();
    streamerList = JSON.parse(localStorage.getItem(key)) || [];
}

const REFRESH_INTERVAL = 30;
let timeLeft = REFRESH_INTERVAL;
let timerInterval = null;
let clockInterval = null;

window.onload = function () {
    loadStreamerList();
    renderAuthArea();
    initStreamerSelector();
    startTimer();
    startLiveClock();
};

function loginWithNaver() {
    const clientId = "j3tH6p6wtV4x1UQsiygr";
    // 지금 열려 있는 주소 기준으로 index.html 로 돌아오게 합니다 (네이버 개발자 센터 Callback URL 에 등록 필요).
    const redirectUri = encodeURIComponent(new URL("index.html", window.location.href).href);
    const state = Math.random().toString(36).slice(2, 11);
    window.location.href = `https://nid.naver.com/oauth2.0/authorize?response_type=token&client_id=${clientId}&redirect_uri=${redirectUri}&state=${state}`;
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

    const logoutWindow = window.open("https://nid.naver.com/nidlogin.logout", "naver_logout_hidden_multi", "width=10,height=10,left=9999,top=9999");
    if (logoutWindow) {
        setTimeout(() => {
            logoutWindow.close();
            location.reload();
        }, 200);
    } else {
        location.reload();
    }
}

// ─── 🔥 [병렬 최적화] 체크박스 셀렉터 렌더러 ───
async function initStreamerSelector() {
    const group = document.getElementById('checkbox-group');
    group.innerHTML = "";

    if (streamerList.length === 0) {
        group.innerHTML = `<p style="color:#777; margin:0;">메인 화면(팔로우)에서 스트리머를 먼저 등록하세요.</p>`;
        return;
    }

    const fetchPromises = streamerList.map(async (channelId) => {
        try {
            const response = await fetch(`http://localhost:3000/api/chzzk/${channelId}`);
            if (!response.ok) throw new Error();
            const data = await response.json();
            return { channelId, success: true, data: data.content };
        } catch (e) {
            return { channelId, success: false };
        }
    });

    const results = await Promise.all(fetchPromises);
    const tempFragment = document.createDocumentFragment();

    results.forEach(({ channelId, success, data }) => {
        if (!success || !data) return;

        const streamerName = data.channel?.channelName || "알 수 없는 스트리머";
        const isLive = data.status === "OPEN";
        const realLiveNo = data.liveNo || data.liveId || data.liveNumber || "";

        const label = document.createElement('label');
        label.className = "streamer-label";

        if (isLive) {
            label.innerHTML = `
                <input type="checkbox" value="${escapeHtml(realLiveNo)}" data-channel="${escapeHtml(channelId)}">
                <span>🟢 ${escapeHtml(streamerName)}</span>
            `;
            label.querySelector('input').addEventListener('change', (event) => handleStreamSelection(event.target));
        } else {
            label.innerHTML = `
                <input type="checkbox" value="" disabled style="opacity: 0.5;">
                <span style="color: #666; cursor: not-allowed;">⚫ ${escapeHtml(streamerName)} (오프라인)</span>
            `;
        }
        tempFragment.appendChild(label);
    });

    group.appendChild(tempFragment);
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
            updateLiveViewerCounts();
        }
    }, 1000);
}

function startLiveClock() {
    if (clockInterval) clearInterval(clockInterval);
    clockInterval = setInterval(() => {
        const liveBadges = document.querySelectorAll('.live-badge');
        liveBadges.forEach(badge => {
            const openDateStr = badge.getAttribute('data-opendate');
            const viewCount = badge.getAttribute('data-viewcount') || "0";
            if (openDateStr) {
                badge.innerText = `🔴 ${viewCount}명 (${calculateLiveDuration(openDateStr)})`;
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

// ─── 🔥 [병렬 최적화] 시청자 수 주기적 갱신 ───
async function updateLiveViewerCounts() {
    const activeCheckedBoxes = document.querySelectorAll('.checkbox-group input:checked');
    if (activeCheckedBoxes.length === 0) return;

    const updatePromises = Array.from(activeCheckedBoxes).map(async (checkbox) => {
        const channelId = checkbox.getAttribute('data-channel');
        try {
            const response = await fetch(`http://localhost:3000/api/chzzk/${channelId}`);
            if (response.ok) {
                const data = await response.json();
                return { channelId, success: true, info: data.content };
            }
        } catch (e) {
            console.error("개별 시청자수 갱신 실패:", e);
        }
        return { channelId, success: false };
    });

    const results = await Promise.all(updatePromises);

    results.forEach(({ channelId, success, info }) => {
        if (success && info && info.status === "OPEN") {
            const badge = document.getElementById(`badge-${channelId}`);
            if (badge) {
                const newViewerCount = info.concurrentUserCount ? info.concurrentUserCount.toLocaleString() : "0";
                const duration = calculateLiveDuration(info.openDate);

                badge.setAttribute('data-viewcount', newViewerCount);
                badge.setAttribute('data-opendate', info.openDate);
                badge.innerText = `🔴 ${newViewerCount}명 (${duration})`;
            }
        }
    });
}

const GLOBAL_DEFAULT_AVATAR = "https://img.icons8.com/windows/512/00ffa3/user-male-circle.png";

async function handleStreamSelection(checkbox) {
    const channelId = checkbox.getAttribute('data-channel');
    const grid = document.getElementById('video-grid');
    const emptyMsg = document.getElementById('empty-message');
    const currentCheckedCount = document.querySelectorAll('.checkbox-group input:checked').length;

    if (checkbox.checked && currentCheckedCount > 6) {
        alert("⚠️ 과부하 및 렉 방지를 위해 동시 시청은 최대 6명까지만 가능합니다.");
        checkbox.checked = false;
        return;
    }

    document.getElementById('selection-counter').innerText = `선택됨: ${currentCheckedCount} / 6`;
    if (emptyMsg) emptyMsg.remove();

    if (checkbox.checked) {
        try {
            const response = await fetch(`http://localhost:3000/api/chzzk/${channelId}`);
            if (!response.ok) throw new Error();
            const data = await response.json();
            const info = data.content;

            if (info?.status !== "OPEN") {
                alert("해당 방송이 방금 종료되었습니다.");
                checkbox.checked = false;
                document.getElementById('selection-counter').innerText = `선택됨: ${document.querySelectorAll('.checkbox-group input:checked').length} / 6`;
                return;
            }

            // 💡 livePlaybackJson 부재 시의 문법 예외 차단
            if (!info.livePlaybackJson) {
                alert("재생 소스를 불러올 수 없는 상태입니다.");
                checkbox.checked = false;
                return;
            }

            const playbackJson = JSON.parse(info.livePlaybackJson);
            const mediaTracks = playbackJson.media || [];
            let m3u8Url = "";

            const highQualityTrack = mediaTracks.find(track =>
                track.encodingTrackId && (track.encodingTrackId.includes("1080") || track.encodingTrackId === "HD")
            );

            m3u8Url = highQualityTrack ? highQualityTrack.path : mediaTracks[0]?.path;
            if (!m3u8Url) return;

            const streamerName = info.channel?.channelName || "스트리머";
            const viewerCount = info.concurrentUserCount ? info.concurrentUserCount.toLocaleString() : "0";
            const duration = calculateLiveDuration(info.openDate);
            const liveTitle = info.liveTitle || "방송 제목이 없습니다.";
            const liveCategory = info.liveCategoryValue || "🎮 종합 게임";

            let avatarUrl = info.channel?.channelImageUrl;
            if (!avatarUrl || avatarUrl.includes("default_thumbnail") || avatarUrl === "undefined") {
                avatarUrl = GLOBAL_DEFAULT_AVATAR;
            }

            cachedStreamerData[channelId] = {
                url: m3u8Url, name: streamerName, avatar: avatarUrl, title: liveTitle, category: liveCategory
            };

            const card = document.createElement('div');
            card.className = "video-card";
            card.id = `card-${channelId}`;

            card.innerHTML = `
                <div class="player-info-bar" style="display: flex; align-items: center; justify-content: space-between;">
                    <div style="display: flex; align-items: center; gap: 10px; flex-grow: 1; min-width: 0;">
                        <img class="avatar" src="${escapeHtml(avatarUrl)}" alt="profile" style="flex-shrink: 0;" onerror="this.onerror=null; this.src='${GLOBAL_DEFAULT_AVATAR}';">
                        <div style="display: flex; flex-direction: column; min-width: 0; flex-grow: 1; gap: 2px;">
                            <div style="display: flex; align-items: center; gap: 8px;">
                                <div class="name" style="font-size: 14px; font-weight: bold; color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escapeHtml(streamerName)}</div>
                                <span class="cat-badge" style="font-size: 11px; color: #00ffa3; background: rgba(0, 255, 163, 0.1); padding: 1px 5px; border-radius: 4px; border: 1px solid rgba(0, 255, 163, 0.2); white-space: nowrap; flex-shrink: 0;">${escapeHtml(liveCategory)}</span>
                            </div>
                            <div class="stream-title" style="font-size: 11px; color: #aaa; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escapeHtml(liveTitle)}</div>
                        </div>
                    </div>
                    <div class="live-badge" id="badge-${channelId}" data-viewcount="${viewerCount}" data-opendate="${escapeHtml(info.openDate || '')}" style="flex-shrink: 0; margin-left: 10px;">
                        🔴 ${viewerCount}명 (${duration})
                    </div>
                </div>
                <div class="video-wrapper">
                    <video id="video-${channelId}" controls autoplay muted playsinline></video>
                </div>
            `;
            grid.appendChild(card);

            const video = document.getElementById(`video-${channelId}`);

            if (Hls.isSupported()) {
                const hls = new Hls({
                    lowLatencyMode: true,
                    liveSyncDurationCount: 2,
                    liveMaxLatencyDurationCount: 5,
                    maxBufferLength: 2,
                    maxMaxBufferLength: 4,
                    maxBufferSize: 10 * 1024 * 1024,
                    backBufferLength: 0,
                    enableWorker: true,
                    progressive: true
                });

                hls.loadSource(m3u8Url);
                hls.attachMedia(video);
                hls.on(Hls.Events.MANIFEST_PARSED, () => {
                    hls.currentLevel = hls.levels.length - 1;
                    video.play().catch(err => console.log("자동재생 제한 우회:", err));
                });

                activePlayers[channelId] = hls;
            } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
                video.src = m3u8Url;
                video.addEventListener('loadedmetadata', () => video.play());
            }

        } catch (error) {
            console.error("비디오 렌더링 실패:", error);
            checkbox.checked = false;
        }
    } else {
        const targetCard = document.getElementById(`card-${channelId}`);
        if (targetCard) {
            if (activePlayers[channelId]) {
                try {
                    activePlayers[channelId].detachMedia();
                    activePlayers[channelId].destroy();
                } catch (e) {
                    console.error("HLS 인스턴스 소거 에러:", e);
                }
                delete activePlayers[channelId];
            }
            if (cachedStreamerData[channelId]) delete cachedStreamerData[channelId];

            const videoEl = targetCard.querySelector('video');
            if (videoEl) {
                videoEl.src = "";
                videoEl.load();
            }
            targetCard.remove();
        }
    }

    if (document.querySelectorAll('.checkbox-group input:checked').length === 0) {
        grid.innerHTML = '<p id="empty-message">선택된 방송이 없습니다.</p>';
    }
}

function openSelectedPopup() {
    const checkedList = document.querySelectorAll('.checkbox-group input:checked');
    if (checkedList.length === 0) {
        alert("스트리머를 먼저 선택하세요.");
        return;
    }

    const packageArray = [];
    checkedList.forEach(item => {
        const channelId = item.getAttribute('data-channel');
        const infoObj = cachedStreamerData[channelId];
        if (infoObj) {
            // 제목에 쉼표가 들어가도 깨지지 않도록 문자열을 이어 붙이지 않고 객체 그대로 넘깁니다.
            packageArray.push({
                url: infoObj.url,
                name: infoObj.name,
                avatar: infoObj.avatar,
                channelId: channelId,
                title: infoObj.title,
                category: infoObj.category
            });
        }

        // 🛠️ [메모리 해제 고도화] 단순히 pause()만 하지 말고 엔진을 통째로 들어냅니다!
        const targetCard = document.getElementById(`card-${channelId}`);
        if (targetCard) {
            // 1. 작동 중인 HLS 인스턴스 소거 (메모리 반납의 핵심!)
            if (activePlayers[channelId]) {
                try {
                    activePlayers[channelId].detachMedia(); // 영상 선 뽑기
                    activePlayers[channelId].destroy();     // 엔진 부수기
                } catch (e) {
                    console.error("HLS 소거 에러:", e);
                }
                delete activePlayers[channelId];
            }
            if (cachedStreamerData[channelId]) delete cachedStreamerData[channelId];

            // 2. 비디오 태그 소스 초기화 (네트워크 버퍼링 강제 중단)
            const videoEl = targetCard.querySelector('video');
            if (videoEl) {
                videoEl.src = "";
                videoEl.load(); // 멈춘 시점까지 자바스크립트가 먹고 있던 캐시 비우기
            }

            // 3. 메인 화면에서 비디오 카드 상자 삭제
            targetCard.remove();
        }
    });

    // 4. 모든 영상 카드가 지워졌으므로 체크박스 체크 표시도 해제 및 카운터 초기화
    checkedList.forEach(checkbox => {
        checkbox.checked = false;
    });
    document.getElementById('selection-counter').innerText = `선택됨: 0 / 6`;

    // 5. 비디오 그리드에 안내 문구 다시 띄우기
    const grid = document.getElementById('video-grid');
    if (grid) {
        grid.innerHTML = '<p id="empty-message">선택된 방송이 팝업창으로 분리되었습니다.</p>';
    }

    // 6. 진짜 팝업창 안전하게 발사!
    const finalParam = encodeURIComponent(JSON.stringify(packageArray));
    window.open(`popup.html?data=${finalParam}`, "_blank");
}

function clickNavMenu(menuName) {
    if (menuName === '팔로우') window.location.href = "index.html";
    else if (menuName === '멀티뷰') window.location.href = "multiview.html";
}