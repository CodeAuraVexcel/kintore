// タイマー終了の音。iPhoneは画面を一度タップするまで音を出せないので、タップのたびに準備する。

let context: AudioContext | null = null

function prepare() {
  try {
    // 再生中の音楽を止めずに重ねる設定(対応しているiOSだけ)
    const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession
    if (session) session.type = 'ambient'
    context ??= new AudioContext()
    if (context.state !== 'running') void context.resume().catch(() => {})
  } catch {
    // 音が使えなくても、画面の表示で知らせる
  }
}

export function enableSoundOnTap() {
  document.addEventListener('click', prepare)
  return () => document.removeEventListener('click', prepare)
}

export function playChime() {
  if (context?.state !== 'running') return
  const start = context.currentTime
  for (const [i, frequency] of [880, 880, 1175].entries()) {
    const at = start + i * 0.25
    const osc = context.createOscillator()
    const gain = context.createGain()
    osc.frequency.value = frequency
    gain.gain.setValueAtTime(0, at)
    gain.gain.linearRampToValueAtTime(0.5, at + 0.02)
    gain.gain.exponentialRampToValueAtTime(0.001, at + 0.22)
    osc.connect(gain).connect(context.destination)
    osc.start(at)
    osc.stop(at + 0.24)
  }
}
