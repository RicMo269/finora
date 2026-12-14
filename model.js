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
function totals(p){const budget=Object.values(p.budgets).reduce((a,b)=>a+b,0),spent=p.expenses.reduce((a,e)=>a+(e.type==='refund'?-e.amount:e.amount),0),withdrawn=p.withdrawals.reduce((a,e)=>a+e.amount,0);return {budget,spent,remaining:budget-spent,withdrawn,account:p.opening===null?null:p.opening.booked-p.opening.pending+p.opening.transfer-spent,netWithdrawal:withdrawn-(p.closing?.returned||0)};}
function load(storage){const existing=storage.getItem(key);if(existing!==null){const v=JSON.parse(existing);if(v.version!==2||!Array.isArray(v.periods)||!Array.isArray(v.categories))throw Error('Ungültige Version 2');return v;}return migrate(JSON.parse(storage.getItem(oldKey)||'{}'));}
function save(storage,db){storage.setItem(key,JSON.stringify(db));}
function reconcile(expected,booked,pending,buffer,returned){if(!Number.isSafeInteger(booked)||![pending,buffer,returned].every(validMoney))throw Error("Ungültiger Kontostand");const available=booked-pending;return {available,difference:expected===null?null:available-expected,maximum:Math.max(0,available-buffer)};}
function editPeriod(db,id,start,end){const p=db.periods.find(x=>x.id===id);if(!p||p.closing)throw Error('Bitte Zeitraum zuerst wieder öffnen.');const valid=x=>/^\d{4}-\d{2}-\d{2}$/.test(x)&&!isNaN(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;if(!valid(start)||!valid(end)||start>end)throw Error('Ungültiger Zeitraum');if(db.periods.some(q=>q!==p&&start<=q.end&&end>=q.start))throw Error('Zeitraum überschneidet sich.');if(p.expenses.some(e=>e.date<start||e.date>end)||p.withdrawals.some(w=>w.date&&(w.date<start||w.date>end)))throw Error('Bestehende Buchungen oder Entnahmen liegen außerhalb des neuen Zeitraums.');p.start=start;p.end=end;db.periods.sort((a,b)=>a.start.localeCompare(b.start));}
function nextPeriod(periods,today){let last=[...periods].sort((a,b)=>a.end.localeCompare(b.end)).at(-1);let a=new Date((last?.end||today)+'T00:00:00Z');if(last)a.setUTCDate(a.getUTCDate()+1);let b=new Date(a);let day=b.getUTCDate();b.setUTCDate(1);b.setUTCMonth(b.getUTCMonth()+1);let max=new Date(Date.UTC(b.getUTCFullYear(),b.getUTCMonth()+1,0)).getUTCDate();b.setUTCDate(Math.min(day,max));b.setUTCDate(b.getUTCDate()-1);return [a.toISOString().slice(0,10),b.toISOString().slice(0,10)];}
function parseBankCSV(text){
 const rows=[];let row=[],cell='',quoted=false; text=text.replace(/^\uFEFF/,'');
 for(let i=0;i<text.length;i++){let c=text[i];if(c==='"'){if(quoted&&text[i+1]==='"'){cell+='"';i++;}else quoted=!quoted;}else if(!quoted&&c===';'){row.push(cell);cell='';}else if(!quoted&&(c==='\n'||c==='\r')){if(c==='\r'&&text[i+1]==='\n')i++;row.push(cell);rows.push(row);row=[];cell='';}else cell+=c;}if(quoted)throw Error('Unvollständige CSV-Datei');if(cell||row.length){row.push(cell);rows.push(row);}
 const h=rows.findIndex(r=>r.includes('Buchungsdatum')&&r.includes('Betrag (€)'));if(h<0)throw Error('DKB-Spalten nicht gefunden');const header=rows[h];const get=(r,k)=>r[header.indexOf(k)]||'';const dt=v=>{let m=v.trim().match(/^(\d{2})\.(\d{2})\.(\d{2}|\d{4})$/);if(!m)throw Error('Ungültiges Bankdatum');let d=(m[3].length===2?'20':'')+m[3]+'-'+m[2]+'-'+m[1];if(isNaN(Date.parse(d))||new Date(d).toISOString().slice(0,10)!==d)throw Error('Ungültiges Bankdatum');return d;};
 let result=[],ignored=0,counts=new Map();for(const r of rows.slice(h+1)){if(!r.some(x=>x.trim()))continue;if(r.length!==header.length)throw Error('Ungültige CSV-Zeile');let raw=get(r,'Betrag (€)').trim().replace(/\s/g,'').replace(/\./g,'').replace(',','.');if(!/^[+-]?\d+(?:\.\d{1,2})?$/.test(raw))throw Error('Ungültiger Bankbetrag');let amount=Math.round(Number(raw)*100);if(!Number.isSafeInteger(amount))throw Error('Ungültiger Bankbetrag');if(amount>=0||get(r,'Status').trim()!=='Gebucht'){ignored++;continue;}let bank={book:dt(get(r,'Buchungsdatum')),value:dt(get(r,'Wertstellung')),payee:get(r,'Zahlungsempfänger*in'),purpose:get(r,'Verwendungszweck'),kind:get(r,'Umsatztyp'),status:get(r,'Status'),amount:-amount};let base=JSON.stringify(bank),n=(counts.get(base)||0)+1;counts.set(base,n);bank.key=base+'#'+n;result.push(bank);}return {rows:result,ignored};
}
function sortExpenses(expenses,mode='date',direction='new',category='all'){const date=e=>mode==='book'?e.bank?.book||e.date:mode==='value'?e.bank?.value||e.date:e.date;return expenses.filter(e=>category==='all'||e.categoryId===category).slice().sort((a,b)=>(direction==='old'?1:-1)*date(a).localeCompare(date(b)));}
const api={parseBankCSV,sortExpenses,editPeriod,nextPeriod,reconcile,migrate,totals,load,save,key,oldKey};if(typeof module!=='undefined')module.exports=api;else root.FinoraModel=api;
})(globalThis);
