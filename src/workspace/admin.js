let usageChoices=services.usageChoices?.configured!==undefined?services.usageChoices:null;
const adminState={page:1,filter:'all',search:'',result:null,busy:false,error:false,request:0,
 locked:false,accessBusy:false,accessMessage:'',expiresAt:0,timer:null};
let visitDay='', trackedAreas=new Set();

function recordWorkspaceVisit(){
 if(!usageChoices||services.signal.aborted||document.visibilityState==='hidden')return;
 const day=new Date().toLocaleDateString('sv-SE',{timeZone:'America/Sao_Paulo'});
 if(visitDay!==day){visitDay=day;trackedAreas=new Set()}
 const area=usageChoices.analytics&&state.view!=='admin'?(serviceBoard(state.view)?'services':state.view):null;
 const tracked=trackedAreas;
 if(tracked.has(area))return;
 tracked.add(area);
 void services.usage.visit(area).catch(()=>tracked.delete(area));
}

function usageDialog(){
 if(!usageChoices)return;
 modal('Preferências de privacidade',
  '<p>Durante o beta, a administração consulta o nome, o e-mail de login, o último acesso e a data do último salvamento para acompanhar o uso da plataforma.</p>'+
  '<p>O compartilhamento de áreas conta os dias de uso por módulo. Os indicadores ficam disponíveis por 30 dias.</p>'+
  '<div class="checklist">'+
  '<label><input type="checkbox" name="analytics" '+(usageChoices.analytics?'checked':'')+'> Compartilhar quais áreas uso para ajudar a melhorar o Flowork.</label>'+
  '<label><input type="checkbox" name="marketing" '+(usageChoices.marketing?'checked':'')+'> Quero receber novidades e ofertas do Flowork por e-mail.</label></div>'+
  '<p class="small">Você pode mudar suas escolhas aqui a qualquer momento.</p>'+formEnd('Salvar preferências'),
  'usage-preferences');
}
async function saveUsagePreferences(fd){
 if(!usageChoices)return;
 try{
  const result=await services.usage.preferences({next_analytics:fd.has('analytics'),next_marketing:fd.has('marketing')});
  usageChoices=result;
  trackedAreas.clear();
  modalClose();render();recordWorkspaceVisit();toast('Preferências salvas.');
 }catch{toast('Não foi possível salvar suas preferências.')}
}
function usageNotice(){
 return usageChoices&&!usageChoices.configured?
  panel(panelTitle('Preferências do beta',button('Escolher preferências','usage-preferences',{ic:'eye'}))+
   '<p class="small">Escolha se quer compartilhar o uso por área ou receber novidades por e-mail.</p>','admin-notice'):'';
}
const adminFilters=[['Todas as contas','all'],['Ativas','active'],['Sem atividade recente','inactive'],
 ['Salvaram no período','saved'],['Aceitaram e-mails','marketing']];
const adminNum=n=>Number(n||0).toLocaleString('pt-BR');
const adminStamp=value=>value?new Date(value).toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo'}):'—';
function inactiveDays(last,day){
 if(!last)return 'Sem acesso registrado';
 const days=Math.max(0,Math.round((Date.parse(day)-Date.parse(last))/86400000));
 return days===0?'Hoje':days===1?'Há 1 dia':'Há '+days+' dias';
}
function clearAdministration(message=''){
 window.clearTimeout(adminState.timer);
 Object.assign(adminState,{page:1,filter:'all',search:'',result:null,busy:false,error:false,
  locked:true,accessBusy:false,accessMessage:message,expiresAt:0,timer:null,request:adminState.request+1});
 if(overlay.querySelector('[data-admin-areas],[data-form="admin-rotate"]'))modalClose(false);
 if(state.view==='admin')render();
}
function scheduleAdminLock(until){
 window.clearTimeout(adminState.timer);
 adminState.expiresAt=Date.parse(until);
 adminState.timer=window.setTimeout(()=>clearAdministration('O acesso expirou. Digite a senha do ADM novamente.'),
  Math.max(0,adminState.expiresAt-Date.now()));
}
function adminAccessMessage(result){
 if(result.status==='throttled'){
  const hour=new Date(result.retry_after).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'});
  return 'Limite de tentativas atingido. Tente novamente às '+hour+'.';
 }
 if(result.status==='unconfigured')return 'A senha de administração ainda não foi configurada.';
 if(result.status==='invalid_new_password')return 'Use pelo menos 12 caracteres e até 72 bytes na nova senha.';
 return 'Senha do ADM incorreta.';
}
async function submitAdminPassword(fd,rotate=false){
 if(!usageChoices?.admin||adminState.accessBusy||rotate&&!(adminState.expiresAt>Date.now()))return;
 const current=fd.get('access_password'),next=rotate?fd.get('new_password'):null;
 if(rotate&&next!==fd.get('confirm_password')){toast('As novas senhas não coincidem.');return}
 const request=++adminState.request;
 adminState.accessBusy=true;
 try{
  const result=await services.usage.adminAccess({access_password:current,new_password:next});
  if(services.signal.aborted||request!==adminState.request)return;
  if(result.status==='unlocked'){
   if(rotate){modalClose(false);toast('Senha do ADM alterada.')}
   adminState.locked=false;adminState.accessBusy=false;adminState.accessMessage='';
   scheduleAdminLock(result.unlock_until);
   await loadAdministration();
   return;
  }
  if(result.status==='locked'){clearAdministration('Digite a senha do ADM novamente.');return}
  adminState.accessMessage=adminAccessMessage(result);
  if(rotate)toast(adminState.accessMessage);
 }catch{
  if(services.signal.aborted||request!==adminState.request)return;
  adminState.accessMessage='Não foi possível validar a senha. Tente novamente.';
  if(rotate)toast(adminState.accessMessage);
 }finally{
  if(request===adminState.request){
   adminState.accessBusy=false;
   const form=main.querySelector('[data-form="admin-unlock"]');
   if(!rotate&&form){form.reset();form.querySelector('[role="status"]').textContent=adminState.accessMessage;form.querySelector('input').focus()}
  }
 }
}
async function lockAdministration(){
 if(!usageChoices?.admin)return;
 clearAdministration();adminState.accessBusy=true;render();
 try{await services.usage.adminAccess({lock_access:true})}
 catch{if(!services.signal.aborted)adminState.accessMessage='Não foi possível encerrar o acesso no servidor. Saia da conta para encerrar a sessão.'}
 finally{adminState.accessBusy=false;if(!services.signal.aborted&&state.view==='admin')render()}
}
function rotateAdminPassword(){
 if(!usageChoices?.admin||!(adminState.expiresAt>Date.now()))return;
 modal('Alterar senha do ADM',
  field('Senha atual','access_password','','password','required maxlength="72" autocomplete="current-password"')+
  field('Nova senha','new_password','','password','required minlength="12" maxlength="72" autocomplete="new-password"')+
  field('Confirme a nova senha','confirm_password','','password','required minlength="12" maxlength="72" autocomplete="new-password"')+
  '<p class="small">Use pelo menos 12 caracteres. A troca bloqueia o ADM nas outras sessões.</p>'+formEnd('Alterar senha'),'admin-rotate');
}
function renderAdministration(){
 if(!usageChoices?.admin)return heading('Administração','Área restrita.');
 if(adminState.locked||adminState.expiresAt&&adminState.expiresAt<=Date.now())return heading('Administração','Acesso protegido.')+
  panel('<form class="admin-auth" data-form="admin-unlock">'+
   field('Senha de administração','access_password','','password','required maxlength="72" autocomplete="current-password"')+
   '<p class="small" role="status">'+esc(adminState.accessMessage)+'</p>'+
   '<button type="submit" class="btn primary"'+(adminState.accessBusy?' disabled':'')+'>Desbloquear ADM</button></form>','admin-auth-panel');
 const d=adminState.result;
 const base=heading('Administração','Contas e atividade nos últimos 30 dias.',
  button('Atualizar','admin-refresh',{ic:'repeat'})+(adminState.expiresAt>Date.now()?
   button('Alterar senha','admin-rotate')+button('Bloquear ADM','admin-lock'):''));
 if(!d)return base+panel('<p role="status">'+(adminState.error?'Não foi possível carregar os dados.':'Carregando indicadores…')+'</p>');
 const cards=[
  ['Contas cadastradas',d.registered,'all','users'],['Usuários ativos',d.active,'active','clock'],
  ['Sessões iniciadas',d.logins,'','flag'],['Contas que salvaram dados',d.saved,'saved','file'],
  ['Aceitaram e-mails',d.marketing,'marketing','check']
 ];
 const pages=Math.max(1,Math.ceil(d.total/25));
 const rows=d.users.map(u=>[button(u.name||'Nome não informado','admin-user|'+u.id,{cls:'text-button'}),esc(u.email||'—'),
  esc(inactiveDays(u.last_activity,d.day)),adminNum(u.logins),adminStamp(u.last_save),
  statusTag(u.marketing?'Aceitou':'Sem aceite')]);
 return base+'<div class="admin-metrics">'+cards.map(([label,count,filter,ic])=>{
  const content=icon(ic)+'<span>'+esc(label)+'</span><b>'+adminNum(count)+'</b>';
  return filter?'<button type="button" class="panel admin-stat" data-act="admin-filter|'+filter+'" aria-pressed="'+(adminState.filter===filter)+'">'+content+'</button>':
   '<div class="panel admin-stat">'+content+'</div>';
 }).join('')+'</div>'+
 '<p class="small">Ativo é quem entrou, usou o workspace ou salvou alterações no período. As sessões são contadas a partir do painel, e salvamentos também podem incluir ajustes nas preferências.</p>'+
 '<form class="filterbar admin-search" data-form="admin-search">'+
 field('Buscar conta','search',adminState.search,'search','maxlength="100" placeholder="Nome ou e-mail"')+
 select('Filtro','filter',adminFilters,adminState.filter)+'<button type="submit" class="btn">Filtrar</button></form>'+
 (adminState.error?'<p role="status">Não foi possível atualizar. Tente novamente.</p>':
  adminState.busy?'<p role="status">Atualizando…</p>':'')+
 renderTable(['Nome','E-mail de login','Última atividade','Sessões novas','Último salvamento','E-mails'],rows)+
 '<div class="admin-pagination"><span class="small">'+adminNum(d.total)+' conta(s) · Página '+adminState.page+' de '+pages+'</span>'+
 (adminState.page>1?button('Anterior','admin-page|'+(adminState.page-1),{ic:'prev'}):'')+
 (adminState.page<pages?button('Próxima','admin-page|'+(adminState.page+1),{ic:'chevron'}):'')+'</div>';
}
async function loadAdministration(){
 if(!usageChoices?.admin||services.signal.aborted||adminState.accessBusy)return;
 const request=++adminState.request;
 adminState.busy=true;adminState.error=false;
 if(state.view==='admin')render();
 try{
  const result=await services.usage.dashboard(adminState.search,adminState.filter,adminState.page);
  if(request!==adminState.request)return;
  if(!(Date.parse(result.unlock_until)>Date.now())){clearAdministration();return}
  adminState.result=result;adminState.locked=false;
  scheduleAdminLock(result.unlock_until);
 }catch(error){
  if(request!==adminState.request)return;
  if(error.message==='admin_password_required')clearAdministration();
  else{adminState.result=null;adminState.error=true}
 }finally{
  if(request===adminState.request){
   adminState.busy=false;
   if(!services.signal.aborted&&state.view==='admin')render();
  }
 }
}
function filterAdministration(filter,search=adminState.search){
 if(!adminFilters.some(([,key])=>key===filter))return;
 Object.assign(adminState,{filter,search:clean(search).slice(0,100),page:1});
 return loadAdministration();
}
async function adminUser(id){
 const data=adminState.result, user=data?.users.find(u=>u.id===id);
 if(!usageChoices?.admin||!user||!(adminState.expiresAt>Date.now()))return;
 const details=[['E-mail de login',user.email||'—'],['Cadastro',adminStamp(user.created_at)],
  ['Último login',adminStamp(user.last_login)],['Tempo sem atividade',inactiveDays(user.last_activity,data.day)],
  ['Sessões iniciadas',adminNum(user.logins)],['Dias de uso registrados',adminNum(user.days_active)],
  ['Último salvamento',adminStamp(user.last_save)],['E-mail marketing',user.marketing?'Aceitou':'Sem aceite']];
 modal(user.name||'Detalhes da conta','<dl class="admin-detail">'+details.map(([label,value])=>
  '<div><dt>'+esc(label)+'</dt><dd>'+esc(value)+'</dd></div>').join('')+'</dl>'+
  '<h3>Uso por área · últimos 30 dias</h3><div data-admin-areas>'+
  (user.analytics?'Carregando áreas…':'Esta conta ainda não compartilha uso por área.')+'</div>'+formEndNoSubmit(),'',true);
 if(!user.analytics)return;
 const container=overlay.querySelector('[data-admin-areas]');
 try{
  const areas=await services.usage.areas(id);
  if(!container.isConnected||services.signal.aborted)return;
  const rows=areas.map(a=>[esc(navName(a.area)),adminNum(a.days),esc(fullDate(a.last_used))]);
  container.innerHTML=rows.length?renderTable(['Área','Dias de uso','Último uso'],rows):empty('Nenhuma área registrada no período.');
 }catch(error){
  if(!container.isConnected)return;
  if(error.message==='admin_password_required')clearAdministration();
  else container.textContent='Não foi possível carregar o uso por área.';
 }
}
