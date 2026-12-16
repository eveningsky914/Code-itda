import { useId, useState, type ReactNode } from 'react'
import { Highlight, Prism, themes } from 'prism-react-renderer'
import './CodeViewer.css'

type Chunk = {
  repository: string
  commit: string
  path: string
  startLine: number
  endLine: number
  code: string
}

const previewSize = 12
const theme = {
  ...themes.nightOwl,
  styles: [...themes.nightOwl.styles, { types: ['comment'], style: { color: '#a0bad1' } }],
}
const languages = new Map(Object.entries({
  java: 'java', sql: 'sql', py: 'python', js: 'javascript', jsx: 'jsx',
  ts: 'typescript', tsx: 'tsx', kt: 'kotlin', json: 'json', css: 'css',
  html: 'markup', xml: 'markup', yaml: 'yaml', yml: 'yaml', go: 'go',
}))

// Java chunks can begin halfway through a SQL text block.
Prism.languages.java = Prism.languages.extend('clike', {
  keyword: /\b(?:abstract|boolean|break|byte|case|catch|char|class|const|continue|default|do|double|else|enum|extends|final|finally|float|for|if|implements|import|instanceof|int|interface|long|native|new|package|private|protected|public|record|return|short|static|super|switch|synchronized|this|throw|throws|try|var|void|while|yield)\b/,
})
Prism.languages.insertBefore('java', 'string', {
  'sql-block': {
    pattern: /^(?:[ \t]*(?:SELECT|FROM|WHERE|(?:LEFT |RIGHT |INNER |OUTER )?JOIN|ON|GROUP BY|ORDER BY|HAVING|UNION|AND|OR|LIMIT|WITH|INSERT INTO|UPDATE|DELETE FROM|COALESCE|COUNT|SUM|AVG)\b[^\r\n]*)/im,
    inside: Prism.languages.sql,
  },
})

function displayCode(source: string) {
  const lines = source.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n')
  const content = lines.filter(line => line.trim())
  let prefix = content[0]?.match(/^[ \t]*/)?.[0] ?? ''
  for (const line of content) {
    while (!line.startsWith(prefix)) prefix = prefix.slice(0, -1)
    if (!prefix) break
  }
  return lines.map(line => line.trim() ? line.slice(prefix.length) : '').join('\n')
}

export function CodeViewer({ chunk, badge }: { chunk: Chunk; badge?: ReactNode }) {
  const [wrap, setWrap] = useState(true)
  const [expanded, setExpanded] = useState(false)
  const [feedback, setFeedback] = useState('')
  const id = useId()
  const file = chunk.path.split('/').at(-1) ?? chunk.path
  const language = languages.get(file.split('.').at(-1)?.toLowerCase() ?? '') ?? 'plain'
  const range = 'L' + chunk.startLine + (chunk.endLine === chunk.startLine ? '' : '-L' + chunk.endLine)
  const href = 'https://github.com/' + chunk.repository + '/blob/' + chunk.commit + '/'
    + chunk.path.split('/').map(encodeURIComponent).join('/') + '#' + range

  async function copy() {
    try {
      await navigator.clipboard.writeText(chunk.code)
      setFeedback('원문을 복사했어요.')
    } catch {
      setFeedback('복사할 수 없어요. 브라우저의 클립보드 권한을 확인해 주세요.')
    }
  }

  return <div className="cv">
    <div className="cv-heading">
      <a href={href} target="_blank" rel="noreferrer" title={chunk.path}>
        {file} <span>{range} ↗</span>
      </a>
      {badge}
    </div>
    <details><summary>{chunk.repository} · 파일 경로</summary><div>{chunk.path}</div></details>
    <div className="cv-frame">
      <div className="cv-tools">
        <span>{language === 'plain' ? 'TEXT' : language.toUpperCase()}</span>
        <button type="button" aria-pressed={wrap} onClick={() => setWrap(!wrap)}>줄바꿈</button>
        <button type="button" onClick={copy}>원문 복사</button>
      </div>
      <Highlight code={displayCode(chunk.code)} language={language} theme={theme}>
        {({ tokens, getTokenProps }) => <>
          <pre id={id} tabIndex={0} aria-label={file + ' ' + range} className={wrap ? 'cv-wrap' : ''}>
            <code>{tokens.slice(0, expanded ? undefined : previewSize).map((line, index) =>
              <span className="cv-row" key={index}>
                <span className="cv-number" aria-hidden="true">{chunk.startLine + index}</span>
                <span className="cv-source">{line.map((token, i) =>
                  <span key={i} {...getTokenProps({ token })} />
                )}</span>
              </span>
            )}</code>
          </pre>
          {tokens.length > previewSize && <button type="button" className="cv-more" aria-expanded={expanded}
            aria-controls={id} onClick={() => setExpanded(!expanded)}>
            {expanded ? '접기' : '나머지 ' + (tokens.length - previewSize) + '줄 펼치기'}
          </button>}
        </>}
      </Highlight>
    </div>
    <div role="status">{feedback}</div>
  </div>
}
