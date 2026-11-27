let activeHlsInstances = [];
let openedChatWindows = [];

// ─── 🔄 돔 로드 완료 시 통합 구동 인터페이스 ───
document.addEventListener("DOMContentLoaded", () => {

    // 🔒 1. 로그인 연동 및 부적절 접근 철벽 차단 엔진 (Key 동기화)
    const isLoggedIn = localStorage.getItem("isNaverLoggedIn");
    const urlParams = new URLSearchParams(window.location.search);
    const hasData = urlParams.has('data');

    if (!hasData && isLoggedIn !== "true") {
        alert("🔒 올바르지 않은 접근이거나 로그인이 필요한 서비스입니다.");
        window.close();
        return;
    }

    // ❌ 2. 상단 [멀티뷰 닫기] 버튼 제어 및 UI/UX 인터랙션 바인딩
    const closeBtn = document.getElementById('close-popup-btn');
    if (closeBtn) {
        closeBtn.addEventListener('click', () => {
            closeAllResources();
        });

        closeBtn.addEventListener('mouseover', () => {
            closeBtn.style.opacity = '0.9';
        });

        closeBtn.addEventListener('mouseout', () => {
            closeBtn.style.opacity = '1';
        });
    }

    // 📺 3. 전달 완료된 파라미터 기반 독채 멀티뷰 그리드 빌딩 개시
    buildMultiPlayers();
});

window.addEventListener('beforeunload', () => {
    closeAllResources();
});


// ─── 📺 멀티뷰 플레이어 동적 생성 엔진 ───
function buildMultiPlayers() {
    const params = new URLSearchParams(window.location.search);
    const rawData = params.get('data');

    const grid = document.getElementById('popup-video-grid') || document.querySelector('.popup-video-grid');
    if (!grid) return;

    if (!rawData) {
        grid.innerHTML = "<p style='padding:20px; color:#fff;'>재생할 방송 데이터가 전달되지 않았습니다.</p>";
        return;
    }

    // 멀티뷰 화면이 JSON 배열로 넘겨 줍니다 (URLSearchParams 가 이미 디코딩해 줌).
    let items = [];
    try {
        items = JSON.parse(rawData);
        if (!Array.isArray(items)) throw new Error("배열이 아님");
    } catch (e) {
        grid.innerHTML = "<p style='padding:20px; color:#fff;'>방송 데이터를 읽지 못했습니다. 멀티뷰 화면에서 다시 열어 주세요.</p>";
        return;
    }
    grid.innerHTML = "";

    const totalCount = items.length;
    grid.classList.remove('cols-1', 'cols-2', 'cols-3', 'cols-4', 'cols-6');

    if (totalCount <= 2) {
        grid.classList.add('cols-2');
    } else if (totalCount <= 4) {
        grid.classList.add('cols-4');
    } else {
        grid.classList.add('cols-3');
    }

    items.forEach((item, idx) => {
        if (!item || !item.url) return;

        const m3u8Url = item.url;
        const streamerName = item.name || "스트리머";

        let avatarUrl = item.avatar;

        const DEFAULT_AVATAR = "https://img.icons8.com/windows/512/00ffa3/user-male-circle.png";
        if (!avatarUrl || avatarUrl === "undefined" || avatarUrl.includes("default_thumbnail")) {
            avatarUrl = DEFAULT_AVATAR;
        }

        const channelId = item.channelId || "";
        const streamTitle = item.title || "방송 제목이 없습니다.";
        const streamCategory = item.category || "🎮 종합 게임";

        const card = document.createElement('div');
        card.className = "popup-video-card";

        // 1. 상단 인포바 컴포넌트 생성
        const infoBar = document.createElement('div');
        infoBar.className = "popup-info-bar";

        const avatarImg = document.createElement('img');
        avatarImg.className = "avatar";
        avatarImg.src = avatarUrl;
        avatarImg.alt = "avatar";
        avatarImg.onerror = function () {
            this.onerror = null;
            this.src = DEFAULT_AVATAR;
        };

        const textGroup = document.createElement('div');
        textGroup.style.display = "flex";
        textGroup.style.flexDirection = "row";
        textGroup.style.alignItems = "center";
        textGroup.style.flexGrow = "1";
        textGroup.style.minWidth = "0";
        textGroup.style.gap = "10px";

        const nameDiv = document.createElement('div');
        nameDiv.className = "name";
        nameDiv.style.fontWeight = "bold";
        nameDiv.style.color = "#fff";
        nameDiv.style.fontSize = "14px";
        nameDiv.style.flexShrink = "0";
        nameDiv.innerText = streamerName;

        const categorySpan = document.createElement('span');
        categorySpan.className = "popup-cat-badge";
        categorySpan.style.fontSize = "11px";
        categorySpan.style.color = "#00ffa3";
        categorySpan.style.background = "rgba(0, 255, 163, 0.1)";
        categorySpan.style.padding = "1px 6px";
        categorySpan.style.borderRadius = "4px";
        categorySpan.style.border = "1px solid rgba(0, 255, 163, 0.2)";
        categorySpan.style.whiteSpace = "nowrap";
        categorySpan.style.flexShrink = "0";
        categorySpan.innerText = streamCategory;

        const titleDiv = document.createElement('div');
        titleDiv.className = "popup-stream-title";
        titleDiv.style.fontSize = "12px";
        titleDiv.style.color = "#aaa";
        titleDiv.style.whiteSpace = "nowrap";
        titleDiv.style.overflow = "hidden";
        titleDiv.style.textOverflow = "ellipsis";
        titleDiv.style.flexGrow = "1";
        titleDiv.innerText = streamTitle;

        textGroup.appendChild(nameDiv);
        textGroup.appendChild(categorySpan);
        textGroup.appendChild(titleDiv);

        const toggleBtn = document.createElement('button');
        toggleBtn.className = "chat-toggle-btn";
        toggleBtn.id = `chat-toggle-${idx}`;
        toggleBtn.innerText = "💬 채팅 열기";
        toggleBtn.addEventListener('click', () => {
            toggleChatViewer(channelId);
        });

        infoBar.appendChild(avatarImg);
        infoBar.appendChild(textGroup);
        infoBar.appendChild(toggleBtn);

        // 2. 비디오 컴포넌트 공급 구역 생성
        const flexContainer = document.createElement('div');
        flexContainer.className = "view-flex-container";

        const videoSection = document.createElement('div');
        videoSection.className = "video-section";

        const video = document.createElement('video');
        video.id = `popup-video-${idx}`;
        video.controls = true;
        video.autoplay = true;
        video.muted = true;
        video.setAttribute('playsinline', '');

        videoSection.appendChild(video);
        flexContainer.appendChild(videoSection);

        card.appendChild(infoBar);
        card.appendChild(flexContainer);
        grid.appendChild(card);

        // 3. 초경량 RAM 버퍼링 제어 기반 HLS 디코딩 기동
        if (typeof Hls !== 'undefined' && Hls.isSupported()) {
            const hls = new Hls({
                lowLatencyMode: true,
                liveSyncDurationCount: 2,
                liveMaxLatencyDurationCount: 5,
                maxBufferLength: 2,
                maxMaxBufferLength: 4,
                maxBufferSize: 10 * 1024 * 1024, // 한 영상당 버퍼 최대 10MB 강제 제한
                backBufferLength: 0,
                enableWorker: true,
                progressive: true
            });

            hls.loadSource(m3u8Url);
            hls.attachMedia(video);

            hls.on(Hls.Events.MANIFEST_PARSED, () => {
                hls.currentLevel = hls.levels.length - 1;
                video.play().catch(err => console.log("자동재생 차단 우회:", err));
            });

            activeHlsInstances.push(hls);

        } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
            video.src = m3u8Url;
            video.addEventListener('loadedmetadata', () => video.play());
        }
    });
}

// ─── 💬 [자석형 팝업 기술] 채팅창 밀착 함수 ───
function toggleChatViewer(channelId) {
    if (!channelId || channelId === "undefined" || channelId.trim() === "") {
        alert("⚠️ 해당 스트리머의 진짜 채널 ID를 전송받지 못했습니다.");
        return;
    }

    const parentLeft = window.screenX;
    const parentTop = window.screenY;
    const parentWidth = window.outerWidth;

    const popupWidth = 360;
    const popupHeight = window.outerHeight - 60;

    const popupLeft = parentLeft + parentWidth;
    const popupTop = parentTop;

    const chatUrl = `https://chzzk.naver.com/live/${channelId}/chat?popout=true`;
    const windowName = `chzzk_chat_${channelId.replace(/[^a-zA-Z0-9]/g, "")}`;

    const openedWindow = window.open(
        chatUrl,
        windowName,
        `width=${popupWidth},height=${popupHeight},left=${popupLeft},top=${popupTop},resizable=yes,scrollbars=yes,status=no,location=no,toolbar=no,menubar=no`
    );

    if (openedWindow) {
        openedChatWindows.push(openedWindow);
    } else {
        alert("⚠️ 팝업 차단이 감지되었습니다. 허용으로 변경해 주세요!");
    }
}

// 🧹 가동 리소스 완전 파괴 함수 (누수 철벽방어)
function closeAllResources() {
    openedChatWindows.forEach(win => {
        if (win && !win.closed) win.close();
    });

    activeHlsInstances.forEach(instance => {
        if (instance) {
            try {
                instance.detachMedia();
                instance.destroy();
            } catch (e) {
                console.error("HLS 팝업 인스턴스 파괴 실패:", e);
            }
        }
    });

    activeHlsInstances = [];
    openedChatWindows = [];

    window.close();
}