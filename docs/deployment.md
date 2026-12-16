# CodeItda 단일 EC2 배포

Ubuntu 24.04 LTS에서 Nginx가 HTTPS를 종료하고 React 정적 파일을 제공합니다. 같은 HTTPS 출처의 `/api/` 요청은 `127.0.0.1:8080`의 Spring Boot JAR로 전달합니다. MySQL 8.0은 같은 서버에서 실행합니다.

## 1. 로컬 빌드와 검사

Java 21 JDK, Node.js 24, npm, MySQL 8.0을 사용합니다. 새 로컬 DB에는 아래 DB 절차의 신규 설치 순서를 적용합니다. 로컬 앱 계정의 DB 접속값과 로컬용 JWT 키를 프로세스 환경에 주입합니다. 키는 32바이트 이상 난수의 Base64 값을 사용합니다.

저장소 루트에서 프런트 의존성을 설치합니다.

```powershell
npm.cmd --prefix frontend ci
```

백엔드 터미널은 `backend` 디렉터리에서 시작합니다.

```powershell
.\gradlew.bat bootRun
```

프런트 터미널은 `frontend` 디렉터리에서 시작합니다.

```powershell
npm.cmd run dev -- --host 127.0.0.1 --port 5173 --strictPort
```

기본 프록시는 `http://127.0.0.1:8080`입니다. 다른 백엔드 포트를 쓸 때는 프런트 프로세스에 `CODEITDA_API_TARGET`을 지정합니다. 로컬 OAuth를 설정했다면 프런트 주소와 callback에 동일한 호스트와 포트를 사용합니다.

```powershell
# 저장소 루트에서 실행
node database/learning/generate-seed.mjs --check
powershell -ExecutionPolicy Bypass -File scripts/build-release.ps1

# frontend 디렉터리에서 실행
npm.cmd run test:e2e
npm.cmd run verify:api-docs
# 회원을 생성하는 통합 검사는 전용 로컬 DB에서 실행
$env:CODEITDA_LIVE_E2E = '1'
npm.cmd run test:e2e -- integration-live.spec.ts
Remove-Item Env:CODEITDA_LIVE_E2E
```

릴리스는 JAR·정적 프런트·적용 대상 SQL·설정 예시·API 명세·리비전·SHA-256 목록을 `artifacts/release-*.zip`에 담습니다. 기본 실행에서 전체 백엔드 테스트, 프런트 lint/build, SW 단위 테스트를 실행합니다. Playwright는 Microsoft Edge를 사용합니다. 실제 MySQL 및 공개 GitHub를 호출하는 브라우저 테스트에는 별도 로컬 DB와 GitHub REST 호출 여유가 필요합니다. 릴리스 포장은 검증한 Git 커밋에서 실행합니다.

## 2. EC2 및 HTTPS 준비

1. Ubuntu 24.04 EC2에 관리용 SSH 경로를 확보하고 DNS를 해당 인스턴스의 공개 주소에 연결합니다. 보안 그룹은 80·443을 서비스에 개방하고 22는 관리자 접속 범위로 제한합니다. MySQL 3306과 Spring 8080은 루프백에서 사용합니다. [AWS 보안 그룹 규칙](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/security-group-rules-reference.html)
2. 인스턴스에 `sudo apt update` 후 `sudo apt install openjdk-21-jre-headless mysql-server nginx unzip`을 실행합니다. `java -version`과 `sudo mysql -N -e 'SELECT VERSION()'`로 설치 버전을 확인합니다. [Ubuntu 24.04 릴리스 노트](https://documentation.ubuntu.com/release-notes/24.04/)
3. 도메인의 TLS 인증서를 발급합니다. Certbot을 쓰면 먼저 인증서가 없는 HTTP 사이트를 구성한 뒤 발급하고, 인증서 경로가 생긴 다음 `deployment/nginx.conf.example`의 서버 이름·인증서·루트 경로를 교체합니다. 인증 갱신과 Nginx reload도 확인합니다. `sudo nginx -t`를 통과한 설정만 `sudo systemctl reload nginx`로 적용합니다. [Ubuntu TLS 인증서 안내](https://ubuntu.com/os/docs/latest/how-to/security/certificates/obtain-tls-certificates/)

## 3. DB 설치 또는 업그레이드

**신규 DB.** DBA 계정으로 utf8mb4 스키마를 만들고 패키지를 풀어 아래 순서대로 적용합니다. 셸은 ZIP 압축을 푼 디렉터리에서 실행합니다.

```bash
sudo mysql -e "CREATE DATABASE code_itda CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci"
set -e
for migration in database/00{1,2,3,4,6,7,8,9}_*.sql database/010_*.sql \
  database/learning/001-schema.sql database/learning/002-db-questions.sql database/mycode.sql; do
  sudo mysql --default-character-set=utf8mb4 code_itda < "$migration"
done
sudo mysql --default-character-set=utf8mb4 code_itda < database/learning/integration-check.sql
```

검증 결과는 미매핑 0건, 문항 90개와 개념 30개입니다. 앱 계정은 루프백에만 접속하고 `code_itda.*`에 `SELECT, INSERT, UPDATE, DELETE` 권한을 부여합니다. `ddl-auto=none`으로 실행합니다.

**기존 A 스키마.** 적용된 SQL을 확인하고 전체 백업을 확보합니다. 누락된 기존 마이그레이션만 적용합니다. `005`는 초안 콘텐츠 보완에 사용합니다. `010`이 필요하면 앱 중지 후 별도 절차를 따릅니다. 이후 SOL의 스키마·시드와 `database/mycode.sql`을 적용하고 매핑을 검사합니다. 실험용 MyCode DB·계정·벡터는 원래 환경에 보관합니다. [010 PK 마이그레이션](primary-key-alignment.md)

## 4. 릴리스 배치와 환경 변수

`sha256sum -c SHA256SUMS.txt`로 검증한 뒤 압축을 푼 버전을 `/opt/codeitda/releases/<릴리스>`에 배치합니다. `/opt/codeitda/current`가 해당 디렉터리를 가리키게 하고, Nginx 워커가 `frontend`를 읽을 수 있게 권한을 설정합니다. 서비스는 전용 OS 계정으로 실행합니다. 아래 유닛은 `/etc/systemd/system/codeitda.service`의 예시입니다.

```ini
[Unit]
Description=CodeItda backend
After=network.target mysql.service

[Service]
User=codeitda
Group=codeitda
EnvironmentFile=/etc/codeitda/production.env
WorkingDirectory=/opt/codeitda/current
ExecStart=/usr/bin/java -jar /opt/codeitda/current/backend.jar
Restart=on-failure

[Install]
WantedBy=multi-user.target
```

`deployment/environment.example`을 참고해 root 소유 및 권한 0600의 환경 파일을 채웁니다. 운영 JWT 키는 재시작 간 유지합니다.

| 환경 변수 | 적용 |
| --- | --- |
| `SPRING_PROFILES_ACTIVE=prod`, `FRONTEND_ORIGIN=https://<도메인>` | 필수. Secure 쿠키, 백엔드 루프백, 운영 Swagger 기본 비활성 |
| `DB_URL`, `DB_USERNAME`, `DB_PASSWORD`, `JWT_SECRET` | 필수. JDBC 접속값에 `connectionTimeZone=UTC` 사용 가능 |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GITHUB_CALLBACK_URL` | OAuth 사용 시 GitHub OAuth App에 Homepage URL과 `https://<도메인>/api/v1/auth/github/callback` 등록. Client ID·Secret을 쌍으로 설정 |
| `GITHUB_TOKEN` | 공개 REST 호출 한도 확보용 선택 설정. OAuth 사용자 연결 정보와 별도 |
| `MAIL_MODE=smtp`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `SMTP_FROM`, `SMTP_AUTH=true`, `SMTP_STARTTLS=true` | 메일 사용 시 발송자 검증과 STARTTLS 접속 준비. 미설정 시 `MAIL_MODE=disabled` |
| `MYCODE_AI_API_KEY` | 실제 AI 모드 활성화. 키가 비어 있으면 공개 코드 로컬 검색 사용 가능 |
| `MYCODE_GITHUB_MAX_FILES`, `MYCODE_GITHUB_MAX_BLOB_REQUESTS`, `MYCODE_ANALYSIS_REAL_MAX_CHUNKS`, `MYCODE_ANALYSIS_PARALLEL`, `MYCODE_AI_DAILY_CALL_LIMIT` | 확대 릴리스 운영값 각각 200, 400, 450, 2, 500 |
| `MYCODE_AI_EMBEDDING_MODEL`, `MYCODE_AI_LLM_MODEL` | 기본 `text-embedding-3-small`, `gpt-6-luna` |

`sudo systemctl daemon-reload` 후 `sudo systemctl enable --now codeitda`로 시작합니다. 새 릴리스 적용 시 심볼릭 링크를 바꾼 다음 서비스를 재시작합니다. 확대 릴리스의 Nginx 예시는 분석·재분석 경로에 930초, 그 외 MyCode 경로에 135초를 적용합니다. 운영 분석 시간 예산은 900초이고 검색은 70초입니다.

## 5. 공개 URL 검증과 복구

- 외부 HTTPS 주소에서 health, 가입·로그인, 개념 완료, 문제 제출·해설·결과와 복습, MyCode 근거 링크, 통계, 로그아웃을 실행합니다. 새로고침 뒤 보호 경로와 기존 기록이 복원되는지 확인합니다.
- 인증을 활성화한 경우 실제 GitHub 신규 가입·연결·저장소 선택·재로그인·해제와 SMTP 메일 인증·재설정 링크를 확인합니다. 실제 AI는 동의 후 좁은 디렉터리에서 분석·검색하고 공급자 사용량과 애플리케이션 쿼터를 대조합니다.
- HTTPS에서 모바일 Safari와 Chrome의 홈 화면 추가·실행, 업데이트, 오프라인 안내를 확인합니다. 운영 JAR에는 Basic 로그인·샘플·baseline·benchmark·A 실험 API를 포함하지 않습니다.
- 앱 오류 시 동일 스키마와 호환되는 직전 릴리스로 링크를 되돌리고 서비스를 재시작합니다. 010 전후처럼 스키마가 달라지면 호환 JAR 또는 검증한 DB 복구 절차를 사용합니다.

## 6. 운영 MyCode 실제 AI 활성화

2026-12-09 기준 운영 배포 기록의 리비전은 a3ef9fe다. 이 빌드는 기존 MyCode 경로에 OpenAI 임베딩과 Chat Completions 검증을 포함한다. 설정만으로 실제 AI를 활성화할 수 있다.

1. OpenAI Platform에 CodeItda 운영 전용 프로젝트와 서버용 제한 키를 만든다. Embeddings와 Chat Completions에 필요한 권한만 허용한다. 프로젝트 Limits에서 두 모델의 허용 여부와 RPM·TPM을 확인한다. 첫 검증에는 월 USD 1의 프로젝트 한도와 하드 제한을 권장한다. 비용 집계와 제한 적용 사이에는 지연이 있을 수 있다. [OpenAI 프로젝트 설정](https://help.openai.com/en/articles/9186755-managing-projects-in-the-api-platform)
2. EC2에서 sudoedit /etc/codeitda/production.env를 열고 기존 항목을 보존하면서 아래 다섯 값을 같은 이름의 행에 설정한다. 평문 키는 서버 편집기에 직접 입력한다. 아래의 확대된 수집·청크·시간 설정은 새 JAR 및 Nginx 설정과 함께 적용한다. 기존 a3ef9fe에서는 80을 초과하는 blob·실제 AI 청크 제한을 설정하면 기동 시 검증에 실패한다. 운영 파일을 root 소유, 0600으로 유지한다.

~~~dotenv
MYCODE_AI_API_KEY=<서버 편집기에서 입력>
MYCODE_AI_EMBEDDING_MODEL=text-embedding-3-small
MYCODE_AI_LLM_MODEL=gpt-6-luna
MYCODE_GITHUB_MAX_FILES=200
MYCODE_GITHUB_MAX_BLOB_REQUESTS=400
MYCODE_GITHUB_COLLECTION_TIMEOUT_SECONDS=300
MYCODE_ANALYSIS_REAL_MAX_CHUNKS=450
MYCODE_ANALYSIS_TIMEOUT_SECONDS=900
MYCODE_ANALYSIS_PARALLEL=2
MYCODE_AI_DAILY_CALL_LIMIT=500
~~~

3. sudo systemctl restart codeitda를 실행한 뒤 공개 HTTPS의 GET /api/v1/health와 GET /api/v1/auth/github/status를 확인한다. 서비스 기동 시 마이그레이션은 필요 없다. 설정 복구는 추가하거나 수정한 AI 변수에 한정하고 같은 서비스를 재시작한다.
4. 검사용 계정으로 접속해 MyCode의 실제 AI 모드와 외부 전송 동의를 선택한다. 공개 spring-projects/spring-petclinic의 기본 브랜치 아래 /src/main/resources/db/h2만 분석하고 DDL(DB-02-03-03)을 한 번 검색한다. 분석 완료, 실제 AI 표시, 커밋·파일·줄 근거와 CREATE TABLE 설명을 확인한다. 검증 통과가 0건이면 벡터 후보의 AI 판정과 설명을 기록하고 근거가 확인되기 전에는 설명 검증 완료로 판정하지 않는다.
5. 검증 직전과 직후의 SELECT COALESCE(MAX(calls_used),0) FROM mycode_ai_quota WHERE utc_day=UTC_DATE(); 결과를 비교한다. OpenAI Usage에서 같은 운영 프로젝트의 모델별 요청·토큰·비용을 확인한다. UTC 자정 전후나 다른 사용자 요청이 겹치면 앱 쿼터의 차이는 해당 검증과 일대일로 대응하지 않는다. 호출이 실패한 경우에도 이미 예약한 횟수가 차감될 수 있다.

일일 호출 한도는 서버 전체가 UTC 기준으로 공유한다. 검색 시 질의 임베딩 1회와 후보가 있으면 일괄 검증 1회를 사용한다. GPT-6 Luna의 추론 강도는 medium이다. 기존 서버에 MYCODE_AI_LLM_MODEL이 설정되어 있으면 새 기본값보다 우선하므로 전환 시 값을 확인한다. 실제 비용은 [모델별 가격](https://developers.openai.com/api/docs/models/gpt-6-luna)과 Usage에서 확인한다.

### 일반 분석 확대 릴리스

- 일반 분석의 수집과 처리 시간을 독립 설정으로 적용한다. 수집은 최대 300초이며 전체 분석은 최대 900초다. GitHub 개별 요청 10초와 OpenAI 개별 요청 12초는 유지한다. 동기 요청이므로 진행 중 클라이언트 연결을 유지해야 한다. 지연이 누적되면 최대 청크 수에 도달하기 전에 타임아웃이 날 수 있다. Nginx 930초는 마지막 외부 요청 및 결과 저장 여유를 고려한 값이다.
- blob 400회는 실제 blob 요청만 센다. 저장소·브랜치·트리 조회는 GitHub 자체 한도에 추가로 포함된다. 운영 프로세스의 GITHUB_TOKEN이 비어 있는 상태를 확인했다. 비인증 기본 한도는 IP당 시간당 60회이므로 광범위한 분석을 시작하기 전에 운영 서버에 공개 저장소 읽기용 GITHUB_TOKEN을 설정하고 남은 호출량을 확인한다. [GitHub REST API 호출 한도](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api)
- 배포 전 이전 JAR·MyCode 환경값·Nginx 분석 경로 설정을 함께 기록한다. 이전 JAR로 되돌릴 때 파일·blob·청크 설정도 이전 값으로 되돌린다. 기존 OAuth·OpenAI 키, 일일 500회 제한, HTTPS 인증서와 백업 타이머를 보존한다.
- V1 Baseline의 분리된 수집 및 분석 시간 예산을 참고했다. 일반 분석의 브랜치·디렉터리 선택, 공개 저장소 검사, 파일 형식과 비밀정보 필터, 청크 분할, 검색·정렬·설명 기준을 유지한다.
- 운영 실호출 검증에서 기존 배포 리비전 a3ef9fe의 키 활성화와 일일 500회 설정을 확인했다. 공개 Petclinic DB 경로는 2파일·4청크를 실제 임베딩했고, DDL 검색은 후보 3건 중 schema.sql의 두 청크를 검증했다. 생성·변경 SQL에 대한 설명과 INSERT-only 청크의 제외 판정을 확인했다. 분석 약 7.9초, 검색 약 10.1초였고 검증 후 UTC 당일 쿼터 기록은 8회였다.

## 7. v1.0.0과 main 자동 배포 계획

### 최초 병합 준비

- 원격 main 7a22c6b와 배포 후보 a3ef9fe 사이의 공통 기준이 main인지 확인했다. 2026-12-09 확인 당시 로컬과 원격에 v1.0.0 태그가 없었다.
- 통합 브랜치를 main 대상으로 리뷰한다. 승인 직전에 원격 main과 태그 존재 여부를 다시 조회한다. 이미 운영에서 검증한 커밋을 그대로 유지하려면 fast-forward를 우선한다. PR 병합으로 SHA가 바뀌면 최종 main SHA를 새 검증 대상으로 기록한다.
- OpenAI 실호출 결과와 승인된 최종 main SHA를 확인한 다음 그 SHA에 annotated v1.0.0 태그를 만든다. 태그에는 검증 결과와 출시 범위를 기록한다. 로컬 개발 런처는 현재 미추적 파일이므로 릴리스 후보에 포함되지 않는다. 병합과 원격 전송은 승인 단계에서 진행한다.

### GitHub Actions

| 단계 | 구현 계획 |
| --- | --- |
| 테스트 | main 대상 pull_request와 main push에서만 실행한다. Java 21과 Node 24, Gradle Wrapper와 npm ci를 사용한다. Gradle 테스트, 시드 검사, lint/build, PWA 검사, 브라우저 회귀검사를 필수 체크로 등록한다. 브라우저 러너에서 Edge를 설치하거나 Chromium 실행 구성을 함께 검증한다. 테스트용 DB는 격리하고 운영 OpenAI 관련 비밀은 job에 제공하지 않는다. |
| 빌드 | 통과한 main SHA에서 기존 release 스크립트로 JAR·정적 프런트·허용된 SQL·REVISION·SHA256SUMS를 생성한다. 현재 Windows 스크립트는 Windows 러너에서 실행한다. 배포 전에 ZIP의 경로 구분자 정규화와 리눅스 체크섬 검증을 재현한다. 같은 워크플로가 만든 불변 산출물을 배포 단계가 사용한다. |
| 배포 조건 | 배포 job은 push 이벤트와 refs/heads/main을 모두 확인한다. production environment에서 배포 브랜치를 main으로 제한한다. PR, 태그 및 실험 브랜치에는 배포 권한이 없다. 저장소 플랜이 지원하면 초기에는 environment 리뷰를 적용한다. production 동시성 그룹은 진행 중 배포를 취소하지 않는다. EC2 배포 스크립트도 flock을 잡아 전환을 직렬화한다. |
| AWS 권한 | EC2가 Systems Manager에 관리 노드로 등록되는지 먼저 확인한다. GitHub Actions OIDC의 production 환경 subject와 sts.amazonaws.com audience를 제한한다. 배포 역할에는 지정 산출물 경로 쓰기와 지정 인스턴스·지정 배포 문서의 실행만 허용한다. 인스턴스 역할은 해당 산출물 읽기 권한을 사용한다. 임시 자격 증명은 배포 job에서만 발급한다. |
| EC2 전환 | 도착한 ZIP의 리비전과 해시를 검증하고 /opt/codeitda/releases/<SHA>에 새 디렉터리로 풀어 놓는다. DB 변경이 필요한 릴리스는 백업과 별도 승인 절차를 거친다. 일반 재배포는 검증된 릴리스로 current 링크를 원자적으로 바꾸고 codeitda만 재시작한다. production.env, Nginx, TLS 갱신기, MySQL과 백업 타이머는 기존 서버 설정을 사용한다. |
| 검증과 복구 | 루프백·공개 HTTPS health, SPA 진입, OAuth 상태와 manifest를 확인한다. 공개 검증에 실패하면 이전 current 링크를 복구하고 재시작 후 확인한다. DB가 변경된 경우 현재 스키마와 이전 JAR의 호환성을 별도 확인한다. 배포 SHA와 결과를 Actions에 기록한다. |

[GitHub 환경 보호](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments) · [AWS OIDC 연동](https://docs.github.com/en/actions/how-tos/secure-your-work/security-harden-deployments/oidc-in-aws) · [Systems Manager 인스턴스 권한](https://docs.aws.amazon.com/systems-manager/latest/userguide/setup-instance-permissions.html)

### CI/CD 구성 및 운영 등록

CI 워크플로는 .github/workflows/cicd.yml이고 AWS 리소스 정의는 deployment/cicd-aws.yml이다. 저장소의 PRODUCTION_DEPLOY_ENABLED 변수를 true로 설정하기 전까지는 테스트 및 산출물 생성까지만 실행된다. main 브랜치 PR 검사에서 test-and-build와 deployer-tests를 필수 조건으로 지정한다. workflow_dispatch도 최신 main에서 같은 테스트를 거친다.

1. AWS IAM의 Identity providers에 token.actions.githubusercontent.com이 있는지 확인한다. 없다면 OpenID Connect 공급자로 https://token.actions.githubusercontent.com을 등록하고 Audience에 sts.amazonaws.com을 지정한다. 이 저장소는 2026년 11월 27일 생성되었으므로 스택은 불변 ID를 포함한 repo:CodeLinkProject@361970774/code-itda@1474455834:environment:production을 사용한다. [GitHub AWS OIDC 설정](https://docs.github.com/en/actions/how-tos/secure-your-work/security-harden-deployments/oidc-in-aws)
2. ap-southeast-2에서 아래 스택을 생성한다. EC2에 기존 프로필이 있으면 기존 권한을 보존할 방법을 먼저 검토한다. 현재 EC2는 IMDS 조회에서 프로필이 없는 상태로 확인했다.

~~~bash
aws cloudformation deploy --region ap-southeast-2 --stack-name codeitda-cicd \
  --template-file deployment/cicd-aws.yml --capabilities CAPABILITY_IAM \
  --parameter-overrides InstanceId=i-08101664b5a410607
aws cloudformation describe-stacks --region ap-southeast-2 --stack-name codeitda-cicd \
  --query 'Stacks[0].Outputs' --output table
aws ec2 associate-iam-instance-profile --region ap-southeast-2 \
  --instance-id i-08101664b5a410607 --iam-instance-profile Name=<Ec2InstanceProfile>
aws ssm describe-instance-information --region ap-southeast-2 \
  --filters Key=InstanceIds,Values=i-08101664b5a410607 \
  --query 'InstanceInformationList[].{Id:InstanceId,Ping:PingStatus,Agent:AgentVersion}'
~~~

3. EC2에 검토한 deployment/deploy-release.py를 복사한 뒤 sudo install -o root -g root -m 0755 deploy-release.py /usr/local/sbin/codeitda-deploy-release로 설치한다. SSM의 고정 Command 문서는 지정 S3 산출물을 다운로드하고 이 스크립트만 실행한다.
4. GitHub Settings → Environments에서 production을 만든다. Deployment branches에서 Selected branches and tags로 제한하고 브랜치 main만 등록한다. 저장소 플랜이 지원하면 처음에는 required reviewers를 사용한다. 환경 Variables에 AWS_DEPLOY_ROLE_ARN, RELEASE_BUCKET, EC2_INSTANCE_ID를 각각 스택의 DeployRoleArn, ReleaseBucketName, 운영 인스턴스 ID로 등록한다. 저장소 수준 Settings → Secrets and variables → Actions → Variables에는 모든 설정을 확인한 뒤 PRODUCTION_DEPLOY_ENABLED=true를 등록한다. [GitHub 환경 설정](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments)
5. CI/CD PR의 두 검사가 통과한 뒤 main에 반영한다. 첫 실행에서 같은 워크플로의 산출물 SHA, SSM command ID, EC2의 활성 REVISION 및 HTTPS health를 확인한다. 실패 리허설은 격리 경로의 이전 정상 릴리스와 의도적으로 실패하는 후보를 사용해 기존 링크 복구와 재시작을 먼저 확인한다.

### DB 변경과 롤백

자동 배포기는 현재 릴리스와 후보 ZIP의 DB SQL 전체를 비교한다. 줄바꿈만 정규화한다. 파일 추가·삭제·내용 변경이 있으면 current 링크를 바꾸기 전에 배포가 실패한다. 빌드 단계도 릴리스에 누락된 추적 SQL이 있는지 검사한다. DB 변경이 필요한 릴리스는 별도 유지보수 승인을 받은 뒤 기존 codeitda-backup을 실행하고 복구 가능 여부를 확인한다. 그 후 승인된 SQL을 수동 적용하고 같은 릴리스를 기존 수동 절차로 활성화한다. 새 릴리스의 DB 기준점이 활성화되면 다음 호환 릴리스부터 자동 배포를 재개한다.

자동 배포는 새 경로에만 압축을 풀고 해시·리비전·스키마를 확인한 후 current 링크를 원자적으로 교체한다. codeitda 재시작과 루프백·공개 HTTPS health, 공개 index 확인이 실패하면 이전 링크로 복구하고 동일 검사를 다시 실행한다. 운영 환경 파일, Nginx 설정, 인증서, DB 및 백업 서비스는 작업 대상에서 제외한다. 실패 기록은 SSM 명령 상태와 Actions 로그에 남는다.
