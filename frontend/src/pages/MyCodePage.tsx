import { CodeViewer } from '../components/CodeViewer'
import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import { ApiError, request } from '../api/auth'
import type { SavedRepositories } from '../api/github-repositories'
import GitHubRepositoryPicker from '../components/GitHubRepositoryPicker'
import { hasMyCodeConsent } from '../components/myCodeConsent'
import { Link } from 'react-router'
import './MyCodePage.css'

type Analysis = {
  id: number; repository: string; modelKey: string
  branch: string; root: string; commit: string; files: number; chunks: number; skipped: number; analyzedAt: string
  collectionLimited: boolean | null
}
type RepositoryBranches = { repository: string; defaultBranch: string; branches: string[]; nextPage: number | null }
type Directories = { root: string; directories: string[] }
type Concept = { code: string; label: string; description: string }
type Options = {
  capabilities: { externalAvailable: boolean; mockModel: string; externalModel: string; maxFiles: number; realChunkLimit: number; mockChunkLimit: number }
  concepts: Concept[]
}
type Verdict = { relevant: boolean; explanation: string; uncertain: boolean }
type Match = {
  score: number; verdict?: Verdict | null
  chunk: { repository: string; commit: string; path: string; startLine: number; endLine: number; code: string }
}
type Result = { candidates: Match[]; verified: Match[]; keywordCandidates: Match[]; elapsedMs: number; model: string; mode: 'mock' | 'real' }
type View = 'verified' | 'candidates' | 'keywordCandidates'

const views: { key: View; label: string }[] = [
  { key: 'verified', label: '검증 통과' },
  { key: 'candidates', label: '벡터 후보' },
  { key: 'keywordCandidates', label: '키워드 후보' },
]

function MatchCard({ item, mock }: { item: Match; mock: boolean }) {
  const { chunk, verdict } = item
  return (
    <article className="mc-match">
      <CodeViewer chunk={chunk} badge={<span className="mc-score">유사도 {item.score.toFixed(3)}</span>} />
      {verdict && (
        <div className="mc-verdict">
          <strong>{mock ? '로컬 규칙' : 'AI 검증'} · {verdict.uncertain ? '판단 보류' : verdict.relevant ? '관련 있음' : '관련 없음'}</strong>
          <p>{verdict.explanation}</p>
        </div>
      )}
    </article>
  )
}

export default function MyCodePage({ token, memberId }: { token: string; memberId: number }) {
  const [query, setQuery] = useSearchParams()
  const [savedRepositories, setSavedRepositories] = useState<SavedRepositories['repositories']>([])
  const [savedRepositoryId, setSavedRepositoryId] = useState<number>()
  const [saving, setSaving] = useState(false)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const call = useCallback(<T,>(path: string, init?: RequestInit) => request<T>('/mycode/' + path, {
    ...init, headers: { Authorization: 'Bearer ' + token },
  }), [token])
  const handleSaved = useCallback((saved: SavedRepositories) => setSavedRepositories(saved.repositories), [])

  function post<T>(path: string, body: unknown) {
    return call<T>(path, { method: 'POST', body: JSON.stringify(body) })
  }
  const [options, setOptions] = useState<Options | null>(null)
  const [url, setUrl] = useState('')
  const [repository, setRepository] = useState<RepositoryBranches | null>(null)
  const [branch, setBranch] = useState('')
  const [root, setRoot] = useState('/')
  const [directoryInput, setDirectoryInput] = useState('/')
  const [directories, setDirectories] = useState<Directories | null>(null)
  const [text, setText] = useState('')
  const [includeDescription, setIncludeDescription] = useState(true)
  const [external, setExternal] = useState(false)
  const consent = hasMyCodeConsent(memberId)
  const [analyses, setAnalyses] = useState<Analysis[]>([])
  const [selected, setSelected] = useState<number[]>([])
  const [result, setResult] = useState<Result | null>(null)
  const [view, setView] = useState<View>('verified')
  const [busy, setBusy] = useState<'initial' | 'repository' | 'directories' | 'analysis' | 'search' | null>('initial')
  const [error, setError] = useState('')
  const [loginRequired, setLoginRequired] = useState(false)
  const [notice, setNotice] = useState('')
  const [reanalysisErrors, setReanalysisErrors] = useState<Record<number, string>>({})

  useEffect(() => {
    const abort = new AbortController()
    const init = { signal: abort.signal }
    Promise.all([call<Options>('options', init), call<Analysis[]>('repositories', init)])
      .then(([config, repositories]) => {
        if (abort.signal.aborted) return
        setOptions(config)
        setAnalyses(repositories)
        const first = repositories.find(item => item.modelKey === config.capabilities.mockModel)
        if (first) setSelected(current => current.length ? current : [first.id])
      })
      .catch((reason: unknown) => {
        if (!abort.signal.aborted) {
          setLoginRequired(reason instanceof ApiError && reason.status === 401)
          setError(reason instanceof Error ? reason.message : 'MyCode를 불러올 수 없습니다.')
        }
      })
      .finally(() => { if (!abort.signal.aborted) setBusy(current => current === 'initial' ? null : current) })
    return () => abort.abort()
  }, [call, loadAttempt])

  const caps = options?.capabilities
  const currentModel = external ? caps?.externalModel : caps?.mockModel
  const available = analyses.filter(item => item.modelKey === currentModel)
  const canSubmit = !busy && !saving && !!options && (!external || consent)
  const requestedConcept = query.get('conceptCode') ?? ''
  const selectedConcept = options?.concepts.find(item => item.code === requestedConcept)
  const conceptCode = selectedConcept?.code ?? ''

  function reset() { setError(''); setNotice(''); setResult(null) }

  function changeMode(real: boolean) {
    setExternal(real)
    setSelected([])
    reset()
  }

  function fail(reason: unknown) {
    setLoginRequired(reason instanceof ApiError && reason.status === 401)
    setError(reason instanceof Error ? reason.message : '요청에 실패했습니다.')
  }

  async function loadRepository(page = 1, input = repository?.repository ?? url) {
    reset()
    setBusy('repository')
    try {
      const query = new URLSearchParams({ repository: input, page: String(page) })
      const found = await call<RepositoryBranches>('github/repository?' + query)
      if (page === 1) {
        setRepository(found)
        await selectBranch(found.repository, found.defaultBranch)
      } else {
        setRepository(old => old && ({ ...old, nextPage: found.nextPage,
          branches: [...new Set([...old.branches, ...found.branches])] }))
      }
    } catch (reason) { fail(reason) } finally { setBusy(null) }
  }

  async function browseDirectories(repositoryName: string, selectedBranch: string, path: string) {
    reset()
    setBusy('directories')
    const query = new URLSearchParams({ repository: repositoryName, branch: selectedBranch, path })
    try {
      const loaded = await call<Directories>('github/directories?' + query)
      setDirectories(loaded)
      setDirectoryInput(loaded.root)
    } catch (reason) { fail(reason) } finally { setBusy(null) }
  }

  async function selectBranch(repositoryName: string, selectedBranch: string) {
    setBranch(selectedBranch)
    setRoot('/')
    setDirectoryInput('/')
    setDirectories(null)
    await browseDirectories(repositoryName, selectedBranch, '/')
  }

  async function analyze(existing?: Analysis) {
    if (external && !hasMyCodeConsent(memberId)) { setError('설정의 MyCode 설정에서 OpenAI 전송에 동의해주세요.'); return }
    setError(''); setNotice('')
    setBusy('analysis')
    try {
      const item = existing
        ? await post<Analysis>('analyses/' + existing.id + '/reanalyze', { external, consent })
        : await post<Analysis>('analyses', { repository: repository?.repository, branch, root, savedRepositoryId, external, consent })
      setResult(null)
      setAnalyses(old => [item, ...old.filter(row => row.id !== item.id)])
      setSelected(old => old.includes(item.id) ? old : [item.id, ...old].slice(0, 10))
      setReanalysisErrors(old => ({ ...old, [item.id]: '' }))
      setNotice(item.repository + ' · ' + item.branch + ' · ' + item.root + ' 분석 완료')
    } catch (reason) {
      fail(reason)
      if (existing) setReanalysisErrors(old => ({ ...old, [existing.id]: reason instanceof Error ? reason.message : '요청에 실패했습니다.' }))
    } finally { setBusy(null) }
  }

  async function search() {
    if (external && !hasMyCodeConsent(memberId)) { setError('설정의 MyCode 설정에서 OpenAI 전송에 동의해주세요.'); return }
    reset()
    setBusy('search')
    try {
      const matches = await post<Result>('search', {
        analysisIds: selected, conceptCode, conceptText: text, includeDescription, external, consent,
      })
      setResult(matches)
      setView(matches.verified.length ? 'verified' : matches.candidates.length ? 'candidates' : matches.keywordCandidates.length ? 'keywordCandidates' : 'verified')
    } catch (reason) { fail(reason) } finally { setBusy(null) }
  }

  return (
    <div className="mc-page">
      <header className="mc-heading">
        <div><h1>MyCode</h1><span>내 GitHub 코드에서 CS 개념의 쓰임을 찾아보세요.</span></div>
        <div className="mc-modes" role="group" aria-label="검색 모드">
          <button type="button" aria-pressed={!external} disabled={!!busy} onClick={() => changeMode(false)}>로컬 검색</button>
          <button type="button" aria-pressed={external} disabled={!!busy || !caps?.externalAvailable} onClick={() => changeMode(true)}>실제 AI</button>
        </div>
      </header>
      <p className="mc-mode-info">{external
        ? '실제 AI · 임베딩 검색과 관련성 검증에 OpenAI를 사용합니다.'
        : '로컬 검색은 토큰 해시와 기존 개념 검증 규칙을 사용합니다.'}
      </p>
      {external && !consent && <p className="mc-consent">실제 AI를 사용하려면 <Link to="/settings">설정의 MyCode 설정</Link>에서 OpenAI 전송에 동의해주세요.</p>}
      {error && <p className="mc-alert" role="alert">{error} {loginRequired && <>세션이 만료됐다면 새로고침해 주세요.</>}</p>}
      <p className="mc-status" role="status">{busy === 'analysis' ? '저장소 수집 및 코드 분석 중…'
        : busy === 'search' ? '관련 코드 검색 및 검증 중…'
        : busy === 'repository' ? '저장소와 브랜치 불러오는 중…'
        : busy === 'directories' ? '디렉터리 불러오는 중…'
        : busy === 'initial' ? 'MyCode 불러오는 중…' : notice}</p>
      {!options && !busy && <button type="button" className="mc-quiet" onClick={() => {
        setError(''); setBusy('initial'); setLoadAttempt(value => value + 1)
      }}>다시 불러오기</button>}
      <details className="mc-saved">
        <summary>연결한 GitHub 저장소 관리</summary>
        <GitHubRepositoryPicker token={token} disabled={!!busy} onSaved={handleSaved} onSavingChange={setSaving} />
      </details>
      <div className="mc-grid">
        <section className="mc-panel">
          <h2>저장소</h2>
          {caps && <p className="mc-muted">분석당 최대 파일 {caps.maxFiles}개 · 코드 조각 {external ? caps.realChunkLimit : caps.mockChunkLimit}개</p>}
          {savedRepositories.length > 0 && <ul className="mc-directories" aria-label="저장한 공개 저장소">
            {savedRepositories.map(item => <li key={item.repositoryId}>
              <button type="button" className="mc-quiet" disabled={!!busy || saving} onClick={() => {
                setUrl(item.fullName)
                setSavedRepositoryId(item.repositoryId)
                setRepository(null)
                setDirectories(null)
                void loadRepository(1, item.fullName)
              }}>{item.fullName} 선택</button>
            </li>)}
          </ul>}
          <form onSubmit={event => { event.preventDefault(); void loadRepository() }}>
            <label htmlFor="mc-url">공개 GitHub URL</label>
            <div className="mc-input-row">
              <input id="mc-url" value={url} maxLength={250} disabled={!!busy} onChange={event => {
                setUrl(event.target.value)
                setSavedRepositoryId(undefined)
                setRepository(null)
                setDirectories(null)
                reset()
              }} placeholder="https://github.com/owner/repo" required />
              <button className="mc-primary" disabled={!!busy || !options || !url.trim()}>브랜치 조회</button>
            </div>
          </form>
          {repository && <div className="mc-scope">
            <strong>{repository.repository}</strong>
            <label htmlFor="mc-branch">브랜치</label>
            <select id="mc-branch" value={branch} disabled={!!busy}
              onChange={event => void selectBranch(repository.repository, event.target.value)}>
              {[...new Set([repository.defaultBranch, ...repository.branches])].map(name => (
                <option key={name} value={name}>{name}{name === repository.defaultBranch ? ' (기본)' : ''}</option>
              ))}
            </select>
            {repository.nextPage !== null && <button type="button" className="mc-quiet" disabled={!!busy}
              onClick={() => void loadRepository(repository.nextPage ?? 1)}>브랜치 더 보기</button>}
            <div>
              <form onSubmit={event => {
                event.preventDefault()
                void browseDirectories(repository.repository, branch, directoryInput.trim())
              }}>
                <label htmlFor="mc-directory">디렉터리 경로</label>
                <div className="mc-input-row">
                  <input id="mc-directory" disabled={!!busy} maxLength={1024} required value={directoryInput}
                    onChange={event => setDirectoryInput(event.target.value)} />
                  <button type="submit" className="mc-quiet" disabled={!!busy || !directoryInput.trim()}>경로 열기</button>
                </div>
              </form>
              <p>현재 디렉터리 {directories?.root ?? '/'}</p>
              {!directories && !busy && <button type="button" className="mc-quiet"
                onClick={() => void selectBranch(repository.repository, branch)}>디렉터리 다시 불러오기</button>}
              {directories && <>
                {directories.root !== '/' && <button type="button" className="mc-quiet" disabled={!!busy}
                  onClick={() => void browseDirectories(repository.repository, branch,
                    directories.root.slice(0, directories.root.lastIndexOf('/')) || '/')}>상위 디렉터리</button>}
                <ul className="mc-directories">
                  {directories.directories.map(name => <li key={name}>
                    <button type="button" className="mc-quiet" disabled={!!busy} onClick={() => {
                      const path = (directories.root === '/' ? '' : directories.root) + '/' + name
                      void browseDirectories(repository.repository, branch, path)
                    }}>{name}/</button>
                  </li>)}
                </ul>
                <button type="button" className="mc-quiet" disabled={!!busy || directories.root === root}
                  onClick={() => { setRoot(directories.root); reset() }}>이 디렉터리 선택</button>
              </>}
            </div>
            <p>분석 범위 <strong>{branch} · {root}</strong></p>
            <button type="button" className="mc-primary" disabled={!canSubmit || !directories}
              onClick={() => void analyze()}>분석 시작</button>
          </div>}
          {available.length ? (
            <ul className="mc-repos">
              {available.map(item => (
                <li key={item.id}>
                  <label>
                    <input type="checkbox" checked={selected.includes(item.id)} disabled={!!busy || (!selected.includes(item.id) && selected.length >= 10)} onChange={event => {
                      setSelected(old => event.target.checked ? [...old, item.id] : old.filter(id => id !== item.id))
                      reset()
                    }} />
                    <span><strong>{item.repository}</strong>
                      <small>{item.branch} · {item.root}</small>
                      <small className="mc-commit">커밋 {item.commit}</small>
                      <small>파일 {item.files} · 코드 조각 {item.chunks} · 제외 {item.skipped}</small>
                      <small>수집 제한 {item.collectionLimited === null ? '기록 없음' : item.collectionLimited ? '도달' : '미도달'}
                        </small>
                      <small>분석 완료 {new Date(item.analyzedAt).toLocaleString()}</small>
                      {reanalysisErrors[item.id] && <small>재분석 실패 · {reanalysisErrors[item.id]}</small>}</span>
                  </label>
                  <button className="mc-quiet" disabled={!canSubmit} onClick={() => void analyze(item)}>재분석</button>
                </li>
              ))}
            </ul>
          ) : <p className="mc-muted">현재 모드에서 분석한 저장소가 없습니다.</p>}
        </section>
        <section className="mc-panel">
          <h2>개념 검색</h2>
          <form onSubmit={event => { event.preventDefault(); void search() }}>
            {requestedConcept && options && !selectedConcept && <p className="mc-muted">개념을 찾을 수 없습니다. 목록에서 선택하세요.</p>}
            <label htmlFor="mc-concept">데이터베이스 개념</label>
            <select id="mc-concept" value={conceptCode} disabled={!!busy} onChange={event => { setQuery(event.target.value ? { conceptCode: event.target.value } : {}, { replace: true }); reset() }}>
              <option value="">직접 입력</option>
              {options?.concepts.map(item => <option key={item.code} value={item.code}>{item.label}</option>)}
            </select>
            {selectedConcept && <label className="mc-check"><input type="checkbox" checked={includeDescription} disabled={!!busy}
              onChange={event => { setIncludeDescription(event.target.checked); reset() }} /> 개념 설명과 함께 검색</label>}
            <label htmlFor="mc-query">{selectedConcept ? '추가 검색어 (선택)' : '검색어 또는 개념 설명'}</label>
            <textarea id="mc-query" rows={2} value={text} maxLength={1500} disabled={!!busy} onChange={event => { setText(event.target.value); reset() }} />
            <button className="mc-primary" disabled={!canSubmit || !selected.length || (!conceptCode && !text.trim())}>관련 코드 검색</button>
          </form>
        </section>
      </div>
      {result && (
        <section className="mc-panel mc-results">
          <div className="mc-results-title"><h2>검색 결과</h2><span>{result.mode === 'mock' ? '로컬 검색' : '실제 AI'} · {result.model} · {result.elapsedMs} ms</span></div>
          {!result.verified.length && <p className="mc-muted">{result.candidates.length
            ? '관련성 검증을 통과한 코드가 없습니다.' : '관련 코드 후보를 찾지 못했습니다.'}</p>}
          <div className="mc-view" role="group" aria-label="결과 보기">
            {views.map(item => <button type="button" key={item.key} aria-pressed={view === item.key} onClick={() => setView(item.key)}>
              {item.label} {result[item.key].length}
            </button>)}
          </div>
          {result[view].length ? result[view].map(item => <MatchCard
            key={item.chunk.repository + '/' + item.chunk.path + ':' + item.chunk.startLine}
            item={item} mock={result.mode === 'mock'}
          />) : <p className="mc-muted">표시할 코드가 없습니다.</p>}
        </section>
      )}
    </div>
  )
}
