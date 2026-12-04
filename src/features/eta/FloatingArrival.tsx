import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { Bot, Minus, X } from 'lucide-react'
import { useData } from '../../hooks/useData'
import { EtaPanel } from './EtaPanel'
import { Loading, Notice } from '../../components/ui'
import { answerQuestion } from './assistant'

export function FloatingArrival() {
  const { pathname } = useLocation()
  const { feed, loading, error } = useData()
  const [open, setOpen] = useState(false)
  const [terminal, setTerminal] = useState('')
  const [selected, setSelected] = useState('')
  const [question, setQuestion] = useState('')
  const [submitted, setSubmitted] = useState('')
  const answer = submitted ? answerQuestion(submitted, feed, terminal) : null
  const button = useRef<HTMLButtonElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const terminals = feed.terminals.filter((t) => t.status === 'active' && !t.archived_at)
  const trips = feed.trips.filter(
    (t) =>
      t.status === 'active' &&
      !t.terminal_review_required &&
      t.destination_terminal_id === terminal,
  )
  const trip = trips.find((t) => t.id === selected)
  useEffect(() => {
    if (open) heading.current?.focus()
  }, [open])
  useEffect(() => {
    if (terminal && !terminals.some((t) => t.id === terminal)) {
      setTerminal('')
      setSelected('')
    }
  }, [terminal, feed.terminals])
  if (!['/', '/map', '/schedules', '/terminals', '/about'].includes(pathname)) return null
  function close() {
    setOpen(false)
    button.current?.focus()
  }
  return (
    <aside className="arrival-assistant" aria-label="Arrival assistant">
      {open && (
        <section
          id="arrival-assistant-panel"
          className="arrival-assistant-panel"
          role="region"
          aria-labelledby="arrival-assistant-title"
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation()
              close()
            }
          }}
        >
          <header>
            <Bot size={23} aria-hidden="true" />
            <div>
              <h2 id="arrival-assistant-title" ref={heading} tabIndex={-1}>
                BUSTRA AI Assistant
              </h2>
              <p>Destination terminal arrivals</p>
            </div>
            <button className="icon-button" aria-label="Minimize arrival assistant" onClick={close}>
              <Minus size={19} />
            </button>
            <button className="icon-button" aria-label="Close arrival assistant" onClick={close}>
              <X size={19} />
            </button>
          </header>
          <div className="arrival-assistant-body">
            <p className="form-help">
              Choose a terminal and an approaching bus. Estimates use road routing unless an
              evaluated AI model is available.
            </p>
            {loading ? (
              <Loading />
            ) : error ? (
              <Notice tone="error">{error}</Notice>
            ) : (
              <>
                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    const result = answerQuestion(question, feed, terminal)
                    setSubmitted(question)
                    if (result.terminalId) {
                      setTerminal(result.terminalId)
                      setSelected(result.tripId ?? '')
                    }
                  }}
                >
                  <label className="field">
                    <span>Ask BUSTRA</span>
                    <input
                      value={question}
                      maxLength={300}
                      onChange={(e) => setQuestion(e.target.value)}
                      placeholder="Next bus to Batangas? / Kailan darating?"
                      required
                    />
                  </label>
                  <button className="button button-primary" type="submit">
                    Ask assistant
                  </button>
                </form>
                <p className="form-help">
                  Answers use published BUSTRA records. Travel questions are processed on this
                  device.
                </p>
                {answer && (
                  <div role="status" className="assistant-answer">
                    <p>{answer.message}</p>
                  </div>
                )}
                <label className="field">
                  <span>Arrival terminal</span>
                  <select
                    value={terminal}
                    onChange={(e) => {
                      setTerminal(e.target.value)
                      setSelected('')
                    }}
                  >
                    <option value="">Select a registered terminal</option>
                    {terminals.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </label>
                {!terminals.length && (
                  <p className="assistant-empty">
                    No terminals are registered yet. Arrival estimates become available after the
                    actual terminals and trips are configured.
                  </p>
                )}
                {terminal && (
                  <label className="field">
                    <span>Approaching bus</span>
                    <select value={trip?.id ?? ''} onChange={(e) => setSelected(e.target.value)}>
                      <option value="">Select an active bus</option>
                      {trips.map((t) => {
                        const bus = feed.buses.find((b) => b.id === t.bus_id)
                        return (
                          <option key={t.id} value={t.id}>
                            {bus?.name || bus?.plate_number} · {bus?.plate_number}
                          </option>
                        )
                      })}
                    </select>
                  </label>
                )}
                {terminal && !trips.length && (
                  <p className="assistant-empty">No active buses are traveling to this terminal.</p>
                )}
                {trip && (
                  <>
                    <p>
                      <strong>
                        Bus: {feed.buses.find((b) => b.id === trip.bus_id)?.plate_number}
                      </strong>
                    </p>
                    <EtaPanel tripId={trip.id} compact />
                  </>
                )}
              </>
            )}
          </div>
        </section>
      )}
      <button
        ref={button}
        className="arrival-assistant-button"
        aria-label={open ? 'Minimize arrival assistant' : 'Open arrival assistant'}
        aria-expanded={open}
        aria-controls="arrival-assistant-panel"
        onClick={() => (open ? close() : setOpen(true))}
      >
        <Bot size={27} />
        <span>Arrival help</span>
      </button>
    </aside>
  )
}
