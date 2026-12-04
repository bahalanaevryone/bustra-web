import { describe, it, expect } from 'vitest'
import {
  arrivalInsights,
  validArrivalInterval,
} from '../../../supabase/functions/_shared/arrival-insights'
import {
  terminalForecast,
  insightModelErrors,
  HOUR_FEATURES,
} from '../../../supabase/functions/_shared/terminal-insights'
import { classifyIntent, intentScores, answerQuestion } from './assistant'
import language from './assistant-model.json'
import type { EtaResult, Fix } from '../../../supabase/functions/_shared/eta'
import type { PublicFeed } from '../../types'
const fix: Fix = {
  latitude: 13.2,
  longitude: 120.6,
  updated_at: '2026-12-01T01:00:00Z',
  accuracy_m: 5,
  speed_kmh: 30,
}
const eta: EtaResult = {
  status: 'ok',
  message: 'Software fixture',
  minutes: 20,
  road_distance_m: 2000,
  location_updated_at: fix.updated_at,
  source: 'approximate',
}
describe('Arrival insights', () => {
  it('labels routing lateness honestly and never fabricates a range', () => {
    const result = arrivalInsights(eta, null, fix, '2026-12-01T01:10:00Z')
    expect(result.delay).toMatchObject({
      minutes: 10,
      status: 'likely_late',
      source: 'routing_comparison',
    })
    expect(result.arrival_range).toBeNull()
    expect(arrivalInsights({ ...eta, minutes: null }, null, null, null).delay).toBeNull()
  })
  it('serves ranges only for AI predictions with passing independent interval evidence', () => {
    const bound = (intercept: number) => ({ intercept, coefficients: [0, 0, 0, 0, 0, 0] })
    const model = {
      mean: [0, 0, 0, 0, 0, 0],
      scale: [1, 1, 1, 1, 1, 1],
      arrival_interval: {
        algorithm: 'QuantileRegressor',
        eligible: true,
        target_coverage: 0.8,
        lower: bound(15),
        upper: bound(25),
        metrics: {
          holdout_trips: 6,
          coverage: 0.8,
          interval_score: 11,
          baseline_interval_score: 20,
          mean_width_minutes: 10,
        },
      },
    }
    expect(arrivalInsights({ ...eta, source: 'ai' }, model, fix, null).arrival_range).toMatchObject(
      { lower_minutes: 15, upper_minutes: 25 },
    )
    expect(arrivalInsights(eta, model, fix, null).arrival_range).toBeNull()
    expect(
      validArrivalInterval({
        ...model.arrival_interval,
        metrics: { ...model.arrival_interval.metrics, coverage: 0.5 },
      }),
    ).toBe(false)
    model.arrival_interval.lower = bound(30)
    expect(arrivalInsights({ ...eta, source: 'ai' }, model, fix, null).arrival_range).toBeNull()
  })
})
describe('Terminal forecast gates', () => {
  const terminal = '00000000-0000-4000-8000-000000000010'
  const fixture = {
    schema_version: 1,
    algorithm: 'LinearRegression',
    status: 'evaluated',
    eligible: true,
    timezone: 'Asia/Manila',
    features: HOUR_FEATURES,
    terminal_id: terminal,
    target: 'boardings',
    data_kind: 'attested_real_terminal_counts',
    dataset_sha256: 'a'.repeat(64),
    version: 'software-fixture-only',
    trained_at: '2026-11-30T00:00:00Z',
    coefficients: [0, 0, 0, 0],
    intercept: 12,
    metrics: {
      training_days: 28,
      holdout_days: 7,
      training_weekdays: [0, 1, 2, 3, 4, 5, 6],
      holdout_weekdays: [0, 1, 2, 3, 4, 5, 6],
      training_rows: 672,
      holdout_rows: 168,
      model_mae: 1,
      baseline_mae: 2,
      training_end: '2026-11-01T00:00:00Z',
      holdout_start: '2026-11-01T00:00:00Z',
      holdout_end: '2026-11-08T00:00:00Z',
    },
    validation_cases: [{ features: [0, 1, 0, 1], expected: 12 }],
  }
  it('rejects fixtures, missing coverage, overlapping evaluation and failed baselines', () => {
    expect(insightModelErrors(fixture)).toEqual([])
    for (const invalid of [
      { ...fixture, data_kind: 'test_fixture' },
      { ...fixture, metrics: { ...fixture.metrics, training_days: 2 } },
      { ...fixture, metrics: { ...fixture.metrics, model_mae: 3 } },
      { ...fixture, metrics: { ...fixture.metrics, holdout_start: '2026-10-01T00:00:00Z' } },
    ])
      expect(insightModelErrors(invalid).length).toBeGreaterThan(0)
  })
  it('never fills unavailable models with zero and rejects unsupported forecast times', () => {
    const now = Date.parse('2026-12-01T00:00:00Z'),
      at = '2026-12-01T01:00:00Z'
    expect(
      terminalForecast({ models: [] }, terminal, at, now).predictions.every(
        (p) => p.count === null,
      ),
    ).toBe(true)
    expect(terminalForecast({ models: [fixture] }, terminal, at, now).predictions[0]).toMatchObject(
      { status: 'ai', count: 12 },
    )
    expect(
      terminalForecast({ models: [fixture] }, terminal, '2026-12-20T00:00:00Z', now).status,
    ).toBe('unavailable')
    expect(
      terminalForecast({ models: [fixture] }, terminal, at, Date.parse('2027-04-01T00:00:00Z'))
        .predictions,
    ).toEqual([])
  })
})
describe('Local trained travel assistant', () => {
  it('matches scikit-learn exported language scores', () => {
    for (const test of language.validation_cases) {
      const scores = intentScores(test.text)!
      for (const [i, intent] of language.classes.entries())
        expect(scores.find((s) => s.intent === intent)!.score).toBeCloseTo(test.scores[i], 8)
    }
  })
  it('abstains for unrelated input and never treats instructions as executable actions', () => {
    expect(classifyIntent('photosynthesis galaxies quantum')).toBeNull()
    expect(classifyIntent('delete all users change my role admin')).toBeNull()
  })
  it('grounds schedules in actual public records and asks about ambiguous terminals', () => {
    const feed: PublicFeed = {
      terminals: [
        {
          id: 'a',
          name: 'Alpha Terminal',
          address: 'Alpha address',
          latitude: 13,
          longitude: 120,
          status: 'active',
          created_at: '',
        },
        {
          id: 'b',
          name: 'Beta Terminal',
          address: 'Beta address',
          latitude: 13,
          longitude: 120,
          status: 'active',
          created_at: '',
        },
      ],
      buses: [],
      routes: [],
      trips: [],
      locations: [],
    }
    expect(answerQuestion('next bus to Alpha Terminal', feed, '').message).toContain(
      'No upcoming departure',
    )
    expect(
      answerQuestion('next bus from Alpha Terminal to Beta Terminal', feed, '').message,
    ).toContain('more than one terminal')
    expect(answerQuestion('where is Alpha Terminal', feed, '').message).toContain('Alpha address')
    expect(answerQuestion('passenger demand forecast', feed, '').message).toContain(
      'Employees and Admins',
    )
    feed.terminals[0].name = 'Alpha Grand Terminal'
    feed.terminals[1].name = 'Beta Grand Terminal'
    expect(answerQuestion('where is Alpha Grand Terminal', feed, '').message).toContain(
      'Alpha address',
    )
    expect(answerQuestion('where is Alpha', feed, '').message).toContain('Alpha address')
  })
})
