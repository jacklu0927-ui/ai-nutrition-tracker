import { useLayoutEffect, useRef } from 'react'

const drafts = new Set<symbol>()
let operations = 0
let approvedReload = false

export function useReloadDraft(dirty:boolean) {
  const token = useRef(Symbol())
  useLayoutEffect(() => {
    if (!dirty) return
    const current = token.current
    drafts.add(current)
    return () => {drafts.delete(current)}
  },[dirty])
}
export function beginReloadOperation() {
  operations++
  return () => {operations--}
}

export function reloadStatus() {
  return operations > 0 ? 'busy' : drafts.size ? 'dirty' : 'clean'
}

export function isApprovedReload() {
  return approvedReload
}

export function reloadPage() {
  approvedReload = true
  try {window.location.reload()} catch (error) {
    approvedReload = false
    throw error
  }
}

export async function activateWaitingWorker(serviceWorker:ServiceWorkerContainer) {
  const registration = await serviceWorker.getRegistration()
  if (!registration?.active) throw Error('找不到 App 更新')
  const waiting = registration.waiting
  if (!waiting) return // Another window may already have activated the update.
  const previous = serviceWorker.controller
  await new Promise<void>((resolve,reject) => {
    let settled = false
    const finish = (error?:unknown) => {
      if (settled) return
      settled = true
      window.clearTimeout(timeout)
      serviceWorker.removeEventListener('controllerchange',changed)
      if (error) reject(error)
      else resolve()
    }
    const changed = () => {
      if (serviceWorker.controller && serviceWorker.controller !== previous) finish()
    }
    const timeout = window.setTimeout(() => finish(Error('更新逾時')),10000)
    serviceWorker.addEventListener('controllerchange',changed)
    try {waiting.postMessage({type:'SKIP_WAITING'});changed()} catch (error) {finish(error)}
  })
}
