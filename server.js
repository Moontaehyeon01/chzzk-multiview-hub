const express = require("express");
const cors = require("cors");
const path = require("path");

const app = express();

app.use(cors());

// ─── 🛡️ Content Security-Policy(CSP) 우회 미들웨어 ───
app.use((req, res, next) => {
    res.setHeader(
        "Content-Security-Policy",
        "default-src * 'unsafe-inline' 'unsafe-eval' data: blob:; " +
        "script-src * 'unsafe-inline' 'unsafe-eval' blob:; " +
        "style-src * 'unsafe-inline'; " +
        "img-src * data: blob: android-app:; " +
        "media-src * blob: data:;"
    );
    next();
});

// ─── 📁 정적 파일(Static Files) 공급 레이어 고도화 ───
// 화면에 필요한 폴더만 공개합니다. 프로젝트 폴더 전체를 공개하면 server.js · .env · package.json 이 그대로 노출됩니다.
app.use('/css', express.static(path.join(__dirname, 'css')));
app.use('/js', express.static(path.join(__dirname, 'js')));
app.use('/chzzk_Icon', express.static(path.join(__dirname, 'chzzk_Icon')));

// ─── 🧭 멀티 페이지 애플리케이션(MPA) 라우팅 안전장치 ───
// 치지직 개발자 센터에서 발급받은 키는 .env 파일에서 읽습니다 (.env.example 참고)
const CLIENT_ID = process.env.CHZZK_CLIENT_ID || "";
const CLIENT_SECRET = process.env.CHZZK_CLIENT_SECRET || "";

// 도메인 주소만 치고 들어올 때 기본 매핑
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

app.get('/index.html', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

app.get('/multiview.html', (req, res) => {
    res.sendFile(path.join(__dirname, 'multiview.html'));
});

app.get('/popup.html', (req, res) => {
    res.sendFile(path.join(__dirname, 'popup.html'));
});


// ─── 🔌 치지직 오픈 API 연동 프록시 라우터 구역 ───

// 1. 스트리머 라이브 정보 상세 조회 프록시
app.get("/api/chzzk/:channelId", async (req, res) => {
    const channelId = req.params.channelId;

    // 치지직 채널 ID 는 32자리 16진수입니다. 그 밖의 값은 외부 API 주소에 끼워 넣지 않습니다.
    if (!/^[0-9a-f]{32}$/i.test(channelId)) {
        return res.status(400).json({ message: "올바른 채널 ID 가 아닙니다." });
    }

    try {
        const apiUrl = `https://api.chzzk.naver.com/service/v3/channels/${channelId}/live-detail`;
        console.log(`[Proxy Request] 라이브 조회 -> 채널 ID: ${channelId}`);

        const response = await fetch(apiUrl, {
            method: "GET",
            headers: {
                // 💡 치지직 개발자 센터 공식 표준 인증 헤더 포맷 반영
                "Client-Id": CLIENT_ID,
                "Client-Secret": CLIENT_SECRET,
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36"
            }
        });

        if (!response.ok) {
            console.error(`[Chzzk Error] 상태코드: ${response.status}`);
            return res.status(response.status).json({ message: "치지직 서버 응답 실패" });
        }

        const data = await response.json();
        res.status(200).json(data);

    } catch (error) {
        console.error("치지직 프록시 서버 통신 장애:", error);
        res.status(500).json({ message: "서버 내부 프록시 에러" });
    }
});

// 2. 스트리머 활동명 기반 검색 프록시
app.get("/api/chzzk-search", async (req, res) => {
    const keyword = req.query.keyword;

    if (!keyword) {
        return res.status(400).json({ message: "검색어를 입력하세요." });
    }

    try {
        const searchUrl = `https://api.chzzk.naver.com/service/v1/search/channels?keyword=${encodeURIComponent(keyword)}&size=10`;
        console.log(`[Proxy Request] 스트리머 검색 -> 키워드: ${keyword}`);

        const response = await fetch(searchUrl, {
            method: "GET",
            headers: {
                "Client-Id": CLIENT_ID,
                "Client-Secret": CLIENT_SECRET,
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36"
            }
        });

        if (!response.ok) {
            return res.status(response.status).json({ message: "치지직 검색 시스템 응답 실패" });
        }

        const data = await response.json();
        res.status(200).json(data);

    } catch (error) {
        console.error("검색 프록시 에러:", error);
        res.status(500).json({ message: "서버 내부 검색 프록시 에러" });
    }
});

// 3. 네이버 회원 프로필 조회 프록시
// 브라우저에서 네이버 프로필 API 를 바로 부르면 CORS 에 막혀서 서버가 대신 호출합니다.
// 로그인할 때마다 바뀌는 접근 토큰 대신, 바뀌지 않는 회원 고유 ID 로 팔로우 목록을 나누기 위해 씁니다.
app.get("/api/naver/me", async (req, res) => {
    const auth = req.get("Authorization") || "";
    if (!auth.startsWith("Bearer ")) {
        return res.status(401).json({ message: "로그인 토큰이 없습니다." });
    }

    try {
        const response = await fetch("https://openapi.naver.com/v1/nid/me", {
            headers: { Authorization: auth }
        });
        const data = await response.json();
        if (!response.ok || data.resultcode !== "00" || !data.response?.id) {
            return res.status(401).json({ message: "네이버 프로필 조회 실패" });
        }
        // 화면에는 회원 고유 ID 만 넘깁니다.
        res.status(200).json({ id: data.response.id });
    } catch (error) {
        console.error("네이버 프로필 프록시 에러:", error);
        res.status(500).json({ message: "서버 내부 프로필 프록시 에러" });
    }
});

// 서버 가동 포트 지정
app.listen(3000, () => {
    console.log("=========================================");
    console.log("  Chzzk Multiview Hub Backend Active     ");
    console.log("  URL: http://localhost:3000             ");
    console.log("=========================================");
});