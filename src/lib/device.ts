export const isStandalone = () =>
  matchMedia('(display-mode: standalone)').matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true

const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent)

const GUIDE_KEY = 'install-guide-dismissed'

/** iPhoneのSafariのタブで開いているとき、ホーム画面への追加を案内する */
export const needsInstallGuide = () =>
  isIos() && !isStandalone() && sessionStorage.getItem(GUIDE_KEY) === null

export const dismissInstallGuide = () => sessionStorage.setItem(GUIDE_KEY, '1')

export type PersistState = 'granted' | 'denied' | 'unsupported'

export async function requestPersist(): Promise<PersistState> {
  if (!navigator.storage?.persist) return 'unsupported'
  try {
    return (await navigator.storage.persisted()) || (await navigator.storage.persist()) ? 'granted' : 'denied'
  } catch {
    return 'unsupported'
  }
}

/** 共有シートで保存する。使えなければダウンロードにする。取りやめたら false */
export async function saveFile(file: File): Promise<boolean> {
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] })
      return true
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return false
      // 共有できない環境では、下のダウンロードに切り替える
    }
  }
  const url = URL.createObjectURL(file)
  const a = document.createElement('a')
  a.href = url
  a.download = file.name
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
  return true
}
