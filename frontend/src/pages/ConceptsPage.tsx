import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import { completeConcept, listSubjects, loadConcept, loadMap } from '../api/concepts'
import type { ConceptDetail, ConceptMap, Subject } from '../api/concepts'
import { ConceptCodeSearch } from '../components/ConceptCodeSearch'

const errorText = (cause: unknown) => cause instanceof Error ? cause.message : '학습 정보를 불러오지 못했습니다.'

export function ConceptsPage({ token }: { token: string }) {
  const [subjects, setSubjects] = useState<Subject[]>([])
  const [selected, setSelected] = useState<number | null>(null)
  const [map, setMap] = useState<ConceptMap | null>(null)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<'all' | 'remaining' | 'completed'>('all')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    listSubjects(token, controller.signal).then(list => {
      if (!controller.signal.aborted) {
        setSubjects(list)
        setSelected(current => list.some(s => s.subjectId === current) ? current : list[0]?.subjectId ?? null)
        if (list.length === 0) setLoading(false)
      }
    }).catch(cause => {
      if (!controller.signal.aborted) { setError(errorText(cause)); setLoading(false) }
    })
    return () => controller.abort()
  }, [token, attempt])
  useEffect(() => {
    if (selected === null) return
    const controller = new AbortController()
    loadMap(selected, token, controller.signal).then(data => {
      if (!controller.signal.aborted) { setMap(data); setError(''); setLoading(false) }
    }).catch(cause => {
      if (!controller.signal.aborted) { setError(errorText(cause)); setLoading(false) }
    })
    return () => controller.abort()
  }, [selected, token, attempt])

  function retry() { setError(''); setLoading(true); setAttempt(value => value + 1) }
  const matches = (c: { title: string; conceptCode: string; completed: boolean }) =>
    (c.title.toLowerCase().includes(query.trim().toLowerCase()) || c.conceptCode.toLowerCase().includes(query.trim().toLowerCase())) &&
    (filter === 'all' || (filter === 'completed' ? c.completed : !c.completed))
  const visibleCount = map?.areas.flatMap(a => a.units.flatMap(u => u.concepts)).filter(matches).length ?? 0
  const percentage = map && map.totalConcepts > 0 ? Math.round(map.completedConcepts / map.totalConcepts * 100) : 0
  return <div className="mx-auto max-w-6xl px-5 py-7 pb-16 sm:px-8">
    <header className="mb-8"><p className="text-xs font-bold tracking-[.2em] text-emerald-700">CONCEPT MAP</p><h1 className="mt-3 text-3xl font-extrabold tracking-tight sm:text-4xl">하나씩 이해하고, 연결해요.</h1><p className="mt-3 text-base leading-7 text-slate-600">개념을 선택해 설명과 예시를 읽고 학습을 완료해보세요.</p></header>
    <div className="mb-6 flex flex-wrap items-center gap-3"><span className="text-sm font-semibold text-slate-600">과목</span>{subjects.map(s => <button key={s.subjectId} onClick={() => { setLoading(true); setSelected(s.subjectId) }} disabled={selected === s.subjectId} className={'rounded-full border px-5 py-2.5 text-sm font-bold disabled:cursor-default disabled:opacity-100 ' + (selected === s.subjectId ? 'border-emerald-700 bg-emerald-700 text-white' : 'border-slate-200 bg-white text-slate-600')}>{s.name}</button>)}</div>
    {error && <div role="alert" className="mb-6 rounded-xl border border-red-200 bg-red-50 p-5 text-red-800"><p>{error}</p><button onClick={retry} className="mt-3 rounded-lg border border-red-300 px-4 py-2 text-sm font-bold">다시 시도</button></div>}
    {loading ? <p role="status" className="rounded-2xl bg-white p-8 text-slate-600">개념을 불러오고 있어요…</p> : !error && map ? <>
      <section className="mb-8 rounded-2xl border border-emerald-200 bg-white p-6 sm:p-8" aria-label="학습 진행률">
        <div className="flex flex-wrap items-end justify-between gap-4"><div><span className="text-sm font-semibold text-emerald-700">{map.name}</span><h2 className="mt-2 text-2xl font-bold">{map.completedConcepts === 0 ? '첫 개념부터 시작해보세요' : '차근차근 쌓이는 나의 지식'}</h2></div><p className="text-sm text-slate-500"><strong className="text-3xl text-emerald-700">{map.completedConcepts}</strong> / {map.totalConcepts}개 완료</p></div>
        <progress className="mt-5 h-2.5 w-full overflow-hidden rounded-full accent-emerald-600" value={map.completedConcepts} max={Math.max(map.totalConcepts, 1)} aria-label={'학습 진행률 ' + percentage + '%'} />
        <p className="mt-2 text-right text-sm text-slate-500">{percentage}% 완료</p>
      </section>
      <div className="mb-8 flex flex-wrap items-center gap-4">
        <label className="min-w-52 flex-1"><span className="sr-only">개념 이름 또는 코드 검색</span><input value={query} onChange={e => setQuery(e.target.value)} placeholder="개념 이름이나 코드로 검색" type="search" /></label>
        <div className="flex flex-wrap gap-2" aria-label="완료 상태 필터">{([['all', '전체'], ['remaining', '미학습'], ['completed', '완료']] as const).map(([value, label]) => <button key={value} aria-pressed={filter === value} onClick={() => setFilter(value)} className={'rounded-lg border px-4 py-3 text-sm font-semibold ' + (filter === value ? 'border-emerald-700 bg-emerald-50 text-emerald-800' : 'border-slate-200 bg-white text-slate-600')}>{label}</button>)}</div>
      </div>
      {visibleCount === 0 && <p role="status" className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-slate-600">조건에 맞는 개념이 없습니다.</p>}
      {map.areas.map(area => {
        const units = area.units.map(unit => ({ ...unit, concepts: unit.concepts.filter(matches) })).filter(u => u.concepts.length > 0)
        if (units.length === 0) return null
        return <section key={area.areaId} className="mb-10"><div className="mb-6 flex items-baseline gap-3"><span className="rounded-md bg-emerald-100 px-2 py-1 font-mono text-xs text-emerald-800">{area.areaCode}</span><h2 className="text-xl font-bold">{area.name}</h2></div>
          <div className="space-y-8 border-l-2 border-emerald-200 pl-4 sm:pl-7">{units.map(unit => <section key={unit.unitId}><h3 className="mb-4 text-base font-bold text-slate-700">{unit.name}<span className="ml-3 text-xs font-normal text-slate-500">{unit.unitCode}</span></h3><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{unit.concepts.map(c => <Link key={c.conceptId} to={'/concepts/' + c.conceptId} className={'group flex min-h-40 flex-col rounded-xl border bg-white p-5 transition hover:border-emerald-500 hover:shadow-sm ' + (c.completed ? 'border-emerald-300' : 'border-slate-200')}><div className="flex items-center justify-between gap-2"><span className="font-mono text-xs text-slate-500">{c.conceptCode}</span><span className={'text-xs font-semibold ' + (c.completed ? 'text-emerald-700' : 'text-slate-500')}>{c.completed ? '✓ 완료' : '미학습'}</span></div><h4 className="mt-3 text-base font-bold group-hover:text-emerald-800">{c.title}</h4><p className="mt-2 text-sm leading-6 text-slate-600">{c.summary}</p></Link>)}</div></section>)}</div>
        </section>
      })}
    </> : !error && <p className="rounded-xl bg-white p-8 text-slate-600">등록된 과목이 없습니다.</p>}
  </div>
}

export function ConceptDetailPage({ token, memberId }: { token: string; memberId: number }) {
  const { conceptId } = useParams()
  const id = Number(conceptId)
  const [detail, setDetail] = useState<ConceptDetail | null>(null)
  const [error, setError] = useState('')
  const [completionError, setCompletionError] = useState('')
  const [saving, setSaving] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    if (!Number.isSafeInteger(id) || id <= 0) return
    loadConcept(id, token, controller.signal).then(data => {
      if (!controller.signal.aborted) { setDetail(data); setError(''); setCompletionError('') }
    }).catch(cause => { if (!controller.signal.aborted) setError(errorText(cause)) })
    return () => controller.abort()
  }, [id, token, attempt])
  async function complete() {
    if (!detail || saving) return
    setSaving(true)
    setCompletionError('')
    try {
      const result = await completeConcept(detail.conceptId, token)
      setDetail(current => current && current.conceptId === result.conceptId ? { ...current, ...result } : current)
    } catch (cause) { setCompletionError(errorText(cause)) }
    finally { setSaving(false) }
  }
  const invalidId = !Number.isSafeInteger(id) || id <= 0
  return <div className="mx-auto max-w-4xl px-5 py-7 pb-16 sm:px-8">
    <Link to="/concepts" className="inline-block text-sm font-semibold text-emerald-700 underline underline-offset-4">개념맵으로 돌아가기</Link>
    {error || invalidId ? <div className="mt-8 rounded-xl bg-red-50 p-6 text-red-800" role="alert"><p>{invalidId ? '올바르지 않은 개념 주소입니다.' : error}</p>{!invalidId && <button className="mt-4 rounded-lg border border-red-300 px-4 py-2 text-sm font-bold" onClick={() => { setError(''); setDetail(null); setAttempt(a => a + 1) }}>다시 시도</button>}</div> : detail?.conceptId !== id ? <p className="mt-8" role="status">개념을 불러오고 있어요…</p> : <>
      <header className="py-8"><p className="text-sm text-slate-500">{detail.subjectName} / {detail.areaName} / {detail.unitName}</p><span className="mt-5 inline-block rounded-md bg-emerald-100 px-3 py-1 font-mono text-xs text-emerald-800">{detail.conceptCode}</span><h1 className="mt-4 text-3xl font-extrabold leading-tight tracking-tight sm:text-4xl">{detail.title}</h1><p className="mt-4 text-lg leading-8 text-slate-600">{detail.summary}</p></header>
      <article className="space-y-8 rounded-2xl border border-slate-200 bg-white p-6 sm:p-9">
        <section><h2 className="mb-4 text-xl font-bold">개념 이해하기</h2><div className="space-y-5 text-base leading-8 text-slate-700">{detail.content.split('\n').filter(Boolean).map((paragraph, i) => <p key={i}>{paragraph}</p>)}</div></section>
        <section><h2 className="mb-4 text-xl font-bold">예시로 살펴보기</h2><pre className="overflow-x-auto rounded-xl bg-slate-900 p-5 text-sm leading-7 text-emerald-100" tabIndex={0} aria-label="학습 예시"><code>{detail.example}</code></pre></section>
        <section className="rounded-xl border border-amber-200 bg-amber-50 p-5"><h2 className="mb-2 text-base font-bold text-amber-900">DBMS별 차이와 주의사항</h2><p className="text-sm leading-7 text-amber-950">{detail.dialectNote}</p></section>
        <footer><button className="w-full rounded-xl bg-emerald-700 px-5 py-4 text-base font-bold text-white hover:bg-emerald-800 disabled:cursor-default disabled:bg-emerald-100 disabled:text-emerald-800 disabled:opacity-100" disabled={saving || detail.completed} onClick={complete}>{saving ? '학습 기록을 저장하고 있어요…' : detail.completed ? '✓ 학습 완료' : '이 개념 학습 완료하기'}</button>
        {detail.completedAt && <p className="mt-3 text-center text-sm text-emerald-700" role="status">{new Date(detail.completedAt).toLocaleString('ko-KR')}에 학습을 완료했어요.</p>}
        {completionError && <p className="mt-3 text-sm text-red-700" role="alert">{completionError}</p>}</footer>
      </article>
      <section className="mt-6 rounded-2xl border border-emerald-200 bg-white p-6"><h2 className="text-lg font-bold">내 코드와 연결하기</h2><p className="mt-2 text-sm leading-7 text-slate-600">공개 저장소에서 이 개념이 쓰인 코드를 찾아보세요.</p><ConceptCodeSearch key={detail.conceptCode} token={token} memberId={memberId} conceptCode={detail.conceptCode} /></section>
      <p className="mt-6 text-sm leading-7 text-slate-500">학습 콘텐츠는 초안이며 검토 후 보완됩니다.</p>
      <details className="mt-4 text-sm text-slate-600"><summary className="cursor-pointer">학습 참고 문서</summary><div className="mt-3 flex flex-col gap-3"><a className="underline" href="https://dev.mysql.com/doc/refman/8.0/en/select.html" target="_blank" rel="noreferrer">MySQL 8.0 공식 문서</a><a className="underline" href="https://www.postgresql.org/docs/18/queries-table-expressions.html" target="_blank" rel="noreferrer">PostgreSQL 그룹화 문서</a><a className="underline" href="https://docs.oracle.com/en/database/oracle/oracle-database/19/sqlrf/SELECT.html" target="_blank" rel="noreferrer">Oracle SELECT·PIVOT 문서</a></div></details>
    </>}
  </div>
}
