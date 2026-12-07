import { useCallback, useEffect, useState } from 'react'
import { useParams } from 'react-router'
import { isConnectionError, LinkError, openLink } from '@/data/store'
import type { LinkProblem, ReadingSession } from '@/data/types'
import { reportError, setReportToken } from '@/lib/errorReport'
import { Spinner } from './icons'
import { PageShell } from './components/AppHeader'
import { HelpGuide } from './HelpGuide'
import { IntroGuide } from './IntroGuide'
import { LinkProblemPage, OfflinePage } from './LinkStatusPage'
import { ReadingPage } from './ReadingPage'
import { SuccessPage } from './Receipt'

/** The guide opens as an overlay addressed by this hash, so the back button closes it. */
const GUIDE_HASH = '#guide'

type State =
  | { kind: 'loading' }
  | { kind: 'problem'; problem: LinkProblem; canRenew: boolean }
  | { kind: 'offline' }
  | { kind: 'ready'; session: ReadingSession }

/**
 * Subscriber app, from the personal link /r/{token}:
 * the link is checked → (already submitted: the receipt) → the guide popup
 * («ورود به کنتورخوانی هوشمند» asks for the camera) → the reading page.
 */
export default function ReadingApp() {
  const { token = '' } = useParams()
  const [state, setState] = useState<State>({ kind: 'loading' })
  /** The guide popup was passed: the camera may start. */
  const [started, setStarted] = useState(false)
  const [guideOpen, setGuideOpen] = useState(() => location.hash === GUIDE_HASH)

  const load = useCallback(async () => {
    setState({ kind: 'loading' })
    setReportToken(token)
    try {
      setState({ kind: 'ready', session: await openLink(token) })
    } catch (e) {
      if (e instanceof LinkError) setState({ kind: 'problem', problem: e.problem, canRenew: e.canRenew })
      else {
        if (!isConnectionError(e)) reportError('open-link', e)
        setState({ kind: 'offline' })
      }
    }
  }, [token])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    const onHashChange = () => setGuideOpen(location.hash === GUIDE_HASH)
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])

  const openHelp = useCallback(() => {
    location.hash = GUIDE_HASH
    setGuideOpen(true)
  }, [])
  const closeHelp = useCallback(() => {
    if (location.hash === GUIDE_HASH) history.replaceState(null, '', location.pathname + location.search)
    setGuideOpen(false)
  }, [])

  let page
  if (state.kind === 'loading') {
    page = (
      <PageShell>
        <div className="flex flex-1 flex-col items-center justify-center gap-3 text-[13.5px] text-mute">
          <Spinner className="h-7 w-7 text-brand" />
          در حال بررسی لینک…
        </div>
      </PageShell>
    )
  } else if (state.kind === 'problem') {
    page = <LinkProblemPage problem={state.problem} token={token} canRenew={state.canRenew} />
  } else if (state.kind === 'offline') {
    page = <OfflinePage onRetry={load} />
  } else if (state.session.receipt) {
    page = <SuccessPage receipt={state.session.receipt} alreadySubmitted />
  } else if (!started) {
    page = <IntroGuide onStart={() => setStarted(true)} />
  } else {
    page = (
      <ReadingPage
        key={state.session.subscription.id}
        session={state.session}
        onHelp={openHelp}
        onLinkProblem={(e) => setState({ kind: 'problem', problem: e.problem, canRenew: e.canRenew })}
      />
    )
  }

  return (
    <>
      {page}
      {guideOpen && <HelpGuide onClose={closeHelp} />}
    </>
  )
}
