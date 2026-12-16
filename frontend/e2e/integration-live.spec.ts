import { randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

const password = 'Local-fixture-' + randomUUID()

async function checkLayout(page: Page) {
  for (const width of [360, 390, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    const nav = page.getByRole('navigation', { name: '하단 메뉴' })
    await expect(nav).toBeVisible()
    const bounds = await nav.boundingBox()
    expect(bounds && bounds.y + bounds.height).toBeLessThanOrEqual(900)
  }
  await page.setViewportSize({ width: 390, height: 900 })
}

test('회원가입 → 개념 → 퀴즈·복습 → MyCode → 통계 → 로그아웃', async ({ page, browser }, info) => {
  test.skip(process.env.CODEITDA_LIVE_E2E !== '1', 'Run against a dedicated local MySQL schema')
  test.setTimeout(120_000)
  page.setDefaultTimeout(12_000)
  await page.setViewportSize({ width: 390, height: 900 })
  const email = randomUUID() + '@example.com'
  await page.goto('/signup')
  await page.locator('[name=nickname]').fill('통합테스트')
  await page.locator('[name=email]').fill(email)
  await page.locator('[name=password]').fill(password)
  await page.locator('[name=passwordConfirmation]').fill(password)
  await page.locator('form button[type=submit]').click()
  await page.waitForURL('**/signup')
  await expect(page.getByText(/가입이 완료/)).toBeVisible()
  await page.goto('/login')
  const loginResponse = page.waitForResponse('**/api/v1/auth/login')
  await page.locator('[name=email]').fill(email)
  await page.locator('[name=password]').fill(password)
  await page.locator('form button[type=submit]').click()
  const login = await (await loginResponse).json()
  await expect(page.getByRole('heading', { name: '오늘의 CS 학습' })).toBeVisible()
  await checkLayout(page)

  await page.getByRole('navigation', { name: '하단 메뉴' }).getByRole('link', { name: '개념맵' }).click()
  const ddl = page.getByRole('link').filter({ hasText: 'DB-02-03-03' })
  await ddl.click()
  await page.getByRole('button', { name: '이 개념 학습 완료하기' }).click()
  await expect(page.getByRole('button', { name: /학습 완료$/ })).toBeDisabled()
  await page.getByRole('button', { name: '내 코드 검색' }).click()
  await expect(page.getByRole('alert')).toContainText('OpenAI')
  await page.goto('/mycode')
  await expect(page.getByRole('heading', { name: '개념 검색' })).toHaveCount(0)
  await expect(page.getByText('로컬 검색')).toHaveCount(0)
  await page.getByLabel('공개 GitHub URL').fill('spring-projects/spring-petclinic')
  await page.getByRole('button', { name: '브랜치 조회' }).click()
  await page.getByLabel('디렉터리 경로').fill('/src/main/resources/db/h2')
  await page.getByRole('button', { name: '경로 열기' }).click()
  await page.getByRole('button', { name: '이 디렉터리 선택' }).click()
  await expect(page.getByRole('button', { name: '분석 시작' })).toBeDisabled()
  await checkLayout(page)
  // Exercise the test-only local indexing path without sending code to OpenAI.
  const headers = { 'X-CodeItda-Request': 'web' }
  const apiHeaders = { ...headers, Authorization: 'Bearer ' + login.data.accessToken }
  const analysis = await page.request.post('/api/v1/mycode/analyses', { headers: apiHeaders,
    data: { repository: 'spring-projects/spring-petclinic', root: '/src/main/resources/db/h2', external: false } })
  expect(analysis.ok()).toBeTruthy()
  const analysisId = (await analysis.json()).data.id
  const search = await page.request.post('/api/v1/mycode/search', { headers: apiHeaders,
    data: { analysisIds: [analysisId], conceptCode: 'DB-02-03-03', external: false } })
  expect(search.ok()).toBeTruthy()
  const matches = (await search.json()).data
  expect([...matches.verified, ...matches.candidates, ...matches.keywordCandidates].some(
    item => item.chunk.path.startsWith('src/main/resources/db/h2/') && /^[a-f0-9]{40}$/.test(item.chunk.commit)
  )).toBeTruthy()
  await page.screenshot({ path: info.outputPath('mycode-390.png') })

  await page.getByRole('navigation', { name: '하단 메뉴' }).getByRole('link', { name: '메인' }).click()
  await page.getByRole('button', { name: '학습 시작' }).click()
  await page.waitForURL(/\/quiz\/\d+$/)
  const session = new URL(page.url()).pathname
  await expect(page.getByRole('radio')).toHaveCount(4)
  await checkLayout(page)
  await page.screenshot({ path: info.outputPath('quiz-390.png') })
  await page.locator('label').filter({ has: page.getByRole('radio') }).first().click()
  await expect(page.getByRole('radio').first()).toBeChecked()
  await page.locator('form button[type=submit]').click()
  await page.waitForURL(/\/explanations\/1$/)
  await page.reload()
  const myCode = page.getByRole('button', { name: /MyCode에서 관련 코드 보기/ })
  await checkLayout(page)
  await page.screenshot({ path: info.outputPath('explanation-390.png') })
  await myCode.click()
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('OpenAI')
  await page.getByRole('button', { name: '닫기' }).click()
  await page.getByRole('navigation', { name: '하단 메뉴' }).getByRole('link', { name: '메인' }).click()
  await page.getByRole('link', { name: '학습 이어하기' }).click()
  await expect(page).toHaveURL(new RegExp(session + '$'))
  await page.getByRole('button', { name: '학습 종료', exact: true }).click()
  await page.getByRole('button', { name: '종료하기' }).click()
  await expect(page).toHaveURL(/\/result$/)
  await page.goto('/reviews')
  await expect(page.getByRole('heading', { name: '복습 일정' })).toBeVisible()
  await expect(page.getByText('복습 예정', { exact: true }).locator('..')).toContainText('1문제')
  await page.getByRole('navigation', { name: '하단 메뉴' }).getByRole('link', { name: '통계' }).click()
  await expect(page.getByRole('region', { name: '문제풀이 통계' })).toContainText('1문제')
  await expect(page.getByRole('region', { name: '전체 학습 요약' })).toContainText('1 / 30개 완료')

  const other = await browser.newContext({ baseURL: new URL(page.url()).origin })
  try {
    const headers = { 'X-CodeItda-Request': 'web' }
    const data = { email: randomUUID() + '@example.com', password, nickname: '격리테스트' }
    expect((await other.request.post('/api/v1/auth/signup', { headers, data })).status()).toBe(201)
    const signIn = await other.request.post('/api/v1/auth/login', { headers, data })
    const bearer = { Authorization: 'Bearer ' + (await signIn.json()).data.accessToken }
    expect((await other.request.get('/api/v1/learning/sessions/' + session.split('/').at(-1), { headers: bearer })).status()).toBe(404)
    const analyses = await other.request.get('/api/v1/mycode/repositories', { headers: bearer })
    expect((await analyses.json()).data).toEqual([])
  } finally {
    await other.close()
  }

  await page.getByRole('navigation', { name: '하단 메뉴' }).getByRole('link', { name: '설정' }).click()
  await page.getByRole('button', { name: '로그아웃' }).click()
  await expect(page).toHaveURL(/\/login$/)
  await page.goto('/mycode?conceptCode=DB-02-03-03')
  await expect(page).toHaveURL(/\/login$/)
})
