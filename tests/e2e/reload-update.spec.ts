import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {extname,resolve,sep} from 'node:path'
import {expect,test} from '@playwright/test'

test.beforeEach(async ({context}) => {
  await context.addInitScript(() => {
    const key = 'nutrition-onboarding-personalization-1'
    if (localStorage.getItem(key) == null) localStorage.setItem(key,JSON.stringify('completed'))
  })
})

test('R27 隔離 Service Worker 更新保護設定草稿及已儲存資料', async ({page,context}) => {
  const root = resolve('dist')
  let revision = 1
  const mime:Record<string,string> = {'.js':'application/javascript','.html':'text/html','.css':'text/css','.png':'image/png','.webmanifest':'application/manifest+json'}
  const server = createServer(async (req,res) => {
    const pathname = new URL(req.url ?? '/','http://localhost').pathname
    const file = resolve(root,pathname === '/nutrition/' ? 'index.html' : pathname.replace(/^\/nutrition\//,''))
    if (!file.startsWith(root + sep)) {res.writeHead(404).end();return}
    try {
      const body = await readFile(file)
      res.setHeader('Content-Type',mime[extname(file)] ?? 'application/octet-stream')
      if (pathname === '/nutrition/sw.js') {
        res.setHeader('Cache-Control','no-cache')
        res.end(Buffer.concat([body,Buffer.from('\n// isolated worker revision ' + revision)]))
      } else res.end(body)
    } catch {res.writeHead(404).end()}
  })
  await new Promise<void>(resolve => server.listen(0,'127.0.0.1',resolve))
  try {
    const address = server.address()
    if (!address || typeof address === 'string') throw Error('No test server address')
    const url = 'http://127.0.0.1:' + address.port + '/nutrition/'
    await page.goto(url)
    const button = (name:string) => page.getByRole('button',{name,exact:true})
    await button('手動新增飲食').click()
    await page.getByLabel('食物名稱').fill('更新後保留的測試食物')
    await button('儲存飲食').click()
    await expect(button('手動新增飲食')).toBeVisible()
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)
    await page.goto(url+'#settings/profile')
    await button('編輯個人資料').click()
    const age = page.getByLabel(/年齡/)
    await age.fill('43')
    let loads = 0
    page.on('load',() => loads++)
    const update = button('更新並重新載入')
    const waitForUpdate = async () => {
      await page.evaluate(async () => {(await navigator.serviceWorker.getRegistration())?.update().catch(() => {})})
      await expect(update).toBeVisible({timeout:15000})
    }
    revision++
    await waitForUpdate()
    await update.click()
    const confirm = page.getByRole('dialog',{name:'尚有未儲存的內容'})
    await expect(confirm).toBeVisible()
    await confirm.getByRole('button',{name:'取消',exact:true}).click()
    await expect(age).toHaveValue('43')
    expect(loads).toBe(0)
    const other = await context.newPage()
    await other.goto(url)
    await other.getByRole('button',{name:'更新並重新載入',exact:true}).click()
    await expect(other.getByRole('button',{name:'更新並重新載入',exact:true})).toBeHidden()
    await expect(age).toHaveValue('43')
    expect(loads).toBe(0)
    await other.close()
    await update.click()
    await Promise.all([page.waitForEvent('load'),confirm.getByRole('button',{name:'仍要更新',exact:true}).click()])
    expect(loads).toBe(1)
    await expect(button('編輯個人資料')).toBeVisible()
    await button('編輯個人資料').click()
    await expect(age).toHaveValue('')
    await age.fill('45')
    await button('儲存設定').click()
    await expect(page.getByText('設定已儲存',{exact:true})).toBeVisible()
    revision++
    await waitForUpdate()
    await Promise.all([page.waitForEvent('load'),update.click()])
    expect(loads).toBe(2)
    await button('編輯個人資料').click()
    await expect(age).toHaveValue('45')
    await page.getByRole('link',{name:'首頁',exact:true}).filter({visible:true}).click()
    await expect(page.getByRole('button',{name:/更新後保留的測試食物/})).toBeVisible()
  } finally {
    await context.close()
    await new Promise<void>(resolve => server.close(() => resolve()))
  }
})
