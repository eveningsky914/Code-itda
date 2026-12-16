import { expect, test } from '@playwright/test'

const code = [
  '    // 한글 주석과 원본 공백',
  '    var rows = jdbc.queryForList("""',
  '        SELECT src.id, src.name, COALESCE(SUM(n.view_count), 0) AS total_views, COUNT(*) AS articles',
  '        FROM news_source src',
  '        LEFT JOIN news_article n ON n.source_id = src.id',
  '        WHERE n.published_at >= :start',
  '        GROUP BY src.id, src.name',
  '        HAVING COUNT(n.id) >= :minimum',
  '        ORDER BY articles DESC, src.id',
  '        """, args);',
  '',
  '    String label = "뉴스 <script> & 집계";',
  '    return rows;',
].join('\r\n') + '\r\n'

test('검색 결과의 원문 복사, 줄 번호, 줄바꿈과 펼치기', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async (value: string) => { document.body.dataset.copied = value } },
    })
  })
  const file = { repository: 'example/news', path: 'src/뉴스 집계/StatisticsQueries.java', commit: 'a12345' }
  const match = { chunk: { ...file, code, startLine: 121, endLine: 133 }, score: 0.92, verdict: { relevant: true, uncertain: false, explanation: '출처별 집계' } }
  await page.route('**/api/v1/**', route => {
    const path = new URL(route.request().url()).pathname.slice('/api/v1'.length)
    const respond = (data: unknown) => route.fulfill({ json: { data } })
    if (path === '/auth/refresh') return respond({ accessToken: 'test', expiresIn: 900 })
    if (path === '/members/me') return respond({ memberId: 42, nickname: '테스트' })
    if (path === '/concepts/1') return respond({ conceptId: 1, conceptCode: 'DB-01', content: '집계', title: 'GROUP BY' })
    if (path === '/mycode/options') return respond({ concepts: [], capabilities: { mockModel: 'local', externalModel: 'openai:test', externalAvailable: true, maxFiles: 200, realChunkLimit: 300 } })
    if (path === '/mycode/repositories') return respond([{ ...file, id: 1, modelKey: 'openai:test', branch: 'main', root: '/', analyzedAt: '2026-01-01' }])
    if (path === '/mycode/analyses/1/reanalyze') {
      expect(route.request().postDataJSON()).toEqual({ external: true, consent: true })
      return respond({ ...file, id: 1, modelKey: 'openai:test', branch: 'main', root: '/', analyzedAt: '2026-01-01' })
    }
    if (path === '/mycode/search') return respond({ candidates: [], keywordCandidates: [], verified: [match], mode: 'real' })
    return route.fulfill({ status: 404 })
  })
  await page.goto('/mycode')
  const retry = page.getByRole('button', { name: '재분석' })
  await expect(retry).toBeDisabled()
  await expect(page.getByText('로컬 검색')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: '개념 검색' })).toHaveCount(0)
  await expect(page.getByRole('link', { name: '개념맵', exact: true }).first()).toHaveAttribute('href', '/concepts')
  // All API requests are intercepted on this isolated test origin.
  await page.evaluate(() => localStorage.setItem('codeitda.mycode.openai-consent.42', 'yes'))
  await page.reload()
  await retry.click()
  await expect(page.locator('.mc-status')).toContainText('분석 완료')
  await page.goto('/concepts/1')
  await page.getByRole('button', { name: '내 코드 검색' }).click()
  const viewer = page.locator('.cv')
  const pre = viewer.locator('pre')
  await expect(viewer.locator('.cv-row')).toHaveCount(12)
  await expect(viewer.locator('.cv-number').first()).toHaveText('121')
  await expect(viewer.locator('.cv-source').first()).toHaveText('// 한글 주석과 원본 공백')
  expect(await viewer.locator('.cv-source').nth(2).textContent()).toMatch(/^ {4}SELECT/)
  await expect(viewer.locator('.keyword').filter({ hasText: 'SELECT' })).toBeVisible()
  await expect(viewer.locator('a')).toHaveAttribute('href', /%20.*StatisticsQueries.java#L121-L133$/)
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 900 })
    await viewer.scrollIntoViewIfNeeded()
    await page.evaluate(() => document.fonts.ready)
    expect(await pre.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    await viewer.screenshot({ path: test.info().outputPath('code-' + width + '.png') })
  }
  await viewer.getByText('줄바꿈').click()
  expect(await pre.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true)
  await viewer.getByText('원문 복사').click()
  await expect(viewer.getByRole('status')).toContainText('복사했어요')
  expect(await page.evaluate(() => document.body.dataset.copied)).toBe(code)
  await viewer.getByText('나머지 1줄 펼치기').click()
  await expect(viewer.locator('.cv-number').last()).toHaveText('133')
  await viewer.getByText('접기').click()
  await expect(viewer.locator('.cv-row')).toHaveCount(12)
  await expect(page.getByText('출처별 집계')).toBeVisible()
})
