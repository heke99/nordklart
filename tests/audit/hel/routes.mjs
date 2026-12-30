import {webPath,read,repo,out} from '../inventory.mjs'
import {execFileSync} from 'node:child_process'
import {writeFileSync,mkdirSync} from 'node:fs'
import ts from 'typescript'

const files=execFileSync('git',['ls-files','--','app','lib','components','extensions','hooks','public'],{cwd:repo,encoding:'utf8'}).trim().split('\n')
const targets=new Set(files.filter(f=>f.startsWith('app/')&&/\/(page|route)\.tsx?$/.test(f)).map(webPath))
const pub=new Set(files.filter(f=>f.startsWith('public/')).map(f=>f.substring(6)))
const choices=[...targets].filter(t=>t.includes('[')).map(t=>[t,new RegExp('^'+t.split('/').map(k=>k.startsWith('[[...')?'__':k.startsWith('[...')?'.+':k.startsWith('[')?'[^/]+':k.replace(/[.]/g,'\\.')).join('/').replace('/__','(?:/.*)?')+'$')])
const rows=[],privateRows=[]
const route=u=>targets.has(u)?u:pub.has(u)?'public':choices.find(([,r])=>r.test(u))?.[0]??'Kontrollera'
function inspect(f){
 const src=ts.createSourceFile(f,read(f),ts.ScriptTarget.Latest,true)
 function walk(n){
   let value,kind=''
   if(ts.isJsxAttribute(n)&&['href','action'].includes(n.name.getText())) {kind=n.name.getText();value=n.initializer}
   if(ts.isPropertyAssignment(n)&&['href','redirectTo','returnUrl','cancelUrl','successUrl','actionUrl','link'].includes(n.name.getText())){kind=n.name.getText();value=n.initializer}
   if(ts.isCallExpression(n)&&/(^redirect$|^permanentRedirect$|^router\.(replace|push|prefetch)$|^window.open$|^(window\.)?location\.(assign|replace)$)/.test(n.expression.getText())){kind=n.expression.getText();value=n.arguments[0]}
   if(ts.isBinaryExpression(n)&&/^(window\.)?location\.href$/.test(n.left.getText())){kind='location.href';value=n.right}
   function visit(v){
     if(!v)return
     if(ts.isJsxExpression(v)||ts.isParenthesizedExpression(v))return visit(v.expression)
     if(ts.isConditionalExpression(v)){visit(v.whenTrue);visit(v.whenFalse);return}
     const url=ts.isStringLiteralLike(v)?v.text:ts.isTemplateExpression(v)?v.head.text+v.templateSpans.map(s=>'[värde]'+s.literal.text).join(''):''
     if(!url.startsWith('/')||url.startsWith('//'))return
     const path=url.split(/[?#]/)[0],params=[...new URLSearchParams(url.split('?')[1]||'').keys()].join(',')
     const line=src.getLineAndCharacterOfPosition(v.getStart(src)).line+1
     const r=[f,line,kind,path,params||'—',route(path)]
     if(r.some(x=>/[\t\n]/.test(String(x))))throw Error(f)
     rows.push(r)
     privateRows.push([...r,url])
   }
   visit(value)
   ts.forEachChild(n,walk)
 }
 walk(src)
}
for(const f of files)if(/\.tsx?$/.test(f)&&!/(^|\/)__tests__\/|\.(test|spec)\./.test(f))inspect(f)
mkdirSync(out+'/hel',{recursive:true})
writeFileSync(out+'/hel/urls.json',JSON.stringify(privateRows))
writeFileSync(repo+'/docs/audits/system/underlag/hel-kod.tsv',[['Fil','Rad','Anrop','Mål','Parameternamn','Sidmall eller resurs'],...rows].map(r=>r.join('\t')).join('\n')+'\n')
console.log(rows.length,rows.filter(r=>r[5]==='Kontrollera').length,rows.filter(r=>r[4]!=='—').length)
