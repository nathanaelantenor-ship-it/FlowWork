import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { mountWorkspace } from '../src/workspace/generated.js';

test('link direto ao ADM solicita a senha e o bloqueio remove os dados da tela',async t=>{
 const html=await readFile(new URL('../index.html',import.meta.url),'utf8');
 const {window}=new JSDOM(html,{url:'https://flowork.example/#admin'});
 for(const key of ['window','document','FormData','AbortController','location','history'])globalThis[key]=key==='window'?window:window[key];
 window.scrollTo=()=>{};
 const controller=new AbortController();
 t.after(()=>{controller.abort();window.close()});
 let until=null;
 const options={
  signal:controller.signal,displayName:'Admin de teste',file:async()=>null,sync:{enqueue(){return true}},
  openAccount(){},refreshStatus(){},startOperation(){return ()=>{}},
  usageChoices:{admin:true,configured:true},
  usage:{
   visit:async()=>{},
   async dashboard(){
    if(!until)throw new Error('admin_password_required');
    return {unlock_until:until,total:1,registered:1,day:'2026-11-28',users:[{id:'tester',email:'tester@example.test'}]};
   },
   async adminAccess({access_password,lock_access}){
    if(lock_access){until=null;return {status:'locked'}}
    if(access_password!=='fixture-admin-password')return {status:'invalid'};
    until=new Date(Date.now()+900000).toISOString();
    return {status:'unlocked',unlock_until:until};
   }
  }
 };
 mountWorkspace(options,null);
 await delay(0);
 const main=document.querySelector('#main');
 const form=()=>main.querySelector('[data-form="admin-unlock"]');
 const submit=async password=>{
  form().elements.access_password.value=password;
  form().requestSubmit();
  await delay(0);
 };
 assert.ok(form());
 assert.doesNotMatch(main.textContent,/tester@example.test/);
 await submit('incorrect');
 assert.match(form().textContent,/incorreta/);
 assert.equal(form().elements.access_password.value,'');
 await submit('fixture-admin-password');
 assert.match(main.textContent,/tester@example.test/);
 main.querySelector('[data-act="admin-user|tester"]').click();
 assert.match(document.querySelector('#overlay').textContent,/tester@example.test/);
 main.querySelector('[data-act="admin-lock"]').click();
 await delay(0);
 assert.equal(until,null);
 assert.ok(form());
 assert.doesNotMatch(main.textContent,/tester@example.test/);
 assert.equal(document.querySelector('#overlay').textContent,'');
});
