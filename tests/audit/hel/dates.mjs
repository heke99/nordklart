import pg from 'pg'
import assert from 'node:assert/strict'
import { sql } from '../ui/lab.mjs'
if (!sql('show data_directory').endsWith('/pghel14')) throw Error('Local pghel14 fixture required')
const client = new pg.Client({host:'127.0.0.1', port:58433, database:'postgres', user:'postgres'})
await client.connect()
try {
  const {rows}=await client.query("select d as value, d::text as literal from (values (date '2026-01-01'), (date '2026-08-01'), (date '2026-12-31')) t(d)")
  for (const {value,literal} of rows){
    const local=[value.getFullYear(),String(value.getMonth()+1).padStart(2,'0'),String(value.getDate()).padStart(2,'0')].join('-')
    const iso=value.toISOString().slice(0,10)
    assert.equal(local,literal)
    assert.equal(local===iso,process.env.TZ==='UTC')
    console.log(process.env.TZ,literal,local,iso)
  }
}finally{await client.end()}
