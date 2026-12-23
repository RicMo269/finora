/* Finora 2 – Datenmodell, alle Geldbeträge in Cent. */
(function(root){
'use strict';
const names=['Lebensmittel','Freizeit','Kleidung','Mobilität','Sonstiges'];
const oldKey='finora-v1', key='finora-v2';
const validMoney=n=>Number.isSafeInteger(n)&&n>=0;
const date=(y,m,d)=>`${y}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
function migrate(old){
 if(!old||typeof old!=='object'||Array.isArray(old))throw Error('Ungültige Sicherung');
 const categories=names.map((name,i)=>({id:`legacy-${i}`,name,archived:false}));
 const periods=Object.entries(old).sort(([a],[b])=>a.localeCompare(b)).map(([k,r])=>{
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(k)||!r||!Array.isArray(r.budgets)||r.budgets.length!==5||!r.budgets.every(validMoney)||!Array.isArray(r.expenses)||!Array.isArray(r.transfers)||!r.transfers.every(n=>validMoney(n)&&n>0))throw Error('Ungültiger Zeitraum: '+k);
 const [y,m]=k.split('-').map(Number), start=date(y,m,14),end=date(m===12?y+1:y,m===12?1:m+1,13);
 const expenses=r.expenses.map((e,i)=>{if(!e||!validMoney(e.amount)||!e.amount||!Number.isInteger(e.cat)||e.cat<0||e.cat>4||typeof e.note!=='string'||typeof e.date!=='string')throw Error('Ungültige Ausgabe: '+k);return {id:`${k}-e${i}`,amount:e.amount,categoryId:categories[e.cat].id,note:e.note,date:e.date,type:'expense'};});
 return {id:k,start,end,budgets:Object.fromEntries(categories.map((c,i)=>[c.id,r.budgets[i]])),expenses,withdrawals:r.transfers.map((amount,i)=>({id:`${k}-t${i}`,amount,date:null})),opening:null,closing:null};
 });
 return {version:2,settings:{accountName:'',reserveName:'',defaultTransfer:0,defaultWithdrawal:0,buffer:0},categories,periods};
}
function totals(p){const budget=p.totalBudget??(Object.values(p.budgets).reduce((a,b)=>a+b,0)||p.opening?.transfer||0),spent=p.expenses.reduce((a,e)=>a+(e.type==='refund'?-e.amount:e.amount),0),withdrawn=p.withdrawals.reduce((a,e)=>a+e.amount,0);return {budget,spent,remaining:budget-spent,withdrawn,account:p.opening===null?null:p.opening.booked-p.opening.pending+p.opening.transfer+(p.otherNet||0)-spent,netWithdrawal:withdrawn-(p.closing?.returned||0)};}
function openingEstimate(current,transfer,spent,other=0){return current-transfer+spent-other;}
function continuity(db,p){const prev=db.periods.filter(q=>q.id!==p.id&&endAt(q)<=startAt(p)).sort((a,b)=>endAt(b).localeCompare(endAt(a)))[0];if(!prev?.closing||!p.opening||!p.accountName||prev.accountName?.trim().toLowerCase()!==p.accountName.trim().toLowerCase())return null;if(endAt(prev)!==startAt(p))return null;const end=prev.closing.booked-prev.closing.returned;return {end,start:p.opening.booked,difference:p.opening.booked-end,key:JSON.stringify([prev.id,end,p.opening.booked,p.accountName,p.start])};}
function load(storage){const existing=storage.getItem(key);if(existing!==null){const v=JSON.parse(existing);if(v.version!==2||!Array.isArray(v.periods)||!Array.isArray(v.categories))throw Error('Ungültige Version 2');return v;}return migrate(JSON.parse(storage.getItem(oldKey)||'{}'));}
function save(storage,db){storage.setItem(key,JSON.stringify(db));}
function reconcile(expected,booked,pending,buffer,returned){if(!Number.isSafeInteger(booked)||![pending,buffer,returned].every(validMoney))throw Error("Ungültiger Kontostand");const available=booked-pending;return {available,difference:expected===null?null:available-expected,maximum:Math.max(0,available-buffer)};}
const startAt=p=>p.start+'T'+(p.startTime||'00:00');
function endAt(p){if(p.endTime)return p.end+'T'+p.endTime;let d=new Date(p.end+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+1);return d.toISOString().slice(0,10)+'T00:00';}
const overlaps=(a,b)=>startAt(a)<endAt(b)&&startAt(b)<endAt(a);
const contains=(p,date,time)=>!!date&&(time?date+'T'+time>=startAt(p)&&date+'T'+time<endAt(p):date+'T00:00'<endAt(p)&&date+'T23:59'>=startAt(p));
function validPeriod(p){const valid=x=>/^\d{4}-\d{2}-\d{2}$/.test(x)&&!isNaN(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;const time=x=>x==null||/^([01]\d|2[0-3]):[0-5]\d$/.test(x);return valid(p.start)&&valid(p.end)&&time(p.startTime)&&time(p.endTime)&&startAt(p)<endAt(p);}
function editPeriod(db,id,start,end,startTime,endTime){const p=db.periods.find(x=>x.id===id);if(!p)throw Error('Zeitraum nicht gefunden.');const q={start,end,startTime,endTime};if(!validPeriod(q))throw Error('Ungültiger Zeitraum');if(p.expenses.some(e=>!contains(q,e.date,e.time))||p.withdrawals.some(w=>w.date&&!contains(q,w.date)))throw Error('Bestehende Buchungen oder Entnahmen liegen außerhalb des neuen Zeitraums.');Object.assign(p,q);db.periods.sort((a,b)=>startAt(a).localeCompare(startAt(b)));}
function nextPeriod(periods,today){let last=[...periods].sort((a,b)=>a.end.localeCompare(b.end)).at(-1);let a=new Date((last?.end||today)+'T00:00:00Z');if(last)a.setUTCDate(a.getUTCDate()+1);let b=new Date(a);let day=b.getUTCDate();b.setUTCDate(1);b.setUTCMonth(b.getUTCMonth()+1);let max=new Date(Date.UTC(b.getUTCFullYear(),b.getUTCMonth()+1,0)).getUTCDate();b.setUTCDate(Math.min(day,max));b.setUTCDate(b.getUTCDate()-1);return [a.toISOString().slice(0,10),b.toISOString().slice(0,10)];}
function parseBankCSV(text){
 const rows=[];let row=[],cell='',quoted=false; text=text.replace(/^\uFEFF/,'');
 for(let i=0;i<text.length;i++){let c=text[i];if(c==='"'){if(quoted&&text[i+1]==='"'){cell+='"';i++;}else quoted=!quoted;}else if(!quoted&&c===';'){row.push(cell);cell='';}else if(!quoted&&(c==='\n'||c==='\r')){if(c==='\r'&&text[i+1]==='\n')i++;row.push(cell);rows.push(row);row=[];cell='';}else cell+=c;}if(quoted)throw Error('Unvollständige CSV-Datei');if(cell||row.length){row.push(cell);rows.push(row);}
 const h=rows.findIndex(r=>r.includes('Buchungsdatum')&&r.includes('Betrag (€)'));if(h<0)throw Error('CSV-Spalten nicht unterstützt: Buchungsdatum und Betrag (€) erforderlich');const header=rows[h];const get=(r,k)=>r[header.indexOf(k)]||'';const dt=v=>{let m=v.trim().match(/^(\d{2})\.(\d{2})\.(\d{2}|\d{4})$/);if(!m)throw Error('Ungültiges Bankdatum');let d=(m[3].length===2?'20':'')+m[3]+'-'+m[2]+'-'+m[1];if(isNaN(Date.parse(d))||new Date(d).toISOString().slice(0,10)!==d)throw Error('Ungültiges Bankdatum');return d;};
 let result=[],ignored=0,counts=new Map();for(const r of rows.slice(h+1)){if(!r.some(x=>x.trim()))continue;if(r.length!==header.length)throw Error('Ungültige CSV-Zeile');let raw=get(r,'Betrag (€)').trim().replace(/\s/g,'').replace(/\./g,'').replace(',','.');if(!/^[+-]?\d+(?:\.\d{1,2})?$/.test(raw))throw Error('Ungültiger Bankbetrag');let amount=Math.round(Number(raw)*100);if(!Number.isSafeInteger(amount))throw Error('Ungültiger Bankbetrag');if(amount===0||get(r,'Status').trim()!=='Gebucht'){ignored++;continue;}let bank={book:dt(get(r,'Buchungsdatum')),value:dt(get(r,'Wertstellung')),payee:get(r,'Zahlungsempfänger*in'),purpose:get(r,'Verwendungszweck'),kind:get(r,'Umsatztyp'),status:get(r,'Status'),amount:Math.abs(amount)};if(amount>0)bank.type='refund';let base=JSON.stringify(bank),n=(counts.get(base)||0)+1;counts.set(base,n);bank.key=base+'#'+n;result.push(bank);}return {rows:result,ignored};
}
function sortExpenses(expenses,mode='date',direction='new',category='all'){const date=e=>mode==='book'?e.bank?.book||e.date:mode==='value'?e.bank?.value||e.date:e.date;return expenses.filter(e=>category==='all'||e.categoryId===category).slice().sort((a,b)=>(direction==='old'?1:-1)*(date(a).localeCompare(date(b))||(a.time||'').localeCompare(b.time||'')));}
function categoryWeeks(start,end){const weeks=[];let d=new Date(start+'T00:00:00Z');while(d.toISOString().slice(0,10)<=end){const a=d.toISOString().slice(0,10);let b=new Date(d);b.setUTCDate(b.getUTCDate()+6);weeks.push({start:a,end:b.toISOString().slice(0,10)>end?end:b.toISOString().slice(0,10)});d.setUTCDate(d.getUTCDate()+7);}return weeks;}
function validAllocationRules(rules,categories){
 if(!rules||typeof rules!=='object'||Array.isArray(rules))return false;
 const ids=new Set(categories.map(c=>c.id));
 for(const [id,source] of Object.entries(rules)){if(!ids.has(id)||!ids.has(source)||id===source)return false;const seen=new Set([id]);let next=source;while(next){if(seen.has(next))return false;seen.add(next);next=Object.hasOwn(rules,next)?rules[next]:null;}}
 return true;
}
function categorySpending(p,categories,start=p.start,end=p.end){
 const actual=new Map(),funded=new Map(),foreign=new Map(),covered=new Map();
 const add=(m,k,n)=>m.set(k,(m.get(k)||0)+n);
 for(const e of p.expenses){if(e.date<start||e.date>end)continue;const n=e.type==='refund'?-e.amount:e.amount,source=e.budgetCategoryId||e.categoryId;add(actual,e.categoryId,n);add(funded,source,n);if(source!==e.categoryId){if(!foreign.has(source))foreign.set(source,new Map());if(!covered.has(e.categoryId))covered.set(e.categoryId,new Map());add(foreign.get(source),e.categoryId,n);add(covered.get(e.categoryId),source,n);}}
 const auto=new Map(),uncovered=new Map(),rules=p.autoAllocation||{};
 if(validAllocationRules(rules,categories)){
 const base=new Map(funded);
 for(const c of categories){const id=c.id,source=Object.hasOwn(rules,id)?rules[id]:null,budget=p.budgets[id]||0;if(!source||!budget)continue;
 const own=(base.get(id)||0)-[...(foreign.get(id)||[])].reduce((n,x)=>n+x[1],0);
 const need=Math.max(0,own-budget),available=Math.max(0,(p.budgets[source]||0)-Math.max(0,funded.get(source)||0));const amount=Math.min(need,available);
 uncovered.set(id,need-amount);if(!amount)continue;auto.set(id,amount);add(funded,id,-amount);add(funded,source,amount);
 if(!foreign.has(source))foreign.set(source,new Map());if(!covered.has(id))covered.set(id,new Map());add(foreign.get(source),id,amount);add(covered.get(id),source,amount);
 }}
 return categories.filter(c=>!c.archived||c.id in p.budgets||actual.has(c.id)||funded.has(c.id)||Object.hasOwn(rules,c.id)).map(c=>({id:c.id,name:c.name,budget:p.budgets[c.id]||0,spent:actual.get(c.id)||0,funded:funded.get(c.id)||0,foreign:[...(foreign.get(c.id)||[])],covered:[...(covered.get(c.id)||[])],auto:auto.get(c.id)||0,uncovered:uncovered.get(c.id)||0}));
}
function statisticsSummary(periods,categories){
 const result={budget:0,spent:0,remaining:0,withdrawn:0,returned:0,closed:0,categories:[]};
 const rows=new Map(categories.map(c=>[c.id,{name:c.name,spent:0,count:0}]));
 for(const p of periods){const t=totals(p);result.budget+=t.budget;result.spent+=t.spent;result.withdrawn+=t.withdrawn;result.returned+=p.closing?.returned||0;if(p.closing)result.closed++;
 for(const e of p.expenses){if(!rows.has(e.categoryId))rows.set(e.categoryId,{name:'Unbekannte Kategorie',spent:0,count:0});const row=rows.get(e.categoryId);row.spent+=e.type==='refund'?-e.amount:e.amount;row.count++;}}
 result.remaining=result.budget-result.spent;result.categories=[...rows.values()];return result;
}
const api={validAllocationRules,statisticsSummary,startAt,endAt,contains,overlaps,validPeriod,categoryWeeks,categorySpending,openingEstimate,continuity,parseBankCSV,sortExpenses,editPeriod,nextPeriod,reconcile,migrate,totals,load,save,key,oldKey};if(typeof module!=='undefined')module.exports=api;else root.FinoraModel=api;
})(globalThis);
