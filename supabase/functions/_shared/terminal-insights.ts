export const HOUR_FEATURES = ['hour_sin','hour_cos','weekday_sin','weekday_cos']
export const INSIGHT_REQUIREMENTS = { complete_days:35,training_days:28,holdout_days:7,hours_per_day:24 }
export function hourFeatures(stamp: string) {
  const date = new Date(Date.parse(stamp)+8*3600000), hour=date.getUTCHours(), weekday=(date.getUTCDay()+6)%7
  return [Math.sin(hour*Math.PI/12),Math.cos(hour*Math.PI/12),Math.sin(weekday*2*Math.PI/7),Math.cos(weekday*2*Math.PI/7)]
}
function raw(model:any,x:number[]) {
  return Math.max(0,Math.min(100000,model.intercept+x.reduce((s,v,i)=>s+v*model.coefficients[i],0)))
}
export function insightModelErrors(model:any):string[] {
  const m=model?.metrics
  const errors=[]
  if(model?.schema_version!==1||model?.algorithm!=='LinearRegression'||model?.status!=='evaluated'||model?.eligible!==true||model?.data_kind!=='attested_real_terminal_counts'||model?.timezone!=='Asia/Manila'||JSON.stringify(model?.features)!==JSON.stringify(HOUR_FEATURES))errors.push('Unsupported or unapproved real-data model.')
  if(!['boardings','verified_bus_arrivals'].includes(model?.target)||typeof model?.terminal_id!=='string'||!/^[0-9a-f-]{36}$/i.test(model.terminal_id)||!model?.version||!/^[0-9a-f]{64}$/.test(model?.dataset_sha256??''))errors.push('Missing terminal, target or dataset evidence.')
  if(!Array.isArray(model?.coefficients)||model.coefficients.length!==4||!model.coefficients.every(Number.isFinite)||!Number.isFinite(model?.intercept))errors.push('Invalid coefficients.')
  if(!m||!Number.isInteger(m.training_days)||m.training_days<28||!Number.isInteger(m.holdout_days)||m.holdout_days<7||m.training_rows!==m.training_days*24||m.holdout_rows!==m.holdout_days*24||![m.model_mae,m.baseline_mae].every(Number.isFinite)||m.model_mae<0||!(m.model_mae<m.baseline_mae))errors.push('Chronological evaluation did not beat the seasonal baseline.')
  if(['training_weekdays','holdout_weekdays'].some(k=>JSON.stringify(m?.[k])!==JSON.stringify([0,1,2,3,4,5,6])))errors.push('Training and test data must cover all seven weekdays.')
  const stamps=[m?.training_end,m?.holdout_start,m?.holdout_end,model?.trained_at].map(s=>typeof s==='string'&&/(Z|[+-]\d\d:\d\d)$/.test(s)?Date.parse(s):NaN)
  if(!stamps.every(Number.isFinite)||!(stamps[0]<=stamps[1]&&stamps[1]<stamps[2]&&stamps[2]<=stamps[3]))errors.push('Overlapping or invalid evaluation timestamps.')
  if(!Array.isArray(model?.validation_cases)||!model.validation_cases.length)errors.push('Missing export parity cases.')
  else if(!errors.length&&model.validation_cases.some((c:any)=>!Array.isArray(c?.features)||c.features.length!==4||!c.features.every(Number.isFinite)||!Number.isFinite(c.expected)||Math.abs(raw(model,c.features)-c.expected)>1e-8))errors.push('Export parity failed.')
  return errors
}
export function terminalForecast(bundle:any,terminal:string,at:string,now=Date.now()) {
  const stamp=Date.parse(at)
  if(!Number.isFinite(stamp)||stamp<now||stamp>now+7*86400000)return {status:'unavailable',reason:'Choose a forecast hour within the next seven days.',predictions:[]}
  const models=Array.isArray(bundle?.models)?bundle.models:[]
  return {status:'ok',at, predictions:['boardings','verified_bus_arrivals'].map(target=>{
    const model=models.find((m:any)=>m.terminal_id===terminal&&m.target===target&&insightModelErrors(m).length===0)
    if(!model){
      const evaluated=models.some((m:any)=>m.terminal_id===terminal&&m.target===target&&m.status==='evaluated')
      return {target,status:evaluated?'inactive':'untrained',count:null,reason:evaluated?'The evaluated artifact did not pass activation checks or did not improve on the historical baseline. No AI forecast is served.':'No current evaluated model. Collect complete real terminal hours; 35 days per terminal are required.'}
    }
    if(now-Date.parse(model.trained_at)>90*86400000)return {target,status:'expired',count:null,reason:'This model is over 90 days old. Retrain and evaluate on recent real observations.'}
    return {target,status:'ai',count:Math.round(raw(model,hourFeatures(at))),model_version:model.version,model_mae:model.metrics.model_mae,baseline_mae:model.metrics.baseline_mae,trained_at:model.trained_at}
  })}
}
