import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Bot, Minus, Send, Trash2, X } from 'lucide-react'
import { useData } from '../../hooks/useData'
import { EtaPanel } from './EtaPanel'
import { Loading, Notice } from '../../components/ui'
import { answerQuestion } from './assistant'
import { TripEmailAlerts } from './TripEmailAlerts'

interface Message {
  id: number
  who: 'assistant' | 'user'
  text: string
}
const welcome: Message = {
  id: 0,
  who: 'assistant',
  text: 'Hi! Saan ang biyahe mo? Ask about the next bus, arrival time, delays or a terminal address. Choose a terminal and bus below to follow a trip.',
}
export function FloatingArrival() {
  const { pathname } = useLocation()
  const { feed, loading, error } = useData()
  const [open, setOpen] = useState(false)
  const [terminal, setTerminal] = useState('')
  const [selected, setSelected] = useState('')
  const [question, setQuestion] = useState('')
  const [messages, setMessages] = useState<Message[]>([welcome])
  const sequence = useRef(0)
  const button = useRef<HTMLButtonElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const lastMessage = useRef<HTMLDivElement>(null)
  const terminals = feed.terminals.filter((t) => t.status === 'active' && !t.archived_at)
  const trips = feed.trips.filter(
    (t) =>
      !t.terminal_review_required &&
      !t.archived_at &&
      t.destination_terminal_id === terminal &&
      (['active', 'scheduled', 'delayed'].includes(t.status) || t.id === selected),
  )
  const trip = trips.find((t) => t.id === selected)
  useEffect(() => {
    if (open) heading.current?.focus()
  }, [open])
  useEffect(() => {
    lastMessage.current?.scrollIntoView({ block: 'nearest' })
  }, [messages])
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
  function send(text: string) {
    const clean = text.trim().slice(0, 300)
    if (!clean || loading || error) return
    const result = /\b(email|notify|notification|alert|update me)\b/i.test(clean)
      ? {
          message:
            'Choose your terminal and bus, then turn on email updates in the trip card. Get near-arrival (about 10 minutes), verified arrival, delay and cancellation updates at your verified account email. Turn them off anytime.',
          terminalId: undefined,
          tripId: undefined,
        }
      : answerQuestion(clean, feed, terminal)
    setMessages((old) =>
      [
        ...old,
        { id: ++sequence.current, who: 'user' as const, text: clean },
        { id: ++sequence.current, who: 'assistant' as const, text: result.message },
      ].slice(-40),
    )
    setQuestion('')
    if (result.terminalId) {
      setTerminal(result.terminalId)
      setSelected(result.tripId ?? (result.terminalId === terminal ? selected : ''))
    }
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
              <p>Chat about your next arrival</p>
            </div>
            <button
              className="icon-button"
              aria-label="Clear chat"
              onClick={() => setMessages([welcome])}
            >
              <Trash2 size={17} />
            </button>
            <button className="icon-button" aria-label="Minimize arrival assistant" onClick={close}>
              <Minus size={19} />
            </button>
            <button className="icon-button" aria-label="Close arrival assistant" onClick={close}>
              <X size={19} />
            </button>
          </header>
          <div className="arrival-assistant-body">
            <div
              className="assistant-messages"
              role="log"
              aria-label="Chat messages"
              aria-live="polite"
              aria-relevant="additions"
            >
              {messages.map((message, index) => (
                <div
                  key={message.id}
                  ref={index === messages.length - 1 ? lastMessage : undefined}
                  className={`chat-message chat-${message.who}`}
                >
                  <span className="chat-author">{message.who === 'user' ? 'You' : 'BUSTRA'}</span>
                  <p>{message.text}</p>
                </div>
              ))}
            </div>
            <div className="chat-suggestions" aria-label="Suggested questions">
              {['When will my bus arrive?', 'Next bus schedule', 'Email me updates'].map((text) => (
                <button
                  type="button"
                  key={text}
                  onClick={() => send(text)}
                  disabled={loading || !!error}
                >
                  {text}
                </button>
              ))}
            </div>
            {loading ? (
              <Loading />
            ) : error ? (
              <Notice tone="error">{error}</Notice>
            ) : (
              <div className="chat-trip-card">
                <strong>Follow a trip</strong>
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
                  <p className="assistant-empty">No terminals are registered yet.</p>
                )}
                {terminal && (
                  <label className="field">
                    <span>Approaching bus</span>
                    <select value={trip?.id ?? ''} onChange={(e) => setSelected(e.target.value)}>
                      <option value="">Select an upcoming or active bus</option>
                      {trips.map((t) => {
                        const bus = feed.buses.find((b) => b.id === t.bus_id)
                        return (
                          <option key={t.id} value={t.id}>
                            {bus?.name || bus?.plate_number} · {bus?.plate_number} · {t.status}
                          </option>
                        )
                      })}
                    </select>
                  </label>
                )}
                {terminal && !trips.length && (
                  <p className="assistant-empty">
                    No active buses or upcoming trips are published for this terminal.{' '}
                    <Link to="/schedules">View schedules</Link>
                  </p>
                )}
                {trip && (
                  <>
                    <p>
                      <strong>
                        Bus: {feed.buses.find((b) => b.id === trip.bus_id)?.plate_number}
                      </strong>
                    </p>
                    {['active', 'arrived', 'completed'].includes(trip.status) ? (
                      <EtaPanel tripId={trip.id} compact />
                    ) : (
                      <p className="form-help">
                        Trip status: {trip.status}. Live arrival estimates begin when the assigned
                        driver starts the trip and shares valid GPS.
                      </p>
                    )}
                    <TripEmailAlerts key={trip.id} tripId={trip.id} />
                  </>
                )}
              </div>
            )}
          </div>
          <form
            className="chat-composer"
            onSubmit={(e) => {
              e.preventDefault()
              send(question)
            }}
          >
            <label className="sr-only" htmlFor="bustra-chat-input">
              Ask BUSTRA
            </label>
            <input
              id="bustra-chat-input"
              value={question}
              maxLength={300}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Type your question…"
              autoComplete="off"
              required
            />
            <button
              className="button button-primary"
              type="submit"
              aria-label="Ask assistant"
              disabled={!question.trim() || loading || !!error}
            >
              <Send size={19} />
              <span className="sr-only">Send message</span>
            </button>
            <p>
              AI intent matching · Published records · Routing ETA until a travel model passes
              evaluation. Chat stays on this device.
            </p>
          </form>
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
