# Windows 개인 개발 환경

JDK 21, Node.js와 설치된 frontend 의존성, 실행 중인 로컬 MySQL의 `code_itda` 스키마를 사용한다. 기본 DB 사용자는 root다. 다른 계정은 실행 전에 현재 셸의 DB_USERNAME을 지정한다.

## 매일 실행

기본값은 V2입니다. [MyCode 실험 설정](mycode-v2-tree-sitter.md)에서 청킹과 검색어 확장을 따로 제어할 수 있습니다. 계정별 인증 정보는 Git에 포함되지 않으므로 새 PC에서는 처음 한 번 입력합니다.

저장소 루트의 PowerShell에서 실행한다.

```powershell
.\personal.cmd check
.\personal.cmd
```

브라우저에서 [개발 화면](http://127.0.0.1:5173)을 연다. 현재 창은 Vite, 새 창은 백엔드다. 두 창에서 각각 Ctrl+C로 종료한다. 백엔드 준비 중에는 프록시가 잠시 502를 반환할 수 있다. 개별 실행은 `.\personal.cmd backend`, `.\personal.cmd frontend`를 사용한다. 이미 5173이나 8080을 사용 중이면 기존 서버를 확인한다.

재부팅 후 MySQL이 실행 중인지 확인하고 같은 명령을 사용한다. 자동 부팅 등록은 없다. 개인 실행기가 매번 아래 값을 백엔드 프로세스에 지정한다. 기존 스크립트 단독 실행에는 적용되지 않는다.

| 환경변수 | 값 |
| --- | ---: |
| MYCODE_GITHUB_MAX_FILES | 200 |
| MYCODE_GITHUB_MAX_BLOB_REQUESTS | 400 |
| MYCODE_GITHUB_COLLECTION_TIMEOUT_SECONDS | 300 |
| MYCODE_ANALYSIS_REAL_MAX_CHUNKS | 450 |
| MYCODE_ANALYSIS_TIMEOUT_SECONDS | 900 |
| MYCODE_ANALYSIS_PARALLEL | 2 |
| MYCODE_AI_DAILY_CALL_LIMIT | 500 |

## 인증 정보 관리

최초 실행 시 setup이 자동으로 열린다. 별도 설정과 교체 예시는 다음과 같다.

```powershell
.\personal.cmd setup
.\personal.cmd setup -Replace MYCODE_AI_API_KEY
.\personal.cmd setup -Replace DB_PASSWORD
```

교체 가능한 다른 이름은 GITHUB_TOKEN, GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET이다. 실제 값은 숨김 입력창에서만 입력한다. 바꾼 뒤 백엔드를 재시작한다. check는 복호화와 값 존재 여부만 확인한다.

Windows PowerShell의 SecureString과 Export-Clixml을 사용해 현재 PC와 Windows 사용자에 묶인 DPAPI 암호문을 `%LOCALAPPDATA%\CodeItda\personal-secrets.clixml`에 저장한다. 다른 PC나 계정에서는 새로 설정한다. 같은 사용자 권한의 프로세스는 복호화할 수 있다. 백엔드와 Gradle 실행 중 환경변수에 평문이 존재하므로 환경 덤프를 공유하지 않는다.

첫 설정 때 같은 폴더의 local-dev-integrations.json이 있으면 지정된 인증 항목만 가져온다. setup은 평문 원본을 자동 삭제하지 않는다. 이후 실행은 암호화본을 사용한다. 저장소의 .gitignore에 두 파일 이름을 추가했다.

기존 start-backend.ps1의 임시 JWT 생성과 bootRun을 재사용한다. 재시작 후 다시 로그인해야 할 수 있다. start-github-oauth.ps1은 스키마 확인 및 SQL 적용 경로가 있고 start-live-github.ps1은 기존 프로세스 종료 경로가 있어 개인 실행기에서 호출하지 않는다. OAuth 콜백은 `http://127.0.0.1:5173/api/v1/auth/github/callback`이다.

## V1 검증 기록 (2026-12-16)

```powershell
Push-Location backend
try { .\gradlew.bat test --tests 'com.codeitda.mycode.*' --rerun-tasks }
finally { Pop-Location }
```

- 10개 통과. H2와 모의 GitHub를 사용한 인증, 분석, 재분석, 회원 격리 및 검색 관련 테스트를 포함한다.
- 새 PowerShell에서 5개 항목 복호화와 한도 7개를 확인했다. 로컬 MySQL 접속에 성공했고 mycode 접두 테이블은 5개였다.
- Vite 루트 200, GitHub OAuth 상태 enabled=true, 미인증 MyCode options 및 repositories 401을 확인했다. GitHub rate_limit 조회는 200이었다.
- OpenAI 모델 목록은 조회 권한 부족으로 403이었다. V1의 embeddings와 chat/completions에 보낸 빈 요청은 각각 400이었다. 이 결과로 실제 모델 호출 성공 여부는 판단할 수 없다.
- 재부팅, 브라우저 로그인 반복, 과금되는 실제 AI 분석은 이번 검증에 포함하지 않았다. 실사용 검증 시 로그인 후 MyCode에서 작은 공개 샘플 경로를 선택하고 외부 전송 동의 후 분석 결과와 검색 결과를 확인한다.
