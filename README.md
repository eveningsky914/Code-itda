# 코드잇다 (CodeItda)

개인 프로젝트의 기본 버전은 **V2**입니다. Windows에서는 [개인 개발 가이드](docs/personal-development.md)에 따라 `.\personal.cmd`로 실행합니다. MyCode는 Tree-sitter 청킹과 개념 검색어 확장을 기본으로 사용합니다. [비교 실험 방법](docs/mycode-v2-tree-sitter.md)을 참고하세요. 학교 프로젝트 최종 소스는 `v1.0.0` 태그로 보존합니다.

통합 빌드·실행·EC2 배포는 [배포 안내](docs/deployment.md)를 참고하세요. 팀원 구현 이력과 ERD는 [기능 문서](docs/README.md)에 있습니다.
[TXT 요구사항 대조](docs/requirements-audit.md)에서 구현 완료·공동 합의·외부 설정·사람 검토를 구분합니다. PK 구조는 [010 변경 절차](docs/primary-key-alignment.md) 적용 기준입니다.

CS 개념과 GitHub 코드를 기반으로 학습하는 서비스입니다. 학교 팀 프로젝트에서 개인 프로젝트로 전환했습니다. 프론트엔드는 React 웹 앱이며, 배포용 빌드에서 PWA 설치·업데이트·연결 끊김 안내를 제공합니다.

## 기술 스택

| 구분 | 버전 및 구성 |
| --- | --- |
| 프론트엔드 | React 19.3.1, Vite 8.4.0, TypeScript 6.0.3, Tailwind CSS 4.3.5, React Router 8.5.3 |
| 프론트엔드 도구 | Node.js 24.21.0, npm 12.0.2 기준 |
| 백엔드 | Java 21, Spring Boot 4.1.3, Gradle Wrapper 9.9.2 (Groovy) |
| 백엔드 의존성 | Spring MVC, Spring Data JPA, Spring Security, OAuth2 Client, Validation, MySQL Connector/J |
| 데이터베이스 | 로컬 MySQL 8.0.44, `code_itda` |

## 디렉터리 구조

```text
code-itda/
├── frontend/
│   └── src/
│       ├── pages/
│       ├── components/
│       ├── api/
│       ├── hooks/
│       ├── types/
│       └── utils/
├── backend/
│   └── src/main/java/com/codeitda/
│       ├── member/      auth/        subject/    concept/
│       ├── statistics/  settings/    learning/   quiz/
│       └── review/      github/      mycode/     global/
└── database/            # 공통 스키마 SQL 파일 위치
```

## 로컬 실행

저장소를 클론한 뒤 루트에서 시작합니다. 프론트엔드와 백엔드는 각각 별도 터미널에서 실행합니다. 백엔드 실행과 빌드에는 Java 21 JDK와 저장소의 Gradle Wrapper를 사용합니다.

### 1. MySQL 데이터베이스 생성

로컬 MySQL을 시작한 뒤 MySQL CLI 또는 Workbench에서 다음 SQL을 실행합니다.

```sql
CREATE DATABASE IF NOT EXISTS code_itda CHARACTER SET utf8mb4;
```

각 팀원은 자신의 로컬 MySQL을 사용합니다. Hibernate의 `ddl-auto=none` 설정에 따라 스키마 변경은 `database/`에 SQL 파일로 추가하고 검토 후 각자 적용합니다. 신규 DB는 001→002→003→004→006→007→008→009→010 순서로 적용하고, 기존 초안 콘텐츠는 005로 보완합니다. 이어서 `database/learning/001-schema.sql`, `database/learning/002-db-questions.sql`, `database/mycode.sql`을 적용합니다. [ERD와 적용 순서](docs/developer-a-erd.md)를 확인하세요. 테이블 생성 SQL 001~003·006·007은 기존 테이블에 재실행하지 않습니다. database/verification의 SQL은 전용 격리 검사 외에는 적용하지 않습니다.

### 2. 백엔드 환경변수 설정 및 실행

| 변수 | 값 |
| --- | --- |
| `DB_PASSWORD` | 필수. 로컬 MySQL 계정의 비밀번호 |
| `JWT_SECRET` | 필수. 32바이트 이상 암호학적 난수의 Base64 값. 생성 예시는 `backend/AUTH-NOTES.md` 참고 |
| `DB_USERNAME` | 기본값 `root`. 다른 계정을 쓰면 해당 사용자명 지정 |
| `DB_URL` | 기본값 `jdbc:mysql://localhost:3306/code_itda`. 포트나 접속 주소가 다를 때 지정 |

Windows에서는 저장소 루트에서 `powershell -ExecutionPolicy Bypass -File scripts/start-backend.ps1`로 실행할 수 있습니다. MySQL 비밀번호를 숨김 입력하고 JWT 키를 해당 실행의 메모리에서 생성합니다. 직접 실행할 때는 `backend/AUTH-NOTES.md`의 예시로 JWT_SECRET도 준비하세요.

GitHub 로그인은 [OAuth App 준비와 실행 안내](docs/github-oauth.md)를 따릅니다. `scripts/start-github-oauth.ps1 -ConfigureOAuth`는 Client Secret·MySQL 비밀번호를 숨김 입력하고 006~010 적용 여부도 확인합니다. Client 설정 전에도 기존 자체 로그인과 MyCode V1 공개 저장소 분석을 사용할 수 있습니다.

Windows PowerShell에서 비밀번호를 입력한 뒤 **같은 터미널**에서 백엔드를 실행합니다.

```powershell
cd backend
$dbPassword = Read-Host 'MySQL 비밀번호' -AsSecureString
$env:DB_PASSWORD = [System.Net.NetworkCredential]::new('', $dbPassword).Password
Remove-Variable dbPassword
.\gradlew.bat bootRun
```

macOS 또는 Linux의 Bash에서는 다음 명령을 사용합니다.

```bash
cd backend
read -rsp 'MySQL 비밀번호: ' DB_PASSWORD
printf '\n'
export DB_PASSWORD
sh ./gradlew bootRun
```

서버는 `http://localhost:8080`에서 실행됩니다. 비밀번호와 API 키는 로컬 환경변수로 관리하고 저장소에 커밋하지 않습니다.

### 3. 프론트엔드 설치 및 실행

다른 터미널에서 저장소 루트로 이동한 뒤 실행합니다.

```bash
cd frontend
npm ci
npm run dev
```

Vite가 출력한 주소의 `/health`를 열고 **연결 확인**을 누릅니다. 기본 주소는 `http://localhost:5173/health`입니다. Vite 개발 서버가 `/api` 요청을 Spring Boot 서버로 전달합니다.

`GET /api/v1/health`가 HTTP 200과 `{"status":"UP"}`을 반환하면 백엔드 HTTP 응답을 확인한 것입니다. Health Check는 DB 쿼리를 실행하지 않습니다. 회원·학습·통계·설정 API는 인증을 요구하고 인증 시작·복원·메일 링크 처리 등은 공개합니다. 모든 `/auth/` POST에는 `X-CodeItda-Request: web` 헤더가 필요합니다. GitHub 가입 정보는 일회용 HttpOnly 쿠키가 있어야 조회할 수 있습니다. 전체 공개/보호 범위는 [OpenAPI](docs/api/openapi.json)를 따릅니다.

### 빌드 및 테스트

로컬 서버의 API 문서는 `http://127.0.0.1:8080/swagger-ui/index.html`에서 확인합니다. `/v3/api-docs`는 저장소에서 검토한 OpenAPI와 같은 계약을 제공합니다. 운영 프로필에서는 기본적으로 비활성화합니다. [문서 실행·인증 안내](docs/api/README.md)를 참고하세요.

- `frontend/`에서 `npm run build`와 `npm run lint`를 실행합니다.
- `backend/`에서 Windows는 `.\gradlew.bat build`, macOS 또는 Linux는 `sh ./gradlew build`를 실행합니다. 전체 테스트와 컨텍스트 테스트는 별도 H2 DB·테스트용 키·가짜 GitHub 응답을 사용하므로 MySQL 비밀번호 없이 실행할 수 있습니다. 실제 서버 실행에는 DB_PASSWORD와 JWT_SECRET이 필요합니다.
- `frontend/`의 `npm.cmd run test:pwa`는 빌드 후 캐시 정책을, `npm.cmd run test:e2e`는 설치된 Edge로 화면·오프라인 동작을 검사합니다. [독립 구현 검증](docs/independent-a-completion.md)을 참고하세요.

## 협업 규칙

1. `main`에서 `feature/<작업명>` 브랜치를 만들어 개발합니다.
2. GitHub 연동 실험은 A의 `experiment/github-a`, B의 `experiment/github-b` 브랜치로 구분합니다.
3. `main`으로 PR을 열고 상대 팀원의 검토를 받은 후 병합합니다.
4. 백엔드 코드는 도메인 패키지에 배치합니다. 공통 코드는 `global`에 둡니다.
5. REST API 기본 경로는 `/api/v1`입니다. JSON 필드명은 `camelCase`, 날짜와 시간은 ISO 8601을 사용하고 서버에는 UTC 기준으로 저장합니다.
6. DB 스키마 SQL은 `database/`에서 공동 관리합니다. `frontend/package-lock.json`과 Gradle Wrapper 파일은 저장소에서 유지합니다.

## 이메일 인증·비밀번호 찾기 실행

기존 백엔드를 종료한 뒤 `scripts/start-account-mail.ps1`을 실행하면 기존 데이터를 보존하며 006~010 스키마를 준비하고 로컬 메일 모드로 시작합니다. 실행 창의 로컬 메일함 주소에서 링크를 확인합니다. 로그인 화면의 비밀번호 찾기와 설정의 이메일 인증을 사용할 수 있습니다. 실제 이메일은 보내지 않습니다. `-VerifyContent -VerifyLocal`을 추가하면 격리 SQL·메일 전체 흐름을 자동 확인합니다. SMTP 준비 및 API 정책은 [이메일 명세](docs/account-mail.md)를 참고하세요.

## 배포 준비

`powershell -ExecutionPolicy Bypass -File scripts/build-release.ps1`로 실행 jar·PWA 정적 파일·SQL·문서를 묶은 패키지를 만듭니다. 운영 프로필·HTTPS 프록시·외부 설정과 실제 배포 확인 범위는 [배포 준비](docs/deployment.md)를 따릅니다.
