import { useLiveQuery } from 'dexie-react-hooks'
import { lazy, Suspense, useEffect, type ReactNode } from 'react'
import { getSettings } from './db/db'
import { getActiveWorkout } from './db/workouts'
import { requestPersist } from './lib/device'
import { useRestTimer, useTimerSpace } from './lib/restTimer'
import { usePath } from './lib/router'
import { enableSoundOnTap } from './lib/sound'
import { applyUpdate, useUpdateReady } from './lib/updates'
import { useWakeLock } from './lib/wakeLock'
import { BackupPage } from './pages/Backup'
import { BodyFormPage } from './pages/BodyForm'
import { ExerciseFormPage, ExercisesPage } from './pages/Exercises'
import { HistoryPage } from './pages/History'
import { HomePage } from './pages/Home'
import { RecordPage } from './pages/Record'
import { SettingsPage } from './pages/Settings'
import { TemplateFormPage, TemplatesPage } from './pages/Templates'
import { WorkoutDetailPage, WorkoutResultPage } from './pages/WorkoutDetail'
import { Button } from './ui/controls'
import { Overlays } from './ui/overlay'
import { FloatingTimer, TimerBar } from './ui/TimerBar'

// グラフの部品は大きいので、分析を開いたときに読み込む(圏外でも使えるよう保存はされる)
const AnalysisPage = lazy(() => import('./pages/Analysis').then((m) => ({ default: m.AnalysisPage })))

const TABS = [
  { path: '/', label: 'ホーム', icon: 'M3 11.5 12 4l9 7.5V20h-6v-6H9v6H3z' },
  { path: '/history', label: '履歴', icon: 'M5 4h14v16H5zM8 9h8M8 13h8M8 17h5' },
  { path: '/analysis', label: '分析', icon: 'M4 20V4M4 20h16M8 16l4-5 3 3 5-7' },
  { path: '/settings', label: '設定', icon: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5v5M9 14.5v5' },
]

function TabLayout({ path, children }: { path: string; children: ReactNode }) {
  const updateReady = useUpdateReady()
  return (
    <>
      <main className="mx-auto flex min-h-dvh max-w-xl flex-col gap-4 px-4 pt-[calc(env(safe-area-inset-top)+16px)] pb-[calc(env(safe-area-inset-bottom)+88px+var(--timer-space,0px))]">
        {updateReady && (
          <div className="card flex items-center justify-between gap-3">
            <span>新しい版があります</span>
            <Button variant="primary" onClick={applyUpdate}>
              更新する
            </Button>
          </div>
        )}
        {children}
      </main>
      <nav className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)]">
        <TimerBar />
        <div className="mx-auto grid max-w-xl grid-cols-4">
          {TABS.map((t) => (
            <a
              key={t.path}
              href={`#${t.path}`}
              aria-current={t.path === path ? 'page' : undefined}
              className={`flex min-h-14 flex-col items-center justify-center gap-0.5 border-t-2 text-xs ${t.path === path ? 'border-accent font-bold text-accent' : 'border-transparent text-sub'}`}
            >
              <svg viewBox="0 0 24 24" className="size-6 fill-none stroke-current stroke-2" aria-hidden>
                <path d={t.icon} strokeLinejoin="round" strokeLinecap="round" />
              </svg>
              {t.label}
            </a>
          ))}
        </div>
      </nav>
    </>
  )
}

function Route({ path }: { path: string }) {
  const [route = '/', query = ''] = path.split('?')
  const [, section, id = '', action] = route.split('/')
  switch (section) {
    case 'workout':
      return action === 'result' ? <WorkoutResultPage id={id} /> : <RecordPage key={id} id={id} />
    case 'body':
      return <BodyFormPage key={path} id={id} workoutId={new URLSearchParams(query).get('workout')} />
    case 'exercises':
      return id ? <ExerciseFormPage key={id} id={id} /> : <ExercisesPage />
    case 'templates':
      return id ? (
        <TemplateFormPage key={path} id={id} from={new URLSearchParams(query).get('from')} />
      ) : (
        <TemplatesPage />
      )
    case 'backup':
      return <BackupPage />
    case 'history':
      if (id && id !== 'body') return <WorkoutDetailPage id={id} />
      return (
        <TabLayout path="/history">
          <HistoryPage tab={id === 'body' ? 'body' : 'workout'} />
        </TabLayout>
      )
    case 'analysis':
      return (
        <TabLayout path="/analysis">
          <Suspense>
            <AnalysisPage />
          </Suspense>
        </TabLayout>
      )
    case 'settings':
      return (
        <TabLayout path="/settings">
          <SettingsPage />
        </TabLayout>
      )
    default:
      return (
        <TabLayout path="/">
          <HomePage />
        </TabLayout>
      )
  }
}

const isTabPath = (path: string) => /^\/(history(\/body)?|analysis|settings)?$/.test(path)
const isRecordPath = (path: string) => /^\/workout\/[^/]+$/.test(path)

export function App() {
  const path = usePath()
  const active = useLiveQuery(getActiveWorkout)
  useWakeLock(!!active)
  useEffect(enableSoundOnTap, [])
  useTimerSpace(useRestTimer() !== null)
  const theme = useLiveQuery(async () => (await getSettings()).theme)
  useEffect(() => {
    void requestPersist()
  }, [])
  useEffect(() => scrollTo(0, 0), [path])
  useEffect(() => {
    if (!theme) return
    document.documentElement.dataset.theme = theme
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', theme === 'light' ? '#f4f5f7' : '#0e1013')
  }, [theme])
  return (
    <>
      <Route path={path} />
      {!isTabPath(path) && !isRecordPath(path) && <FloatingTimer />}
      <Overlays />
    </>
  )
}
