import { useCallback, useEffect, useState } from 'react'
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
type Options = {
  capabilities: { externalAvailable: boolean; externalModel: string; maxFiles: number; realChunkLimit: number }
}

export default function MyCodePage({ token, memberId }: { token: string; memberId: number }) {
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
  const consent = hasMyCodeConsent(memberId)
  const [analyses, setAnalyses] = useState<Analysis[]>([])
  const [busy, setBusy] = useState<'initial' | 'repository' | 'directories' | 'analysis' | null>('initial')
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
  const available = analyses.filter(item => item.modelKey === caps?.externalModel)
  const canSubmit = !busy && !saving && caps?.externalAvailable && consent

  function reset() { setError(''); setNotice('') }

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
    if (!caps?.externalAvailable) { setError('현재 AI 분석을 사용할 수 없습니다.'); return }
    if (!hasMyCodeConsent(memberId)) { setError('설정의 MyCode 설정에서 OpenAI 전송에 동의해주세요.'); return }
    setError(''); setNotice('')
    setBusy('analysis')
    try {
      const item = existing
        ? await post<Analysis>('analyses/' + existing.id + '/reanalyze', { external: true, consent })
        : await post<Analysis>('analyses', { repository: repository?.repository, branch, root, savedRepositoryId, external: true, consent })
      setAnalyses(old => [item, ...old.filter(row => row.id !== item.id)])
      setReanalysisErrors(old => ({ ...old, [item.id]: '' }))
      setNotice(item.repository + ' · ' + item.branch + ' · ' + item.root + ' 분석 완료')
    } catch (reason) {
      fail(reason)
      if (existing) setReanalysisErrors(old => ({ ...old, [existing.id]: reason instanceof Error ? reason.message : '요청에 실패했습니다.' }))
    } finally { setBusy(null) }
  }

  return (
    <div className="mc-page">
      <header className="mc-heading">
        <div><h1>MyCode</h1><span>GitHub 저장소를 분석한 뒤 <Link className="underline" to="/concepts">개념맵</Link>에서 관련 코드를 찾아보세요.</span></div>
      </header>
      {caps && !caps.externalAvailable && <p className="mc-alert" role="alert">현재 AI 분석을 사용할 수 없습니다.</p>}
      {caps?.externalAvailable && !consent && <p className="mc-consent">코드를 분석하려면 <Link className="underline" to="/settings">MyCode 설정</Link>에서 OpenAI 전송에 동의해주세요.</p>}
      {error && <p className="mc-alert" role="alert">{error} {loginRequired && <>세션이 만료됐다면 새로고침해 주세요.</>}</p>}
      <p className="mc-status" role="status">{busy === 'analysis' ? '저장소 수집 및 코드 분석 중…'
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
      <section className="mc-panel">
        <h2>저장소</h2>
        {caps && <p className="mc-muted">분석당 최대 파일 {caps.maxFiles}개 · 코드 조각 {caps.realChunkLimit}개</p>}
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
                <div>
                  <span><strong>{item.repository}</strong>
                    <small>{item.branch} · {item.root}</small>
                    <small className="mc-commit">커밋 {item.commit}</small>
                    <small>파일 {item.files} · 코드 조각 {item.chunks} · 제외 {item.skipped}</small>
                    <small>수집 제한 {item.collectionLimited === null ? '기록 없음' : item.collectionLimited ? '도달' : '미도달'}
                      </small>
                    <small>분석 완료 {new Date(item.analyzedAt).toLocaleString()}</small>
                    {reanalysisErrors[item.id] && <small>재분석 실패 · {reanalysisErrors[item.id]}</small>}</span>
                </div>
                <button className="mc-quiet" disabled={!canSubmit} onClick={() => void analyze(item)}>재분석</button>
              </li>
            ))}
          </ul>
        ) : <p className="mc-muted">아직 분석한 저장소가 없습니다.</p>}
      </section>
    </div>
  )
}
