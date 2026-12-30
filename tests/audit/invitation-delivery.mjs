// node tests/audit/invitation-delivery.mjs
// No Next server, external mail, Supabase or account is required.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {once} from 'node:events'
import {createServer} from 'node:http'
import {createRequire} from 'node:module'
import {fileURLToPath} from 'node:url'
import {build} from 'esbuild'

const companyId = randomUUID()
const agencyId = randomUUID()
const user = {id:randomUUID(),email:'owner@example.test'}
const tables = {
  companies:[{id:companyId,name:'Exempel & Co'}],
  agencies:[{id:agencyId,company_id:companyId,name:'Byrå & Co'}],
  profiles:[], company_members:[], agency_members:[],
  company_invitations:[], agency_invitations:[], email_deliveries:[],
}

// Query adapter shared by the invitation routes, delivery journal and link lookup.
const db = {
  from(table) {
    assert.ok(Object.hasOwn(tables,table),table)
    let rows = tables[table].slice()
    let patch
    const read = () => {
      if (patch) rows.forEach(row=>Object.assign(row,patch))
      return rows.map(row=>({
        ...row,
        companies:tables.companies.find(c=>c.id===row.company_id),
        agencies:tables.agencies.find(a=>a.id===row.agency_id),
      }))
    }
    return {
      insert(value) {
        rows = [{id:randomUUID(),...value}]
        tables[table].push(...rows)
        return this
      },
      update(value) {
        // Simulate an acceptance committed after the administrator read the row.
        if (value.status==='revoked' && fixture.renewBeforeRevoke) {
          fixture.renewBeforeRevoke.token_hash='synthetic-replacement'
          fixture.renewBeforeRevoke=null
        }
        if (value.status==='revoked' && fixture.acceptBeforeRevoke) {
          fixture.acceptBeforeRevoke.status='accepted'
          fixture.acceptBeforeRevoke=null
        }
        patch=value
        return this
      },
      select() { return this },
      eq(key,value) { rows=rows.filter(row=>row[key]===value); return this },
      in(key,values) { rows=rows.filter(row=>values.includes(row[key])); return this },
      lte(key,value) { rows=rows.filter(row=>row[key]<=value); return this },
      async maybeSingle() { assert.ok(rows.length<=1); return {data:read()[0]??null} },
      async single() { assert.equal(rows.length,1); return this.maybeSingle() },
      then(resolve) { resolve({data:read()}) },
    }
  },
  async rpc(name) {
    assert.equal(name,'check_email_exists')
    return {data:false}
  },
}
const fixture={companyId,agencyId,user,db}
const modules={
  '@/lib/supabase/server':'export const createClient=async()=>fixture.db, createServiceClient=()=>fixture.db',
  '@/lib/init':'export const ensureInitialized=()=>{}',
  '@/lib/auth/require-auth':'export const requireAuth=async()=>({user:fixture.user})',
  '@/lib/auth/rate-limit-durable':'export const checkDurableRateLimit=async()=>({ok:true})',
  '@/lib/api/client-ip':'export const clientIpKey=()=>"local"',
  '@/lib/api/with-route-context':'export const withRouteContext=(_,fn)=>(request,params)=>fn(request,{...fixture,supabase:fixture.db},params)',
  '@/lib/access/company':'export const resolveCompanyAccess=async()=>({canManageCompany:true})',
  '@/lib/platform/entitlement-limits':'export const assertCommercialLimit=async()=>({ok:true}), COMMERCIAL_LIMITS={}',
  '@/lib/agency/commercial':`export const assertAgencyStaffCapacity=async()=>({ok:true}),
    resolveManageableAgency=async()=>({ok:true,agencyId:fixture.agencyId,agencyCompanyId:fixture.companyId})`,
  '@/lib/logger':'export const createLogger=()=>({error(){},warn(){}})',
}
const root=fileURLToPath(new URL('../../',import.meta.url))
const bundle=await build({
  absWorkingDir:root, bundle:true, write:false, platform:'node', format:'cjs',
  external:['next/server','resend','zod'],
  stdin:{resolveDir:root,loader:'ts',contents:`
    import './extensions/general/email/index'
    export {POST as company} from './app/api/company/members/invite/route'
    export {DELETE as revokeCompany} from './app/api/company/members/invite/[id]/route'
    export {POST as agency, DELETE as revokeAgency} from './app/api/agency/staff/invite/route'
    export {GET as lookup} from './app/api/team/accept/route'
  `},
  plugins:[{name:'invitation-fixtures',setup(builder) {
    builder.onResolve({filter:/^@\//},({path})=>Object.hasOwn(modules,path)?{path,namespace:'fixture'}:undefined)
    builder.onLoad({filter:/.*/,namespace:'fixture'},({path})=>({contents:modules[path]}))
  }}],
})

// The installed Resend SDK performs its normal JSON serialization over local HTTP.
const attempts=[]
const mailbox=[]
let mode='reject'
const server=createServer(async (req,res)=>{
  const chunks=[]
  for await (const chunk of req) chunks.push(chunk)
  const message=JSON.parse(Buffer.concat(chunks).toString('utf8'))
  attempts.push(message)
  res.setHeader('content-type','application/json')
  if (mode==='reject') {
    res.writeHead(422)
    res.end(JSON.stringify({name:'validation_error',message:'Rejected locally'}))
  } else if (mode==='incomplete') {
    // The local mailbox got the envelope, but its provider receipt was lost.
    mailbox.push({message})
    res.end('{}')
  } else {
    const id=randomUUID()
    mailbox.push({id,message})
    res.end(JSON.stringify({id}))
  }
})
server.listen(0,'127.0.0.1')
await once(server,'listening')
const origin='http://127.0.0.1:'+server.address().port
Object.assign(process.env,{
  NODE_ENV:'production', RESEND_BASE_URL:origin, RESEND_API_KEY:'synthetic-local-only',
  RESEND_FROM_EMAIL:'outbox@example.test', NEXT_PUBLIC_APP_URL:origin,
})
const originalFetch=globalThis.fetch
globalThis.fetch=(url,options)=>{
  if (url!==origin+'/emails' || options?.method!=='POST') throw Error('Only local mail submission is allowed')
  return originalFetch(url,{...options,redirect:'error'})
}

function linkOf(message) {
  const links=[...message.html.matchAll(/href="([^"]+)"/g)]
  assert.equal(links.length,1)
  const link=new URL(links[0][1])
  assert.equal(link.origin,origin)
  assert.ok(/^\/invite\/nordklart_inv_[\w-]+$/.test(link.pathname))
  assert.ok(!link.search && !link.hash && message.text.includes(link.href))
  return link.pathname.split('/').at(-1)
}

try {
  const mod={}
  new Function('module','require','fixture',bundle.outputFiles[0].text)(mod,createRequire(import.meta.url),fixture)
  const api=mod.exports
  const lookup=token=>{
    const nextUrl=new URL('/api/team/accept',origin)
    nextUrl.searchParams.set('token',token)
    return api.lookup({nextUrl})
  }
  for(const kind of ['company','agency']) {
    const email=kind+'@example.test'
    const company=kind==='company'
    const name=company?tables.companies[0].name:tables.agencies[0].name
    const template=company?'company.member_invite':'agency.staff_invite'
    const role=company?'viewer':'accountant'
    const route=origin+(company?'/api/company/members/invite':'/api/agency/staff/invite')
    const request=(method,values)=>new Request(route,{method,headers:{'content-type':'application/json'},body:JSON.stringify(values)})
    const invite=()=>api[kind](request('POST',{email:' '+email.toUpperCase()+' ',role,agency_id:agencyId}))
    const pending=()=>tables[kind+'_invitations'].filter(row=>row.email===email&&row.status==='pending')
    const journal=()=>tables.email_deliveries.filter(row=>row.recipient===email&&row.template_key===template)
    const start=attempts.length
    const received=mailbox.length

    mode='reject'
    const rejection=await invite()
    assert.equal(rejection.status,502)
    assert.equal((await rejection.json()).delivery,'failed')
    assert.equal(attempts.length,start+1)
    assert.equal(mailbox.length,received)
    assert.deepEqual(journal().map(x=>x.status),['failed'])
    assert.equal(pending().length,0)
    assert.equal((await lookup(linkOf(attempts.at(-1)))).status,410)

    mode='accept'
    const retry=await invite()
    assert.equal(retry.status,company?200:201)
    const sent=(await retry.json()).data
    assert.equal(sent.status,'pending')
    assert.equal(sent.delivery,'submitted')
    assert.equal(sent.email,email)
    assert.ok(!('inviteUrl' in sent))
    assert.equal(mailbox.length,received+1)
    const {id:messageId,message}=mailbox.at(-1)
    assert.deepEqual(message.to,[email])
    assert.ok(message.from.includes('outbox@example.test'))
    assert.ok(message.subject.includes(name))
    assert.ok(message.html.includes(name.replace('&','&amp;')))
    assert.ok(message.text.includes(name) && message.text.includes(user.email))
    if(!company) assert.ok(message.text.includes('redovisningskonsult'))
    assert.equal(pending().length,1)
    assert.equal(pending()[0].role,role)
    assert.deepEqual(journal().map(x=>x.status),['failed','sent'])
    assert.equal(journal()[1].provider_message_id,messageId)
    assert.equal(journal()[1].company_id,companyId)
    const token=linkOf(message)
    const check=await lookup(token)
    assert.equal(check.status,200)
    assert.deepEqual((await check.json()).data,{type:kind,companyName:name,email,expired:false,alreadyHasAccount:false})
    assert.equal((await invite()).status,409)
    assert.equal(attempts.length,start+2)
    assert.equal(journal().length,2)

    const id=pending()[0].id
    const del=request('DELETE',{id,agency_id:agencyId})
    const revoked=company?await api.revokeCompany(del,{params:Promise.resolve({id})}):await api.revokeAgency(del)
    assert.equal(revoked.status,200)
    assert.equal((await revoked.json()).data.revoked,id)
    assert.equal(pending().length,0)
    assert.equal((await lookup(token)).status,410)

    mode='incomplete'
    const incomplete=await invite()
    assert.equal(incomplete.status,502)
    assert.equal((await incomplete.json()).delivery,'failed')
    assert.equal(pending().length,0)
    assert.equal(journal().at(-1).status,'failed')
    assert.equal(journal().at(-1).provider_message_id,null)
    assert.equal(mailbox.length,received+2)
    assert.equal(attempts.length,start+3)
    const lostReceipt=linkOf(mailbox.at(-1).message)
    assert.equal((await lookup(lostReceipt)).status,410)

    mode='accept'
    assert.equal((await invite()).status,company?200:201)
    assert.equal(pending().length,1)
    assert.equal(mailbox.length,received+3)
    assert.equal(attempts.length,start+4)
    assert.deepEqual(journal().map(x=>x.status),['failed','sent','failed','sent'])
    assert.equal((await lookup(linkOf(mailbox.at(-1).message))).status,200)
    // Company reuses its invitation row. Agency keeps a separate revoked row.
    for(const old of [token,lostReceipt]) assert.equal((await lookup(old)).status,company?404:410)
    const accepted=pending()[0]
    if(company) {
      fixture.renewBeforeRevoke=accepted
      const stale=await api.revokeCompany(request('DELETE',{}),{params:Promise.resolve({id:accepted.id})})
      assert.equal(stale.status,409)
      assert.equal(accepted.status,'pending')
    }
    fixture.acceptBeforeRevoke=accepted
    const lateDelete=request('DELETE',{id:accepted.id,agency_id:agencyId})
    const conflict=company?await api.revokeCompany(lateDelete,{params:Promise.resolve({id:accepted.id})}):await api.revokeAgency(lateDelete)
    assert.equal(accepted.status,'accepted')
    assert.ok([404,409].includes(conflict.status))
    console.log(kind,'OK: rejection, retry, receipt, lookup, duplicate, revocation, missing receipt, new link, late revoke')
  }
} finally {
  globalThis.fetch=originalFetch
  server.close()
  server.closeAllConnections()
}
