import { FEATURES, modelPrediction } from './eta.ts'
import {validArrivalInterval} from './arrival-insights.ts'

export const TRAINING_REQUIREMENTS = {
  minimum_observations: 60,
  minimum_completed_trips: 30,
  minimum_training_trips: 20,
  minimum_holdout_trips: 6,
  holdout_fraction: 0.2,
}
const MIN = TRAINING_REQUIREMENTS
const timestamp = (value: unknown) =>
  typeof value === 'string' && /(?:Z|[+-]\d\d:\d\d)$/i.test(value) ? Date.parse(value) : NaN

// Used by activation, live inference approval and the Admin monitor. No separate approval rules.
function evidenceErrors(m: Record<string, any>): string[] {
  const errors: string[] = [],
    metrics = m.metrics ?? {}
  if (
    m.schema_version !== 1 ||
    m.status !== 'evaluated' ||
    m.algorithm !== 'LinearRegression' ||
    m.timezone !== 'Asia/Manila' ||
    m.prediction_target !== 'destination_terminal' ||
    JSON.stringify(m.features) !== JSON.stringify(FEATURES)
  )
    errors.push('The model schema, algorithm, prediction target, timezone or feature order is unsupported.')
  if (m.data_kind !== 'verified_observations')
    errors.push(
      'Only verified real observations may be activated; test fixtures are not deployable.',
    )
  if (typeof m.dataset_sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(m.dataset_sha256))
    errors.push('The source dataset fingerprint is missing.')
  if (typeof m.version !== 'string' || !m.version.trim())
    errors.push('The model version is missing.')
  const arrays = [m.coefficients, m.mean, m.scale, m.minimum, m.maximum]
  const validArrays = arrays.every(
    (a) => Array.isArray(a) && a.length === FEATURES.length && a.every(Number.isFinite),
  )
  if (
    !validArrays ||
    !Number.isFinite(m.intercept) ||
    m.scale.some((v: number) => v <= 0) ||
    m.minimum.some(
      (v: number, i: number) =>
        v > m.maximum[i] || m.mean[i] < v - 1e-9 || m.mean[i] > m.maximum[i] + 1e-9,
    )
  )
    errors.push('The numerical parameters, scaling or feature bounds are invalid.')
  const counts = [
    'valid_rows',
    'source_trips',
    'training_rows',
    'holdout_rows',
    'training_trips',
    'holdout_trips',
    'supported_holdout_trips',
  ]
  if (
    !counts.every((k) => Number.isInteger(metrics[k]) && metrics[k] >= 0) ||
    metrics.valid_rows < MIN.minimum_observations ||
    metrics.source_trips < MIN.minimum_completed_trips ||
    metrics.training_trips < MIN.minimum_training_trips ||
    metrics.holdout_trips < MIN.minimum_holdout_trips ||
    metrics.supported_holdout_trips < MIN.minimum_holdout_trips ||
    metrics.supported_holdout_trips > metrics.holdout_trips ||
    metrics.training_trips + metrics.holdout_trips > metrics.source_trips ||
    metrics.training_rows < metrics.training_trips ||
    metrics.holdout_rows < metrics.holdout_trips ||
    metrics.training_rows + metrics.holdout_rows > metrics.valid_rows
  )
    errors.push(
      'The verified dataset and chronological trip counts do not meet training requirements.',
    )
  if (
    !['model_mae_minutes', 'raw_model_mae_minutes', 'routing_mae_minutes'].every(
      (k) => Number.isFinite(metrics[k]) && metrics[k] >= 0,
    ) ||
    !Number.isFinite(metrics.holdout_ai_coverage) ||
    metrics.holdout_ai_coverage <= 0 ||
    metrics.holdout_ai_coverage > 1
  )
    errors.push('Evaluation errors and coverage must be finite, nonnegative and valid.')
  const trainingEnd = timestamp(metrics.training_end),
    holdoutStart = timestamp(metrics.holdout_start),
    holdoutEnd = timestamp(metrics.holdout_end),
    trained = timestamp(m.trained_at)
  if (
    ![trainingEnd, holdoutStart, holdoutEnd, trained].every(Number.isFinite) ||
    !(trainingEnd < holdoutStart && holdoutStart <= holdoutEnd && holdoutEnd <= trained)
  )
    errors.push(
      'Training and evaluation timestamps are missing, invalid or chronologically overlapping.',
    )
  return errors
}
export function validateTrainedArtifact(model: unknown): string[] {
  const m = model && typeof model === 'object' ? (model as Record<string, any>) : {}
  const errors = evidenceErrors(m)
  if (m.eligible !== true) errors.push('The trained artifact is not approved for inference.')
  if (!(
    m.metrics?.model_mae_minutes < m.metrics?.routing_mae_minutes &&
    m.metrics?.raw_model_mae_minutes < m.metrics?.routing_mae_minutes
  ))
    errors.push('The model did not improve on its recorded routing baseline.')
  if (!Array.isArray(m.validation_cases) || !m.validation_cases.length)
    errors.push('Export parity cases are missing.')
  else if (!errors.length)
    for (const item of m.validation_cases) {
      const prediction =
        item && Array.isArray(item.features) ? modelPrediction(m, item.features) : null
      if (
        !prediction ||
        !Number.isFinite(item.expected_minutes) ||
        Math.abs(prediction.minutes - item.expected_minutes) > 1e-8
      )
        errors.push('TypeScript inference does not match an exported scikit-learn parity case.')
    }
  return [...new Set(errors)]
}
export function approvedModel(model: unknown): unknown | null {
  return validateTrainedArtifact(model).length === 0 ? model : null
}
export function modelStatus(model: unknown) {
  const m = model && typeof model === 'object' ? (model as Record<string, any>) : {}
  const errors = validateTrainedArtifact(model)
  const available = errors.length === 0
  const trained = m.status === 'evaluated' && evidenceErrors(m).length === 0
  const status = available
    ? 'active'
    : m.status === 'untrained' || !m.algorithm
      ? 'untrained'
      : trained && m.eligible !== true
        ? 'routing_fallback'
        : 'invalid_artifact'
  return {
    status,
    trained,
    prediction_available: available,
    range_available: available && validArrivalInterval(m.arrival_interval),
    algorithm: m.algorithm ?? 'LinearRegression',
    version: trained ? m.version : null,
    trained_at: trained ? m.trained_at : null,
    reason: available
      ? 'Validated trained model available; supported inputs use real model inference.'
      : status === 'untrained'
        ? 'AI model not yet trained. More verified trip observations are required.'
        : trained
          ? (m.reason ?? 'The trained model is not approved. Road routing remains the fallback.')
          : (errors[0] ?? 'The model artifact is invalid. Road routing remains the fallback.'),
    validation_errors: status === 'untrained' ? [] : errors,
    metrics: trained
      ? {
          training_trips: m.metrics.training_trips,
          holdout_trips: m.metrics.holdout_trips,
          model_mae_minutes: m.metrics.model_mae_minutes,
          raw_model_mae_minutes: m.metrics.raw_model_mae_minutes,
          routing_mae_minutes: m.metrics.routing_mae_minutes,
          holdout_ai_coverage: m.metrics.holdout_ai_coverage,
          training_end: m.metrics.training_end,
          holdout_start: m.metrics.holdout_start,
          holdout_end: m.metrics.holdout_end,
        }
      : null,
  }
}
