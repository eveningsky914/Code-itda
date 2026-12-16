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
  await page.locator('[name=email]').fill(email)
  await page.locator('[name=password]').fill(password)
  await page.locator('form button[type=submit]').click()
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
  const concepts = page.getByLabel('데이터베이스 개념')
  await concepts.selectOption('DB-02-03-03')
  await expect(concepts).toHaveValue('DB-02-03-03')
  await expect(concepts.locator('option')).toHaveCount(31)
  const includeDescription = page.getByRole('checkbox', { name: '개념 설명과 함께 검색' })
  expect((await includeDescription.boundingBox())?.width).toBeLessThanOrEqual(22)

  await page.getByLabel('공개 GitHub URL').fill('spring-projects/spring-petclinic')
  await page.getByRole('button', { name: '브랜치 조회' }).click()
  await page.getByLabel('디렉터리 경로').fill('/src/main/resources/db/h2')
  await page.getByRole('button', { name: '경로 열기' }).click()
  await page.getByRole('button', { name: '이 디렉터리 선택' }).click()
  await page.getByRole('button', { name: '분석 시작' }).click()
  await expect(page.locator('.mc-repos')).toContainText('/src/main/resources/db/h2', { timeout: 45_000 })
  await page.getByRole('button', { name: '관련 코드 검색' }).click()
  const evidence = page.locator('.mc-results a[href*="github.com"]')
  await expect(evidence.first()).toHaveAttribute('href', /\/blob\/[a-f0-9]{40}\/src\/main\/resources\/db\/h2\/.*#L/)
  await checkLayout(page)
  const fixtureLine = 'SELECT ' + 'very_long_column_name, '.repeat(55) + 'id FROM demo;'
  const fixturePath = 'src/' + 'very-long-github-directory-name/'.repeat(12) + 'schema.sql'
  await page.route('**/api/v1/mycode/search', async route => {
    const original = await route.fetch()
    const result = await original.json()
    const match = [...result.data.verified, ...result.data.candidates, ...result.data.keywordCandidates][0]
    match.chunk.path = fixturePath
    match.chunk.code = fixtureLine
    result.data.verified = [match]
    await route.fulfill({ response: original, json: result })
  }, { times: 1 })
  await page.getByRole('button', { name: '관련 코드 검색' }).click()
  await expect(page.locator('.mc-match .cv-source').first()).toHaveText(fixtureLine)
  await checkLayout(page)
  await page.locator('.mc-match').first().getByText('줄바꿈').click()
  expect(await page.locator('.mc-match pre').first().evaluate(element => element.scrollWidth > element.clientWidth)).toBe(true)
  await page.locator('.mc-results').scrollIntoViewIfNeeded()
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
