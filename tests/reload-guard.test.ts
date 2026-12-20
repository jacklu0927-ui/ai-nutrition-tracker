import {afterEach,expect,it,vi} from 'vitest'
import {activateWaitingWorker,beginReloadOperation,reloadStatus} from '../src/reload-guard'

afterEach(() => vi.unstubAllGlobals())

it('R27 多筆儲存尚未完成時維持重新載入限制', () => {
  expect(reloadStatus()).toBe('clean')
  const finishFirst = beginReloadOperation()
  const finishSecond = beginReloadOperation()
  expect(reloadStatus()).toBe('busy')
  finishFirst()
  expect(reloadStatus()).toBe('busy')
  finishSecond()
  expect(reloadStatus()).toBe('clean')
})

it('R27 只要求一次 worker 啟用，忽略未換 controller 的事件並移除監聽', async () => {
  vi.stubGlobal('window',{setTimeout,clearTimeout})
  const previous = {}
  const container = Object.assign(new EventTarget(),{controller:previous})
  const remove = vi.spyOn(container,'removeEventListener')
  const postMessage = vi.fn(() => {
    container.dispatchEvent(new Event('controllerchange'))
    expect(remove).not.toHaveBeenCalled()
    container.controller = {}
    container.dispatchEvent(new Event('controllerchange'))
    container.dispatchEvent(new Event('controllerchange'))
  })
  Object.assign(container,{getRegistration:async () => ({active:previous,waiting:{postMessage}})})
  await activateWaitingWorker(container as unknown as ServiceWorkerContainer)
  expect(postMessage).toHaveBeenCalledExactlyOnceWith({type:'SKIP_WAITING'})
  expect(remove).toHaveBeenCalledTimes(1)
})
