import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, type Page } from '@playwright/test'

const serverDir = fileURLToPath(new URL('../../server/', import.meta.url))

/** Reads server/.env.test (synthetic test users, never the development ones). */
export function testEnv(): Record<string, string> {
  const text = readFileSync(`${serverDir}.env.test`, 'utf8')
  const env: Record<string, string> = {}
  for (const line of text.split(/\r?\n/)) {
    const match = /^([A-Z_]+)=(.*)$/.exec(line)
    if (match) env[match[1] as string] = (match[2] as string).replace(/^"|"$/g, '')
  }
  if (!/_test\?/.test(env.DATABASE_URL ?? '')) throw new Error('server/.env.test must point at a *_test database')
  return env
}

/** Runs the local inbound adapter (as a provider webhook would) against the test database. */
export function ingestFixture(name: string): { result: string; ticketId: number } {
  const out = execFileSync(
    process.execPath,
    ['--env-file=.env.test', '--import', 'tsx', 'src/scripts/ingest.ts', `fixtures/emails/${name}.json`],
    { cwd: serverDir, encoding: 'utf8' },
  )
  const line = out.split('\n').find((l) => l.startsWith('{'))
  if (!line) throw new Error(`No result from ingest: ${out}`)
  return JSON.parse(line) as { result: string; ticketId: number }
}

export function mockMailLines(file: string): { outboxId: number; providerMessageId: string }[] {
  try {
    return readFileSync(`${serverDir}${file}`, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l) as { outboxId: number; providerMessageId: string })
  } catch {
    return []
  }
}

export async function signIn(page: Page, email: string, password: string) {
  await page.goto('/login')
  await page.getByLabel('דוא״ל').fill(email)
  await page.getByLabel('סיסמה').fill(password)
  await page.getByRole('button', { name: 'כניסה' }).click()
  await expect(page.getByRole('heading', { name: 'לוח בקרה' })).toBeVisible()
}

export async function signOut(page: Page) {
  await page.getByRole('button', { name: 'יציאה' }).click()
  await expect(page).toHaveURL(/\/login$/)
}

export const shot = (page: Page, name: string) =>
  page.screenshot({ path: fileURLToPath(new URL(`../../docs/screenshots/e2e-${name}.png`, import.meta.url)), fullPage: true })
