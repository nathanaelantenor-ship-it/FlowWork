import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import { mountWorkspace } from '../src/workspace/generated.js';

test('Home exibe próximos compromissos, clientes ativos e valores conforme a preferência',async t=>{
 const html=await readFile(new URL('../index.html',import.meta.url),'utf8');
 const {window}=new JSDOM(html,{url:'https://flowork.example/#home'});
 for(const key of ['window','document','FormData','AbortController','location','history'])globalThis[key]=key==='window'?window:window[key];
 window.scrollTo=()=>{};
 const controller=new AbortController();
 t.after(()=>{controller.abort();window.close()});
 const today=new Date().toLocaleDateString('sv-SE',{timeZone:'America/Sao_Paulo'});
 const day=n=>new Date(Date.parse(today+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
 const money=(id,name,ledger,type,amount,offset,status='Previsto')=>({id,name,ledger,type,amount,date:day(offset),status,category:'cat4'});
 const workspace={
  profile:{name:'Teste'},preferences:{reminders:false},tasks:[],crm:[],idv:[],social:[],content:[],study:[],docs:[],maps:[],templates:[],folders:[],categories:[],
  events:[{id:'old',name:'Passado',day:day(-1),time:'09:00'},
   ...Array.from({length:11},(_,i)=>({id:'event'+i,name:'Reunião '+i,day:day(i+1),time:'10:00'})).reverse()],
  clients:[{id:'active',name:'Cliente Orla',state:'Ativo',photo:'client-photo'},{id:'paused',name:'Cliente Acme',state:'Pausado'}],
  goals:[{id:'low',name:'Reserva',target:100,contributions:[{amount:10}]},{id:'done',name:'Concluída',target:100,contributions:[{amount:100}]},
   {id:'high',name:'Equipamentos',target:100,contributions:[{amount:90}]}],
  finance:[money('work-in','Receita do estúdio','empresa','in',444,1),money('work-out','Despesa Adobe','empresa','out',222,2),
   money('paid','Entrada realizada','empresa','in',123,0,'Realizado'),
   money('personal-in','Salário previsto','pessoal','in',555,1),money('personal-out','Despesa pessoal','pessoal','out',333,2)]
 };
 let saved;
 mountWorkspace({signal:controller.signal,displayName:'Teste',file:async()=>null,
  sync:{enqueue(snapshot){saved=structuredClone(snapshot);return true}},refreshStatus(){},startOperation(){return ()=>{}}
 },workspace);
 const click=act=>{const e=document.querySelector('[data-act="'+act+'"]');assert.ok(e,act);e.click()};
 const text=selector=>document.querySelector(selector).textContent;
 assert.match(text('.fw-pulse'),/444,00/);
 assert.match(text('.fw-home-movement'),/123,00/);
 assert.match(text('.fw-home-movement'),/Despesa Adobe/);
 assert.doesNotMatch(text('.fw-home-movement'),/Despesa pessoal/);
 assert.equal(document.querySelectorAll('.fw-agenda-entry').length,10);
 assert.equal(document.querySelector('.fw-agenda-entry b').textContent,'Reunião 0');
 assert.match(text('.fw-agenda-entry time'),/10:00/);
 assert.deepEqual(Array.from(document.querySelectorAll('.fw-client-balloon strong'),e=>e.textContent),['Cliente Orla']);
 assert.equal(document.querySelector('.fw-client-balloon img').dataset.localImg,'client-photo');
 assert.deepEqual(Array.from(document.querySelectorAll('.fw-goal-mini b'),e=>e.textContent),['90%','10%']);

 click('money-visibility|incoming');
 assert.equal(saved.preferences.hideAmounts,true);
 assert.equal(text('.fw-balance'),'*****');
 assert.doesNotMatch(text('.fw-home-movement'),/123,00|444,00|222,00/);
 click('ledger|Pessoal');
 assert.match(text('.fw-home-movement'),/Despesa pessoal/);
 assert.doesNotMatch(text('.fw-home-movement'),/333,00|Despesa Adobe/);
 click('go|finance');
 assert.doesNotMatch(text('#main'),/555,00|333,00/);
 assert.equal(document.querySelector('.fw-forecast-bar'),null);
 click('money-visibility|finance');
 assert.match(text('#main'),/555,00/);
 assert.equal(saved.preferences.hideAmounts,false);
 assert.deepEqual(saved.finance,workspace.finance);
 click('go|agenda');
 assert.equal(document.querySelectorAll('.fw-agenda-entry').length,10);
});
