import {createClient} from 'npm:@supabase/supabase-js@2.99.0'
import {assignedRoadPath,checkFix,estimate,EtaUnavailable,roadRoute,routeDiagnostics,unavailableEstimate} from '../_shared/eta.ts'
import type {EtaResult,Fix,Point} from '../_shared/eta.ts'
import {approvedModel,modelStatus,TRAINING_REQUIREMENTS} from '../_shared/model-status.ts'
import model from './model.json' with {type:'json'}
import {arrivalInsights} from '../_shared/arrival-insights.ts'
const cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization,x-client-info,apikey,content-type','Access-Control-Allow-Methods':'POST,OPTIONS'}
const activeModel=approvedModel(model),status=modelStatus(model),routerUrl=Deno.env.get('ETA_ROUTING_URL')?.trim()??''
const paths=new Map<string,{expires:number,value:Promise<Awaited<ReturnType<typeof assignedRoadPath>>>}>()
const predictions=new Map<string,{expires:number,value:Promise<EtaResult>}>()
function cached<T>(cache:Map<string,{expires:number,value:Promise<T>}>,key:string,ttl:number,run:()=>Promise<T>){
 const old=cache.get(key);if(old&&old.expires>Date.now())return old.value
 for(const [k,v]of cache)if(v.expires<Date.now())cache.delete(k)
 if(cache.size>=200)cache.delete(cache.keys().next().value!)
 const value=run();cache.set(key,{expires:Date.now()+ttl,value});void value.catch(()=>cache.delete(key));return value
}
const reply=(body:unknown,http=200)=>Response.json(body,{status:http,headers:{...cors,'Cache-Control':'no-store'}})
const unavailable=(message:string,http=400)=>reply({source:'unavailable',status:'unavailable',minutes:null,road_distance_m:null,expected_arrival_at:null,message},http)
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
Deno.serve(async req=>{
 if(req.method==='OPTIONS')return new Response(null,{headers:cors})
 if(req.method!=='POST')return unavailable('Use POST.',405)
 try{
  if(Number(req.headers.get('content-length')??0)>1024)return unavailable('Request too large.',413)
  const text=await req.text();if(text.length>1024)return unavailable('Request too large.',413)
  let body:Record<string,unknown>;try{body=JSON.parse(text)}catch{return unavailable('Invalid JSON.')}
  if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).some(k=>!['trip_id','action'].includes(k)))return unavailable('Send only a trip ID and supported action. Destination coordinates come from the registered terminal.')
  const action=body.action??'predict'
  if(!['predict','status','diagnose','collect'].includes(String(action)))return unavailable('Unsupported action.')
  const url=Deno.env.get('SUPABASE_URL')!,key=Deno.env.get('SUPABASE_ANON_KEY')!
  const publicClient=createClient(url,key,{auth:{persistSession:false}})
  let staff=publicClient
  if(action!=='predict'){
   const authorization=req.headers.get('Authorization')??''
   if(!authorization.startsWith('Bearer '))return unavailable('Sign in for staff operations.',401)
   staff=createClient(url,key,{global:{headers:{Authorization:authorization}},auth:{persistSession:false}})
   const {data:{user},error}=await staff.auth.getUser()
   if(error||!user)return unavailable('Your session expired. Sign in again.',401)
   if(action==='status'){
    const {data,error}=await staff.rpc('eta_ai_status')
    if(error)return unavailable('Active administrator access required.',403)
    return reply({...data,model:status,requirements:TRAINING_REQUIREMENTS})
   }
   if(action==='collect'){
    const {error}=await staff.rpc('terminal_collection_authorized',{p_trip:body.trip_id})
    if(error)return unavailable('Only the assigned authorized adult operator can collect observations.',403)
   }else{
    const {data:profile}=await staff.from('profiles').select('role').eq('id',user.id).maybeSingle()
    const {data:trip}=await staff.from('trips').select('driver_id,created_by').eq('id',body.trip_id).maybeSingle()
    if(profile?.role!=='admin'&&!(profile?.role==='employee'&&trip&&(trip.driver_id===user.id||trip.created_by===user.id)))return unavailable('Assigned employee or administrator access required.',403)
   }
  }
  if(typeof body.trip_id!=='string'||!uuid.test(body.trip_id))return unavailable('Choose a valid trip.')
  const {data:context,error}=await publicClient.rpc('terminal_eta_context',{p_trip:body.trip_id})
  if(error)throw new Error('Terminal context unavailable')
  if(!context)return unavailable('This trip is not active or has finished.',404)
  if(context.terminal_review_required||!context.destination)return reply({source:'unavailable',status:'terminal_review_required',minutes:null,expected_arrival_at:null,message:'Legacy schedule needs registered terminals and scheduled arrival review.'})
  if(context.trip_status==='arrived')return reply({source:'unavailable',status:'arrived',minutes:null,expected_arrival_at:null,actual_arrival_at:context.actual_arrival_at,message:'Arrival at the destination terminal has been verified.'})
  const fix=context.location as Fix|null,destination:Point=[Number(context.destination.latitude),Number(context.destination.longitude)]
  let result:EtaResult,routePath:Point[]|undefined,routeSource:string|undefined
  try{
   const path=await cached(paths,JSON.stringify(context.route),20*60000,()=>assignedRoadPath(context.route,p=>roadRoute(routerUrl,p)))
   routePath=path.path;routeSource=path.source
   if(action==='diagnose')return reply({status:'ok',message:'Destination comes from the registered trip terminal. Corridor limit: 150 m.',route_path:routePath,route_source:routeSource,location:fix,destination:context.destination,diagnostics:fix?routeDiagnostics(fix,destination,routePath):null,model:status})
   checkFix(fix)
   result=await cached(predictions,JSON.stringify([body.trip_id,context.route,fix!.updated_at]),15000,()=>estimate(fix!,destination,path.path,p=>roadRoute(routerUrl,p),activeModel))
  }catch(e){
   if(!(e instanceof EtaUnavailable))throw e
   result=unavailableEstimate(e,fix)
  }
  if(action==='collect'){
   const service=createClient(url,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false}})
   const {data,error}=await service.rpc('record_terminal_observation',{p_trip:body.trip_id,p_observed:fix?.updated_at??null,p_distance:result.road_distance_m,p_minutes:result.routing_minutes??null,p_reason:result.status==='ok'?null:result.status})
   if(error)throw new Error('Observation write failed')
   return reply({status:'ok',processed:data?.status==='recorded'?1:0,reason:data?.reason,collection_status:data?.status})
  }
  return reply({...result,...arrivalInsights(result,activeModel,fix,context.scheduled_arrival_at),expected_arrival_at:result.minutes!=null&&fix?new Date(Date.parse(fix.updated_at)+result.minutes*60000).toISOString():null,destination:context.destination,scheduled_arrival_at:context.scheduled_arrival_at,...(action==='diagnose'?{route_path:routePath,route_source:routeSource,location:fix}:{} )})
 }catch{return unavailable('Arrival prediction is temporarily unavailable. Check the connection and terminal route configuration.',503)}
})
