# KRGRAM ⚾ — 야구 소셜 네트워크

React + Vite + Express + SQLite로 만든 KRGRAM 작동형 MVP입니다. PC / 모바일 화면에 대응합니다. Instagram과는 별개의 독립 서비스이며, 브랜드/로고/색상은 KRGRAM용으로 구성했습니다.

## 주요 기능

- 이메일 + 비밀번호 회원가입 / 로그인 / 로그아웃, HttpOnly 세션 쿠키
- 일반 계정, 구단 계정(관리자 인증 가능), 3개 **BOT 표기 자동 팔로워**
- 공개·팔로워·친한 친구 공개 설정을 가진 사진 피드 및 댓글, 좋아요, 해시태그 검색
- 24시간 스토리(사진·동영상), 릴스(MP4·WEBM)
- 서로 맞팔로우한 사람끼리만 가능한 DM, 4초 간격 새 메시지 확인
- 팔로우 요청·비공개 계정·차단·신고, 알림(팔로우/좋아요/댓글)
- 프로필 편집, 아바타, 소개글, 해시태그 입력, 공개 범위/DM 설정
- 관리자 화면(가입자·게시물·메시지 건수, 신고 처리, 계정 차단, 구단 인증)
- 자신의 데이터 JSON 내보내기 API, 비밀번호 확인 후 계정 삭제 API

## Windows 실행 (VS Code PowerShell)

**Node.js 20 이상**이 필요합니다. Node.js 22 권장.

```powershell
# 압축 해제 후 KRGRAM 폴더에서
Copy-Item .env.example .env
notepad .env
npm install
npm run dev
```

`.env`에서 `ADMIN_EMAIL`을 운영 이메일로, `ADMIN_PASSWORD`를 **16자 이상 강한 임의 비밀번호**로 변경하세요. 작성한 실제 비밀번호와 `.env`를 채팅이나 GitHub에 올리지 마세요.

- 브라우저 주소: **http://localhost:5173**
- API 주소: **http://localhost:4000/api/health**
- 관리자 계정: `.env`에 입력한 `ADMIN_EMAIL`과 `ADMIN_PASSWORD`로 로그인합니다. 최초 실행할 때 자동으로 계정이 만들어집니다. 기본 관리자 아이디는 `krgram_admin`입니다(동일 아이디가 이미 있으면 다른 이름).
- 종료: 터미널에서 `Ctrl + C`

실제 서버 형태로 한 포트에서 실행해 보려면:

```powershell
npm run build
npm start
```

그 후 **http://localhost:4000**으로 접속합니다.

## 회원가입 직후 봇 팔로워

`krgram_helper`, `diamond_bot`, `dugout_bot`가 새 계정을 자동으로 팔로우합니다. 이들은 **자동화 계정으로 명확하게 표시**됩니다. 가짜 사람이나 공식 구단 관계자를 사칭하지 않으며 자동 DM은 전송하지 않습니다. 표시된 팔로워 3명은 실제 회원이 아닌 봇입니다.

## Render 서버 배포(선택)

`render.yaml`은 **유료 Starter 서비스 + 5GB 영구 디스크**를 설정합니다. SQLite 파일과 업로드 파일은 `/var/data`에 보관됩니다. Render 무료 서비스는 로컬 파일이 재시작/재배포 때 사라질 수 있으므로 이 구조에 사용하지 마세요.

1. 프로젝트를 **비공개 GitHub 저장소**에 올립니다. `.env`, `node_modules`, `server/data`, `server/uploads`는 커밋 금지.
2. Render 대시보드에서 **New → Blueprint**로 해당 저장소의 `render.yaml`을 사용합니다.
3. `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `PUBLIC_ORIGIN` 환경변수를 설정합니다. 처음엔 배포된 정식 HTTPS 주소(`https://<서비스이름>.onrender.com`)를 `PUBLIC_ORIGIN`으로 지정합니다.
4. DNS 연결 전에 Render 기본 URL에서 회원가입/업로드/DM을 테스트합니다. 이후 사용자 소유 도메인으로 바꾸면 `PUBLIC_ORIGIN` 값도 정확한 `https://도메인`으로 변경하고 서비스를 재배포합니다.
5. 실제 공개 전 개인정보 처리방침, 이용약관, 연령·안전 정책, 권한 검토, 백업 및 복구를 준비합니다.

> Render 결제/리소스 생성은 직접 확인 후 진행하세요. 이 압축파일 자체는 서버에 배포되지 않았습니다.

## 내도메인.한국 연결 방법

보내주신 `https://xn--220b31d95hq8o.xn--3e0b707e/`는 **내도메인.한국 등록 서비스 주소**입니다. KRGRAM 실제 도메인이 아닙니다.

1. `https://내도메인.한국`에서 KRGRAM에 사용할 **본인의 서브도메인**을 등록하고 DNS 편집 권한을 확인하세요. `krgram.kro.kr` 같은 주소는 **예시**이며 사용 가능 여부는 확인되지 않았습니다.
2. Render → Web Service → Settings → **Custom Domains → Add Custom Domain**에 방금 등록한 주소를 입력합니다.
3. 해당 주소의 DNS 관리 화면에서 **CNAME을 Render가 제공한 `...onrender.com` 호스트로 연결**합니다. (서브도메인일 경우; DNS 업체마다 실제 항목 이름은 다를 수 있습니다.) Render 설정 화면에서 요구하는 레코드를 우선하세요.
4. Render에서 Verify 후 HTTPS 인증서 발급을 확인합니다.
5. Render 환경변수 `PUBLIC_ORIGIN`을 최종 `https://본인도메인`으로 변경합니다. 이 값은 브라우저 요청 출처 검사에 쓰입니다.

내도메인.한국 관리 사이트 루트 도메인을 임의로 바꾸는 것은 불가능하며, **사용자가 소유한 개별 서브도메인**이 필요합니다.

## 보안 구현 범위

현재 구현: bcrypt 해시(12 cost), DB에 SHA-256 해시로 보관하는 무작위 세션, HttpOnly/SameSite 쿠키, 프로덕션 Secure 쿠키, 요청 Origin·커스텀 헤더 검사, rate limiting, 파일 헤더로 형식 검사, 업로드 용량 제한, 권한에 따른 비공개 사진·스토리 접근 검사, DM 상호 팔로우 및 차단 검사, 역할 기반 관리자 API, Helmet 기본 보안 헤더.

**중요: 공개 운영 서비스로서 보안이 검증되었다는 뜻은 아닙니다.** 실제 이용자를 받기 전에 다음 항목을 추가하세요.

- 이메일 소유 확인, 비밀번호 재설정, 2단계 인증 및 관리자 2FA
- CAPTCHA/스팸 탐지, 업로드 백신 검사·동영상 트랜스코딩, 신고 심사 도구
- 어린 이용자에 대한 개인정보 최소 수집과 연령에 맞는 공개/DM 기본 설정
- 비정상 로그인 차단·감사 기록·보안 점검(OWASP, 침투 테스트)
- DB 정기 백업/복원 훈련, 정기 패치, 서버 모니터링, 콘텐츠 및 개인정보 정책
- 서비스가 커지면 SQLite+로컬 업로드 대신 운영용 PostgreSQL+보안 객체 스토리지 등으로 이전

**현재 한계:** 메일 인증/비밀번호 재설정 없음, 알림은 조회형(푸시 아님), DM은 4초 폴링(웹소켓 아님), 동영상 트랜스코딩/썸네일 없음, 대규모 부하 테스트 미완료. 이 코드는 **기능 검증 및 소규모 비공개 테스트용 MVP**입니다.

## 데이터/API

- 세션은 `krgram_session` HttpOnly 쿠키. 프론트엔드에서 비밀번호나 인증 토큰을 LocalStorage에 저장하지 않음.
- 업로드 이미지는 공개/친구/비공개 규칙을 서버에서 확인 후 전송.
- `GET /api/auth/export` → 내 계정 및 활동을 JSON으로 내보냄 (로그인 필수).
- `POST /api/auth/delete` + `{ "password": "현재비밀번호" }` → 비밀번호 검사 후 계정/연결 데이터 삭제 (운영 관리자 계정 제외).
- DB: `server/data/krgram.sqlite`, 업로드: `server/uploads/`; 실제 프로젝트 백업에서 이 두 경로를 안전하게 관리하세요.

## 확인 상태

이 파일을 만든 환경에서는 npm 레지스트리 연결이 되지 않아 의존 패키지 설치와 실제 브라우저 동작 테스트는 실행하지 못했습니다. Node.js 서버 파일 문법 검사와 React JSX 파서 구문 검사는 완료했습니다. 따라서 모든 기능이 검증됐다고 주장하지 않습니다. 설치 후 `npm test`로 기본 통합 테스트를 진행하고 배포 전 전체 브라우저 테스트를 수행하세요.
