import model from './assistant-model.json'
import type { PublicFeed } from '../../types'
import { date, time } from '../../lib/utils'
export type Intent = 'next_bus' | 'eta' | 'delay' | 'terminal' | 'demand' | 'congestion'
const normalize = (s: string) => s.toLowerCase().match(/[a-z0-9]+/g) ?? []
export function intentScores(text: string) {
  const words = normalize(text.slice(0, 300)),
    terms = [...words, ...words.slice(1).map((word, i) => `${words[i]} ${word}`)]
  const vocabulary = model.vocabulary as Record<string, number>
  const indices = terms.map((t) => vocabulary[t]).filter((i) => i !== undefined)
  const known = words.filter((w) => vocabulary[w] !== undefined).length
  if (known < 2 || known / Math.max(1, words.length) < 0.35) return null
  const logs = model.classes.map(
    (_, i) =>
      model.class_log_prior[i] +
      indices.reduce((s, index) => s + model.feature_log_prob[i][index], 0),
  )
  const max = Math.max(...logs),
    weights = logs.map((n) => Math.exp(n - max)),
    total = weights.reduce((a, b) => a + b, 0)
  return weights
    .map((weight, i) => ({ intent: model.classes[i] as Intent, score: weight / total }))
    .sort((a, b) => b.score - a.score)
}
export function classifyIntent(text: string): Intent | null {
  const scores = intentScores(text)
  return scores &&
    scores[0].score >= model.minimum_score &&
    scores[0].score - scores[1].score >= model.minimum_margin
    ? scores[0].intent
    : null
}
export function answerQuestion(
  text: string,
  feed: PublicFeed,
  selectedTerminal: string,
  now = Date.now(),
): { message: string; terminalId?: string; tripId?: string } {
  const active = feed.terminals.filter((t) => t.status === 'active' && !t.archived_at)
  const query = normalize(text).join(' ')
  const exact = active.filter((t) => ` ${query} `.includes(` ${normalize(t.name).join(' ')} `))
  const matches = exact.length
    ? exact
    : active.filter((t) => {
        const words = normalize(t.name).filter(
          (w) => !['terminal', 'bus', 'station', 'fixture'].includes(w),
        )
        return words.some((w) => w.length > 2 && query.split(' ').includes(w))
      })
  let normalized = matches.reduce(
    (s, t) => s.replaceAll(normalize(t.name).join(' '), 'terminal'),
    query,
  )
  if (!exact.length && matches.length) {
    const entityWords = new Set(matches.flatMap((t) => normalize(t.name)))
    normalized = query
      .split(' ')
      .map((word) => (entityWords.has(word) ? 'terminal' : word))
      .join(' ')
  }
  const intent = classifyIntent(normalized)
  const terminal = matches.length === 1 ? matches[0] : active.find((t) => t.id === selectedTerminal)
  if (!intent)
    return {
      message:
        'I can help with the next bus, arrival time, delays, terminal addresses, passenger demand and terminal arrival load. Try “next bus to [terminal name]”.',
    }
  if (intent === 'demand' || intent === 'congestion')
    return {
      message:
        'Employees and Admins can open Terminal insights in their dashboard for evaluated forecasts and data collection. Forecasts stay unavailable until sufficient real observations pass evaluation.',
    }
  if (matches.length > 1)
    return {
      message:
        'Your question matches more than one terminal. Select the destination below so I use the correct schedule.',
    }
  if (!terminal)
    return {
      message:
        'Select a registered destination terminal below, or include its name in your question.',
    }
  if (intent === 'terminal')
    return {
      terminalId: terminal.id,
      message: `${terminal.name}: ${terminal.address}. This is its registered address.`,
    }
  const trips = feed.trips.filter(
    (t) =>
      t.destination_terminal_id === terminal.id && !t.terminal_review_required && !t.archived_at,
  )
  if (intent === 'next_bus') {
    const next = trips
      .filter(
        (t) => ['scheduled', 'delayed'].includes(t.status) && Date.parse(t.departure_at) >= now,
      )
      .sort((a, b) => Date.parse(a.departure_at) - Date.parse(b.departure_at))[0]
    const bus = feed.buses.find((b) => b.id === next?.bus_id)
    return {
      terminalId: terminal.id,
      message: next
        ? `Next published departure to ${terminal.name}: ${bus?.name || bus?.plate_number || 'Registered bus'}, ${date(next.departure_at)}, ${time(next.departure_at)} PHT. This is a schedule, not a predicted arrival.`
        : `No upcoming departure to ${terminal.name} is currently published.`,
    }
  }
  const approaching = trips.filter((t) => t.status === 'active')
  return {
    terminalId: terminal.id,
    ...(approaching.length === 1 ? { tripId: approaching[0].id } : {}),
    message:
      approaching.length === 0
        ? `No active bus is currently traveling to ${terminal.name}.`
        : approaching.length > 1
          ? 'More than one bus is approaching. Select the bus below for its current arrival and delay estimate.'
          : intent === 'delay'
            ? 'The arrival card below compares the current estimate with the scheduled arrival. Its label identifies routing or trained-model inference.'
            : 'The arrival card below uses the selected bus’s latest valid GPS. Unavailable or stale GPS is reported explicitly.',
  }
}
