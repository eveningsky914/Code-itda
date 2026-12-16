# CodeItda 개인 프로젝트 인계

개인 저장소는 `eveningsky914/Code-itda`, 작업 경로는 `C:\DEV\code-itda-personal`이다. 학교 팀 프로젝트 최종 main을 이전했다. 개인 개발 환경 정리 직전 main은 `13767af`다.

## 작업 경계

- 시작할 때 `git status -sb`, `git worktree list`와 origin의 소유자를 확인한다. 기존 변경과 worktree, 디렉터리를 보존한다.
- 기존 조직 저장소, AWS 운영 환경, 비활성화된 GitHub Actions를 변경하지 않는다. 로컬 MySQL 스키마는 초기화되어 있다. 실행을 위해 SQL을 재적용하지 않는다.
- V1 기능과 핵심 로직을 보존한다. 한글 깨짐으로 V3 개발은 취소했다. 한글 파일은 UTF-8로 읽고 저장한다. Windows PowerShell에서는 `Get-Content -Encoding UTF8`을 사용한다.
- 키, 토큰, 비밀번호, OAuth 정보, 인증 헤더를 출력하거나 커밋하지 않는다. 설정 파일을 저장소로 복사하지 않는다. 푸시 전 변경 파일을 확인한다.

## 개발과 검증

[개인 개발 가이드](docs/personal-development.md)를 먼저 읽는다. 루트에서 `.\personal.cmd check` 후 `.\personal.cmd`로 시작한다. 이전의 소셜 로그인 및 실제 AI 성공 이력과 이번 실행 검증 범위를 구분한다. 외부 분석은 사용자 동의와 호출 비용을 확인한다.

## V2 실험 계획

정식 V2는 Tree-sitter와 검색어 확장을 기본으로 사용한다. 청킹만 비교할 때는 양쪽 모두 MYCODE_QUERY_EXPANSION=false로 설정한다. 동일 커밋, 분석 경로, 수집 파일과 순서, 모델, 프롬프트, 검색 조건, 한도와 캐시 상태를 고정한다. V1 기준값을 먼저 기록한다. 한글 주석과 문자열을 포함한 표본으로 원문과 줄 번호 보존을 확인한다.

동일 질의를 반복해 청크 수와 길이 분포, 누락 파일, 정답 코드의 Recall@K, 처리 시간, AI 호출 수와 비용을 기록한다. 한도 초과와 실패도 별도 집계한다. 일정 압박 없이 재현성과 학습을 우선한다.
