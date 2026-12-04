import { features } from './eta.ts'
import type { EtaResult, Fix } from './eta.ts'

export function validArrivalInterval(value: any): boolean {
  const metrics = value?.metrics
  return value?.algorithm === 'QuantileRegressor' && value?.eligible === true &&
    value?.target_coverage === 0.8 &&
    ['lower', 'upper'].every(k => Array.isArray(value[k]?.coefficients) &&
      value[k].coefficients.length === 6 && value[k].coefficients.every(Number.isFinite) && Number.isFinite(value[k].intercept)) &&
    Number.isInteger(metrics?.holdout_trips) && metrics.holdout_trips >= 6 &&
    [metrics?.coverage,metrics?.interval_score,metrics?.baseline_interval_score,metrics?.mean_width_minutes].every(Number.isFinite) &&
    metrics.coverage >= 0.75 && metrics.coverage <= 1 && metrics.mean_width_minutes >= 0 && metrics.mean_width_minutes <= 180 &&
    metrics.interval_score >= 0 && metrics.interval_score < metrics.baseline_interval_score
}

// Called only with the independently validated active point model. Never infer an AI range for routing.
export function arrivalInsights(result: EtaResult, model: any, fix: Fix | null, scheduled: string | null) {
  const expected = result.minutes != null && fix ? Date.parse(fix.updated_at) + result.minutes * 60000 : NaN
  const planned = scheduled ? Date.parse(scheduled) : NaN
  const difference = (expected - planned) / 60000
  const delay = Number.isFinite(difference) ? {
    minutes: Math.round(difference),
    status: difference > 5 ? 'likely_late' : difference < -5 ? 'expected_early' : 'near_schedule',
    source: result.source === 'ai' ? 'trained_eta_model' : 'routing_comparison',
    threshold_minutes: 5,
  } : null
  let arrival_range = null
  if (result.source === 'ai' && fix && result.minutes != null && result.road_distance_m != null && validArrivalInterval(model?.arrival_interval)) {
    const x = features(result.road_distance_m,fix.speed_kmh,fix.updated_at)
    const predict = (bound: any) => bound.intercept + x.reduce((n,v,i) => n+(v-model.mean[i])/model.scale[i]*bound.coefficients[i],0)
    const low = predict(model.arrival_interval.lower), high = predict(model.arrival_interval.upper)
    if (Number.isFinite(low) && Number.isFinite(high) && low <= high) {
      const lower = Math.max(0,Math.min(low,result.minutes)), upper = Math.min(720,Math.max(high,result.minutes))
      if (upper >= lower && upper-lower <= 180) arrival_range = {
        lower_minutes: lower,upper_minutes: upper,
        earliest_at: new Date(Date.parse(fix.updated_at)+lower*60000).toISOString(),
        latest_at: new Date(Date.parse(fix.updated_at)+upper*60000).toISOString(),
        target_coverage: 0.8, evaluated_coverage: model.arrival_interval.metrics.coverage,
      }
    }
  }
  return {delay,arrival_range,range_reason:arrival_range ? null : 'An independently evaluated arrival-range model is not available for this prediction.'}
}
