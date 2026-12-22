import { infoDialog } from './overlay'

const TOPICS = {
  volume: ['総挙上量', '負荷×回数を、完了した本番セットすべてで合計した重さです。運動量の目安になります。'],
  oneRm: [
    '推定1RM',
    '1回だけ挙げられる重さの推定です。標準のEpley式は、重さ×(1+回数÷30)です。10回を超えるセットは誤差が大きいので「参考値」と表示します。',
  ],
  intensity: [
    '強度(%1RM)',
    '重さ÷推定1RM×100です。その日の、その種目でいちばん高い推定1RMを100%とした、きつさの目安です。',
  ],
  density: ['時間あたり挙上量', '総挙上量÷トレーニング時間(分)です。休憩が短いほど大きくなります。'],
  fatMass: ['体脂肪量', '体重×体脂肪率です。eufy Lifeの値を入れた場合は、そちらを表示します。'],
  leanMass: ['除脂肪体重', '体重−体脂肪量です。eufy Lifeの値を入れた場合は、そちらを表示します。'],
  ratio: ['体重比', '推定1RM÷体重です。体重が変わっても、筋力を比べやすくなります。'],
  average: ['平均重量', '総挙上量÷総回数です。重さ寄りか回数寄りかの目安になります。'],
  recommended: [
    '次に扱う重さの目安',
    '推定1RMの式を逆に使い、目標回数にちょうど届く重さを出して、種目の刻み幅に丸めます。',
  ],
  muscleSets: ['部位別のセット数', '完了した本番セットを、主に使う部位は1、補助の部位は0.5として数えた、1週間の合計です。'],
  ffmi: ['FFMI', '除脂肪体重÷身長(m)の2乗です。身長の違いを考えた、筋肉量の目安です。'],
} as const

export function Help({ topic }: { topic: keyof typeof TOPICS }) {
  const [title, body] = TOPICS[topic]
  return (
    <button
      type="button"
      aria-label={`${title}の説明`}
      onClick={() => infoDialog(title, body)}
      className="-my-3 inline-flex size-12 shrink-0 items-center justify-center align-middle"
    >
      <span className="flex size-6 items-center justify-center rounded-full border border-line text-sm text-sub">
        ?
      </span>
    </button>
  )
}
