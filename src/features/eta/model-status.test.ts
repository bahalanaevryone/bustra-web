import { expect, it } from 'vitest'
import {
  modelStatus,
  approvedModel,
  validateTrainedArtifact,
} from '../../../supabase/functions/_shared/model-status'
import { FEATURES } from '../../../supabase/functions/_shared/eta'
// In-memory format fixture only. Never exported, activated or used as model accuracy evidence.
const model = {
  schema_version: 1,
  prediction_target: 'destination_terminal',
  status: 'evaluated',
  eligible: true,
  algorithm: 'LinearRegression',
  version: 'unit-only',
  timezone: 'Asia/Manila',
  data_kind: 'verified_observations',
  dataset_sha256: 'a'.repeat(64),
  trained_at: '2026-01-31T00:00:00Z',
  features: FEATURES,
  mean: [1, 30, 0, 0, 1, 5],
  scale: [1, 1, 1, 1, 1, 1],
  minimum: [0, 0, 0, -1, -1, 0],
  maximum: [100, 200, 1, 1, 1, 6],
  coefficients: [2, 0, 0, 0, 0, 0],
  intercept: 3,
  metrics: {
    valid_rows: 120,
    source_trips: 30,
    training_rows: 96,
    holdout_rows: 24,
    training_trips: 24,
    holdout_trips: 6,
    supported_holdout_trips: 6,
    model_mae_minutes: 1,
    raw_model_mae_minutes: 1,
    routing_mae_minutes: 2,
    holdout_ai_coverage: 1,
    training_end: '2026-01-24T10:00:00Z',
    holdout_start: '2026-01-25T10:00:00Z',
    holdout_end: '2026-01-30T10:10:00Z',
  },
  validation_cases: [{ features: [1, 30, 0, 0, 1, 5], expected_minutes: 3 }],
}
it('requires real-data provenance and matching exported inference before activation', () => {
  expect(validateTrainedArtifact(model)).toEqual([])
  expect(validateTrainedArtifact({ ...model, data_kind: 'test_fixture' }).join(' ')).toContain(
    'test fixtures',
  )
  expect(
    validateTrainedArtifact({
      ...model,
      validation_cases: [{ ...model.validation_cases[0], expected_minutes: 90 }],
    }).join(' '),
  ).toContain('does not match')
})
it('reports actual untrained, invalid and validated model states without invented accuracy', () => {
  expect(modelStatus({ status: 'untrained', eligible: false }).status).toBe('untrained')
  expect(modelStatus(model).status).toBe('active')
  expect(modelStatus({ ...model, scale: [0, 1, 1, 1, 1, 1] }).status).toBe('invalid_artifact')
  expect(modelStatus({ ...model, eligible: false }).status).toBe('routing_fallback')
  expect(modelStatus(model).trained_at).toBe(model.trained_at)
  expect(modelStatus(model).prediction_available).toBe(true)
  expect(modelStatus({ status: 'untrained', eligible: false }).trained_at).toBeNull()
})
it('uses full artifact approval for live inference instead of trusting the eligible flag', () => {
  expect(approvedModel(model)).toBe(model)
  for (const candidate of [
    { ...model, prediction_target: 'passenger_pickup' },
    { ...model, dataset_sha256: '' },
    { ...model, trained_at: null },
    { ...model, metrics: { ...model.metrics, source_trips: 29 } },
    { ...model, metrics: { ...model.metrics, valid_rows: 59 } },
    { ...model, metrics: { ...model.metrics, training_end: model.metrics.holdout_start } },
    { ...model, metrics: { ...model.metrics, raw_model_mae_minutes: -1 } },
    { ...model, validation_cases: [] },
  ]) {
    expect(approvedModel(candidate)).toBeNull()
    expect(modelStatus(candidate).prediction_available).toBe(false)
  }
})
it('reports a trained but underperforming model without making AI inference available', () => {
  const candidate = {
    ...model,
    eligible: false,
    metrics: { ...model.metrics, model_mae_minutes: 3, raw_model_mae_minutes: 3 },
  }
  const status = modelStatus(candidate)
  expect(status.trained).toBe(true)
  expect(status.status).toBe('routing_fallback')
  expect(status.metrics?.model_mae_minutes).toBe(3)
  expect(approvedModel(candidate)).toBeNull()
})
