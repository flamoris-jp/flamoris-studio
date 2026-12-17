import { useEffect, useState } from 'react'
import { api } from './api'

export default function LocalWait({ csrf, showCheck }: { csrf: string; showCheck: boolean }) {
  const [job, setJob] = useState<string | null>(null)
  const [phase, setPhase] = useState<'checking' | 'idle' | 'confirm' | 'sending' | 'done' | 'error' | 'hidden'>('checking')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let current = true
    async function check() {
      try {
        const { available } = await api.externalImportAvailability()
        if (!current) return
        if (!available) { setPhase('hidden'); return }
        const { wait } = await api.externalWait()
        if (!current) return
        if (wait !== null && !/^[a-f0-9]{32}$/.test(wait)) throw new Error()
        setJob(wait)
        setPhase('idle')
      } catch { if (current) setPhase('error') }
    }
    void check()
    return () => { current = false }
  }, [attempt])

  async function detach(id: string) {
    setPhase('sending')
    try {
      const result = await api.detachWait(id, csrf)
      if (result.detached !== id) throw new Error()
      setPhase('done')
    } catch { setPhase('error') }
  }

  if (phase === 'hidden' || (!showCheck && !job)) return null
  const refresh = <button type="button" onClick={() => {
    setPhase('checking')
    setAttempt(n => n + 1)
  }}>再確認</button>
  return <aside className="diagnostic-notice" aria-label="生成ジョブの待機" aria-live="polite">
    <div style={{ overflowWrap: 'anywhere' }}>
      <strong>Omni · MCPの生成ジョブ</strong>{' '}
      {phase === 'checking' ? '確認中…' :
        phase === 'error' ? <>状態を確認できません。再確認してから操作してください。 {refresh}</> :
        phase === 'done' ? <>このJOBのローカル待機を解除しました。Google側の結果は不明です。 {refresh}</> :
        !job ? <>解除できる待機はありません。 {refresh}</> :
        <>
          <p>Googleの受付IDが届かず、生成枠が使用中です。ローカルの処理は停止しています。</p>
          <p>JOB <code>{job}</code></p>
          {phase === 'sending' ? '解除中…' : phase === 'confirm' ? <>
            <p>このJOBの待機だけを解除しますか？ Google側の生成や課金は止まりません。結果は不明のまま記録し、自動で再生成しません。</p>
            <button type="button" onClick={() => setPhase('idle')}>戻る</button>{' '}
            <button type="button" onClick={() => void detach(job)}>このJOBの待機だけ解除する</button>
          </> : <>{refresh} <button type="button" onClick={() => setPhase('confirm')}>待機を解除…</button></>}
        </>}
    </div>
  </aside>
}
