import { bodyLabels, displayUnit, keys, names } from './domain'

export const MAX_TEXT = 10 * 1024 * 1024
export async function readFile(file: File, limit = MAX_TEXT) {
  if (file.size > limit) throw Error('檔案大小超過限制')
  return file.text()
}
export function download(name: string, content: string, mime = 'application/json') {
  const url = URL.createObjectURL(new Blob([content], {type: mime + ';charset=utf-8'}))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000)
}
export async function clipboardWrite(text: string) {
  if (!navigator.clipboard?.writeText) throw Error('無法寫入剪貼簿，請手動複製文字')
  await navigator.clipboard.writeText(text)
}
export async function clipboardRead() {
  try { return await navigator.clipboard.readText() }
  catch { throw Error('無法讀取剪貼簿，請長按文字欄後手動貼上') }
}
export function csv(rows: Record<string, unknown>[], columns?: string[]) {
  const fields = columns ?? [...new Set(rows.flatMap(row => Object.keys(row)))]
  function escape(value: unknown) {
    let text = value == null ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value)
    if (typeof value === 'string' && (/^\s*[=+\-@\uFF1D\uFF0B\uFF0D\uFF20]/u.test(text) || /^[\t\r\n]/.test(text))) text = "'" + text
    return '"' + text.replace(/"/g, '""') + '"'
  }
  return '\uFEFF' + [fields.map(escape), ...rows.map(row => fields.map(key => escape(row[key])))].map(row => row.join(',')).join('\r\n')
}
export async function compress(file: File) {
  if (file.size > 30 * 1024 * 1024) throw Error('照片原檔上限為 30 MB')
  if (!file.type.startsWith('image/') || file.type === 'image/svg+xml') throw Error('請選擇點陣圖片')
  const src = URL.createObjectURL(file)
  const img = new Image()
  img.src = src
  try {
    await img.decode()
    if (!img.naturalWidth || !img.naturalHeight) throw Error('無法取得照片尺寸')
    const ratio = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(img.naturalWidth * ratio))
    canvas.height = Math.max(1, Math.round(img.naturalHeight * ratio))
    const context = canvas.getContext('2d')
    if (!context) throw Error('無法處理照片')
    context.fillStyle = '#fff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(img, 0, 0, canvas.width, canvas.height)
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(Error('無法壓縮照片')), 'image/jpeg', 0.9))
  } catch {
    throw Error('無法處理這張照片，請改用此瀏覽器支援的 JPEG 或 PNG')
  } finally {
    URL.revokeObjectURL(src)
  }
}

export function chineseCsv(rows: Record<string,unknown>[]) {
  const labels: Record<string,string> = {kind:'類型',date:'日期',time:'時間',food:'食物名稱',meal:'餐別',quantity:'份量',unit:'單位',source:'資料來源',notes:'備註',advice:'飲食建議',status:'記錄狀態',estimated:'估算值',...bodyLabels}
  for (const key of keys) labels[key] = names[key] + '（' + displayUnit(key) + '）'
  return csv(rows.map(row => Object.fromEntries(Object.entries(row).map(([key,val]) => [labels[key] ?? key,val]))), rows.length ? undefined : ['日期'])
}
