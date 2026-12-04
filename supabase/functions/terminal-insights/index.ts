import {createClient} from 'npm:@supabase/supabase-js@2.99.0'
import {terminalForecast,INSIGHT_REQUIREMENTS} from '../_shared/terminal-insights.ts'
import models from './models.json' with {type:'json'}
const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization,x-client-info,apikey,content-type','Access-Control-Allow-Methods':'POST,OPTIONS','Cache-Control':'no-store'}
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers})
Deno.serve(async req=>{
 if(req.method==='OPTIONS')return new Response(null,{headers})
 if(req.method!=='POST')return reply({error:'Use POST.'},405)
 try{
  const authorization=req.headers.get('authorization')??''
  if(!authorization.startsWith('Bearer '))return reply({error:'Sign in as staff.'},401)
  const client=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_ANON_KEY')!,{global:{headers:{Authorization:authorization}},auth:{persistSession:false}})
  const {data:{user},error}=await client.auth.getUser()
  if(error||!user?.email_confirmed_at)return reply({error:'Verified session required.'},401)
  const {data:status,error:denied}=await client.rpc('terminal_insight_status')
  if(denied)return reply({error:'Employee or administrator access required.'},403)
  const text=await req.text()
  if(text.length>1024)return reply({error:'Request too large.'},413)
  const body=JSON.parse(text)
  if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).some(k=>!['terminal_id','at'].includes(k)))return reply({error:'Send only terminal_id and an optional forecast hour.'},400)
  const terminal=status.terminals.find((t:any)=>t.terminal_id===body.terminal_id)
  if(!terminal)return reply({error:'Choose an active registered terminal.'},400)
  const at=body.at??new Date(Math.ceil(Date.now()/3600000)*3600000).toISOString()
  if(typeof at!=='string'||!/(Z|[+-]\d\d:\d\d)$/.test(at)||Date.parse(at)%3600000!==0)return reply({error:'Use a whole forecast hour with timezone.'},400)
  return reply({...terminal,...terminalForecast(models,body.terminal_id,at),requirements:INSIGHT_REQUIREMENTS})
 }catch{return reply({error:'Terminal insights unavailable. Check the connection and deployment.'},503)}
})
