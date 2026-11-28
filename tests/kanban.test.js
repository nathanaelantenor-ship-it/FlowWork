import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { mountWorkspace } from '../src/workspace/generated.js';

test('Kanban preserva dados antigos e salva checklists, etiquetas, links e ações do cartão',async t=>{
 const html=await readFile(new URL('../index.html',import.meta.url),'utf8');
 const {window}=new JSDOM(html,{url:'https://flowork.example/#crm'});
 for(const key of ['window','document','FormData','AbortController','location','history'])globalThis[key]=key==='window'?window:window[key];
 window.scrollTo=()=>{};
 const controller=new AbortController();
 const data={
  profile:{name:'Teste'},preferences:{},tasks:[],events:[],goals:[],clients:[],folders:[],categories:[],finance:[],
  social:[],idv:[{id:'project',name:'Projeto anterior',note:'Descrição privada',stage:'Onboarding',done:[0,1]}],
  content:[],study:[],docs:[],maps:[],templates:[],
  crm:[{id:'first',name:'Primeiro lead',client:'Marca 1',stage:'Novo lead',note:'Descrição detalhada'},{id:'second',name:'Segundo lead',client:'Marca 2',stage:'Novo lead'}],
  serviceSettings:{'svc-web':{stages:['Briefing','Entrega'],steps:['Revisar'],note:'Site'}},
  'svc-web':[{id:'site',name:'Site de teste',stage:'Briefing',done:[0]}]
 };
 const services={
  signal:controller.signal,displayName:'Teste',file:async()=>null,sync:{enqueue(){return true}},
  openAccount(){},refreshStatus(){},startOperation(){return ()=>{}}
 };
 const view=mountWorkspace(services,data);
 t.after(()=>{controller.abort();view.clear();window.close()});
 const q=selector=>document.querySelector(selector);
 const click=action=>{const el=q('[data-act="'+action+'"]');assert.ok(el,action);el.click()};
 const wait=()=>delay(0);
 const form=()=>q('#overlay form[data-form^="card|"]');
 const values=()=>view.snapshot();
 const fill=(field,value,index=0)=>{
  const input=form().querySelectorAll('[name="'+field+'"]')[index];
  input.value=value;
  input.dispatchEvent(new window.Event('input',{bubbles:true}));
 };
 const save=async()=>{form().requestSubmit();await wait()};

 click('board-expand|crm');
 assert.ok(q('.kanban-shell.expanded'));
 document.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
 assert.equal(q('.kanban-shell.expanded'),null);
 assert.doesNotMatch(q('[data-card="first"]').textContent,/Descrição detalhada/);
 click('open|crm|second');
 fill('boardPosition','first');
 click('content-tab|checklists');
 click('board-add-checklist');
 fill('boardChecklistName','Contato');
 click('board-add-item');
 fill('boardItem','Responder');
 form().elements.boardItemDone.click();
 assert.equal(q('#overlay progress').value,1);
 click('content-tab|details');
 click('board-add-label');
 fill('boardLabelName','Urgente');
 fill('boardLabelColor','#dc5225');
 click('content-tab|references');
 click('reference-add');
 fill('refTitle','Portfólio');
 fill('refUrl','https://example.test/portfolio');
 click('reference-add');
 fill('refTitle','Vídeo',1);
 fill('refUrl','https://youtu.be/ADEMO123456',1);
 assert.equal(form().querySelectorAll('.reference-preview').length,2);
 click('content-tab|activity');
 fill('boardComment','Primeiro contato feito.');
 await save();

 const row=values().crm[0];
 assert.equal(row.id,'second');
 assert.equal(row.boardChecklists[0].items[0].done,true);
 assert.deepEqual(row.boardLabels,[{name:'Urgente',color:'#dc5225'}]);
 assert.equal(row.refs.length,2);
 assert.match(q('[data-card="second"]').textContent,/Urgente.*100%/s);
 assert.equal(row.boardComments[0].text,'Primeiro contato feito.');

 click('board-complete|crm|second');
 assert.equal(values().crm[0].boardComplete,true);
 const filter=q('[data-form="board-filter|crm"]');
 filter.elements.label.selectedIndex=1;
 filter.requestSubmit();
 await wait();
 assert.equal(q('[data-card="first"]'),null);
 click('board-clear|crm');
 assert.ok(q('[data-card="first"]'));

 click('open|crm|second');
 assert.match(q('[data-pane=activity]').textContent,/Primeiro contato feito/);
 click('board-copy|crm|second');
 const copied=values().crm.at(-1);
 assert.equal(copied.boardChecklists[0].items[0].done,false);
 assert.equal(copied.refs.length,2);
 assert.equal(copied.boardComments,undefined);

 click('open|crm|second');
 click('board-archive|crm|second');
 assert.equal(q('[data-card="second"]'),null);
 click('board-archive-list|crm');
 click('board-restore|crm|second');
 assert.ok(q('[data-card="second"]'));
 assert.equal(values().crm.find(x=>x.id==='first').note,'Descrição detalhada');

 click('go|idv');
 assert.equal(q('[data-card="project"] progress').value,2);
 click('open|idv|project');
 assert.equal(form().elements.note.value,'Descrição privada');
 click('close');
 click('go|svc-web');
 assert.equal(q('[data-card="site"] progress').value,1);
});
