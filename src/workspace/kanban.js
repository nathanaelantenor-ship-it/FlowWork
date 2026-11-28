const boardFilters={};
let expandedBoard='';
const boardDate=(k,x)=>(k==='content'||editorialBoard(k)?publishedOn(x):'')||x.date||'';
const boardLabelKey=label=>normalizedName(label.name)+'#'+cleanColor(label.color);
function boardLabelStyle(label){
 const color=cleanColor(label.color);
 const [r,g,b]=color.slice(1).match(/../g).map(hex=>{
  const channel=parseInt(hex,16)/255;
  return channel<=0.04045?channel/12.92:((channel+0.055)/1.055)**2.4;
 });
 const ink=0.2126*r+0.7152*g+0.0722*b>0.179?'#111':'#fff';
 return '--label-color:'+color+';--label-ink:'+ink;
}
const boardFileType=file=>/^(video\/(mp4|webm|ogg|quicktime)|audio\/(mpeg|mp4|wav|webm|ogg))$/.test(file.type)?file.type:'';
const labelChoices=k=>[...new Map(db[k].flatMap(x=>asList(x.boardLabels)).map(label=>[boardLabelKey(label),label])).values()]
 .sort((a,b)=>a.name.localeCompare(b.name,'pt-BR'));

function cardProgress(k,x){
 const steps=checklists[k]||[];
 const items=asList(x.boardChecklists).flatMap(list=>asList(list.items));
 const count=steps.filter((_,i)=>asList(x.done).includes(i)).length+items.filter(item=>item.done).length;
 const total=steps.length+items.length;
 return {count,total,percent:total?Math.round(count/total*100):0};
}
function boardDue(k,x){
 const date=boardDate(k,x);
 if(!date)return 'none';
 if(date!==today)return date<today?'late':'scheduled';
 const now=new Date().toLocaleTimeString('en-GB',{timeZone:'America/Sao_Paulo',hour:'2-digit',minute:'2-digit'});
 return x.boardDueTime&&x.boardDueTime<now?'late':'today';
}
function filterBoard(k,rows){
 const filters=boardFilters[k]||{}, term=normalizedName(filters.term);
 return rows.filter(x=>(!term||normalizedName([x.name,x.client,x.note,x.kind].join(' ')).includes(term))&&
  (!filters.label||asList(x.boardLabels).some(label=>boardLabelKey(label)===filters.label))&&
  (!filters.status||Boolean(x.boardComplete)===(filters.status==='done'))&&
  (!filters.due||(!x.boardComplete||filters.due==='none')&&boardDue(k,x)===filters.due));
}
function board(k,rows){
 const filters=boardFilters[k]||{}, labels=labelChoices(k), expanded=expandedBoard===k;
 const archived=db[k].filter(x=>x.boardArchivedAt).length;
 const toolbar='<form class="filterbar kanban-controls" data-form="board-filter|'+k+'">'+
  field('Buscar cartão','term',filters.term,'search','maxlength="120" placeholder="Título ou cliente"')+
  select('Etiqueta','label',[['Todas',''],...labels.map(label=>[label.name,boardLabelKey(label)])],filters.label||'')+
  select('Situação','status',[['Todos',''],['Em aberto','open'],['Concluídos','done']],filters.status||'')+
  select('Prazo','due',[['Todos',''],['Em atraso','late'],['Hoje','today'],['Futuros','scheduled'],['Sem data','none']],filters.due||'')+
  '<button type="submit" class="btn">Filtrar</button>'+
  (Object.values(filters).some(Boolean)?button('Limpar','board-clear|'+k,{cls:'btn ghost'}):'')+
  button('Arquivados'+(archived?' · '+archived:''),'board-archive-list|'+k,{ic:'folder',cls:'btn ghost'})+
  (expanded?'':button('Expandir quadro','board-expand|'+k,{ic:'external',cls:'btn push',extra:'aria-pressed="false"'}))+'</form>';
 const filtered=filterBoard(k,rows);
 return '<section class="kanban-shell'+(expanded?' expanded':'')+'" aria-label="Quadro de '+esc(navName(k))+'">'+
  (expanded?'<header class="kanban-expanded-head"><h2>'+esc(navName(k))+'</h2>'+
   button('Recolher quadro','board-expand|'+k,{ic:'x',extra:'aria-pressed="true"'})+'</header>':'')+
  toolbar+'<div class="board-wrap kanban-wrap"><div class="board">'+definitions[k].labels.map(stage=>{
  const cards=filtered.filter(x=>x.stage===stage);
  const add='new|'+k+'|'+stage;
  return '<section class="lane" data-lane="'+esc(stage)+'" data-board="'+k+'"><header class="lane-title"><span>'+esc(stage)+
   '</span><span class="count-pill">'+cards.length+'</span></header><div class="kanban-lane-cards">'+
   cards.map(x=>boardCard(k,x)).join('')+'</div>'+button('Adicionar cartão',add,{ic:'plus',cls:'kanban-add'})+'</section>';
 }).join('')+'</div></div></section>';
}
function toggleBoardSize(k){
 expandedBoard=expandedBoard===k?'':k;
 renderBoardPosition(k);
 main.querySelector('[data-act="board-expand|'+k+'"]')?.focus({preventScroll:true});
}
function boardCard(k,x){
 const {count,total,percent}=cardProgress(k,x);
 const labels=asList(x.boardLabels), date=boardDate(k,x);
 const files=asList(x.boardFiles).length+asList(x.refImages).length;
 const links=asList(x.refs).length, comments=asList(x.boardComments).length;
 const title=x.kind&&x.formatDetail?x.kind+' · '+x.formatDetail:x.kind;
 const complete=x.boardComplete?'true':'false';
 const iconCount=(symbol,n,label)=>n?'<span title="'+n+' '+label+'" aria-label="'+n+' '+label+'">'+icon(symbol)+n+'</span>':'';
 return '<article class="board-card kanban-card'+(k==='crm'?' crm-card':'')+(x.boardComplete?' complete':'')+'" data-card="'+esc(x.id)+'" data-board="'+k+'">'+
  (x.cover?'<div class="kanban-cover" data-act="open|'+k+'|'+esc(x.id)+'">'+localImage(x.cover,'','board-cover')+'</div>':'')+
  '<div class="kanban-card-body">'+
  (labels.length||title?'<div class="kanban-labels">'+(title?'<span class="kanban-label kanban-kind">'+esc(title)+'</span>':'')+
   labels.map(label=>'<span class="kanban-label" style="'+boardLabelStyle(label)+'">'+esc(label.name)+'</span>').join('')+'</div>':'')+
  '<div class="kanban-card-title">'+button('', 'board-complete|'+k+'|'+x.id,{ic:'check',cls:'kanban-check',title:x.boardComplete?'Reabrir cartão':'Concluir cartão',extra:'aria-pressed="'+complete+'"'})+
  button(x.name,'open|'+k+'|'+x.id,{cls:'kanban-title-button'})+'<span class="kanban-grip" aria-hidden="true" title="Arrastar cartão">'+icon('menu')+'</span></div>'+
  (k!=='content'&&x.client?'<small class="kanban-client">'+esc(x.client)+'</small>':'')+
  (total?'<div class="kanban-card-progress" aria-label="Checklist"><progress value="'+count+'" max="'+total+'"></progress><span>'+count+'/'+total+' · '+percent+'%</span></div>':'')+
  (date||files||links||comments?'<div class="kanban-card-meta">'+
   (date?'<span class="kanban-date '+(x.boardComplete?'done':boardDue(k,x))+'">'+icon('clock')+shortDate(date)+(x.boardDueTime?' · '+esc(x.boardDueTime):'')+'</span>':'')+
   iconCount('link',links,'links')+iconCount('file',files,'anexos')+iconCount('list',comments,'comentários')+'</div>':'')+
  (k==='crm'?whatsappButton(x.contact,x.name,true):'')+'</div></article>';
}
function boardDetailFields(x){
 return field('Início','boardStartDate',x.boardStartDate,'date')+
  field('Horário do prazo','boardDueTime',x.boardDueTime,'time')+
  select('Posição na coluna','boardPosition',[['Manter posição',''],['No início','first'],['No fim','last']],'')+
  '<label class="share-check"><input type="checkbox" name="boardComplete" '+(x.boardComplete?'checked':'')+'> Cartão concluído</label>';
}
function boardLabelRow(label={}){
 return '<div class="kanban-edit-row" data-board-label>'+
  field('Título','boardLabelName',label.name,'text','maxlength="48"')+
  field('Cor','boardLabelColor',cleanColor(label.color,'#edff45'),'color')+
  ib('trash','Remover etiqueta','board-remove-part')+'</div>';
}
function boardLabelsEditor(k,x){
 const labels=asList(x.boardLabels), attached=new Set(labels.map(boardLabelKey));
 const options=labelChoices(k).filter(label=>!attached.has(boardLabelKey(label)));
 return '<section class="kanban-editor-section"><div class="resource-head"><h3>Etiquetas</h3>'+button('Criar etiqueta','board-add-label',{ic:'plus'})+'</div>'+
  (options.length?'<div class="kanban-inline-fields">'+select('Etiquetas já usadas','reuseBoardLabel',[['Selecione uma etiqueta',''],...options.map(label=>[label.name,boardLabelKey(label)])],'')+
   button('Aplicar','board-use-label|'+k)+'</div>':'')+
  '<div data-board-labels>'+labels.map(boardLabelRow).join('')+'</div></section>';
}
function boardItemRow(item={}){
 return '<div class="kanban-edit-row kanban-item" data-board-item data-id="'+esc(item.id||'')+'">'+
  '<input type="checkbox" name="boardItemDone" aria-label="Item concluído" '+(item.done?'checked':'')+'>'+
  '<input class="field" name="boardItem" type="text" value="'+esc(item.name||'')+'" aria-label="Título do item" placeholder="Novo item" maxlength="150">'+
  ib('trash','Remover item','board-remove-part')+'</div>';
}
function boardChecklistBlock(list={}){
 return '<section class="kanban-editor-section" data-board-checklist data-id="'+esc(list.id||'')+'"><div class="kanban-edit-row">'+
  field('Nome do checklist','boardChecklistName',list.name,'text','maxlength="80" placeholder="Ex. Revisão final"')+
  ib('trash','Remover checklist','board-remove-part')+'</div>'+
  '<div class="kanban-checklist-progress"><progress value="0" max="1" aria-label="Progresso do checklist"></progress><span aria-live="polite"></span></div>'+
  '<div data-board-items>'+asList(list.items).map(boardItemRow).join('')+'</div>'+
  button('Adicionar item','board-add-item',{ic:'plus',cls:'btn ghost'})+'</section>';
}
function boardChecklistsEditor(k,x){
 const steps=checklists[k]||[];
 return (steps.length?'<section class="kanban-editor-section" data-board-checklist><h3>Etapas do processo</h3>'+
  '<div class="kanban-checklist-progress"><progress value="0" max="1" aria-label="Progresso das etapas"></progress><span aria-live="polite"></span></div>'+
  '<div class="checklist">'+steps.map((label,i)=>'<label><input type="checkbox" name="step" value="'+i+'" '+(asList(x.done).includes(i)?'checked':'')+'> '+esc(label)+'</label>').join('')+'</div></section>':'')+
  '<div data-board-checklists>'+asList(x.boardChecklists).map(boardChecklistBlock).join('')+'</div>'+
  button('Novo checklist','board-add-checklist',{ic:'plus'});
}
function updateBoardChecklist(block){
 const items=[...block.querySelectorAll('[name="step"],[name="boardItemDone"]')].filter(el=>el.name==='step'||clean(el.closest('[data-board-item]').querySelector('[name="boardItem"]').value));
 const count=items.filter(item=>item.checked).length;
 const bar=block.querySelector('progress');
 bar.max=items.length||1;
 bar.value=count;
 bar.nextElementSibling.textContent=count+'/'+items.length+' · '+(items.length?Math.round(count/items.length*100):0)+'%';
}
function addBoardPart(trigger){
 const form=trigger.form, root=trigger.closest('[data-board-checklist]'), action=trigger.dataset.act.split('|')[0];
 const targets={'board-add-label':['[data-board-labels]',boardLabelRow],'board-add-checklist':['[data-board-checklists]',boardChecklistBlock],'board-add-item':['[data-board-items]',boardItemRow]};
 const [selector,row]=targets[action];
 const container=(action==='board-add-item'?root:form).querySelector(selector);
 container.insertAdjacentHTML('beforeend',row());
 const inserted=container.lastElementChild;
 inserted.querySelector('input:not([type="checkbox"])').focus();
 if(action==='board-add-checklist')updateBoardChecklist(inserted);
}
function useBoardLabel(k,trigger){
 const form=trigger.form, picker=form.elements.reuseBoardLabel;
 const label=labelChoices(k).find(candidate=>boardLabelKey(candidate)===picker.value);
 if(!label)return;
 const labels=form.querySelector('[data-board-labels]');
 if([...labels.querySelectorAll('[data-board-label]')].some(row=>boardLabelKey({
  name:row.querySelector('[name="boardLabelName"]').value,color:row.querySelector('[name="boardLabelColor"]').value
 })===boardLabelKey(label)))return;
 labels.insertAdjacentHTML('beforeend',boardLabelRow(label));
 picker.selectedIndex=0;
}
function removeBoardPart(trigger){
 const row=trigger.closest('[data-board-label],[data-board-item],[data-board-checklist]');
 const block=row.closest('[data-board-checklist]');
 row.remove();
 if(block?.isConnected)updateBoardChecklist(block);
}
function boardActivityEditor(x){
 const events=[
  ...asList(x.boardActivity),...asList(x.boardComments).map(comment=>({...comment,isComment:true}))
 ].sort((a,b)=>b.at.localeCompare(a.at));
 return '<section class="kanban-editor-section"><h3>Comentários e atividade</h3>'+
  '<label class="input-wrap">Novo comentário<textarea class="field" name="boardComment" maxlength="2000" placeholder="Escreva um comentário"></textarea></label>'+
  '<p class="small">O comentário é adicionado ao salvar o cartão.</p>'+
  (events.length?'<ol class="kanban-activity">'+events.map(event=>'<li><header><strong>'+esc(event.isComment?event.author:'Atividade')+'</strong><time datetime="'+esc(event.at)+'">'+
  esc(new Date(event.at).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo',dateStyle:'short',timeStyle:'short'}))+'</time></header><p>'+esc(event.text)+'</p></li>').join('')+'</ol>':empty('Nenhuma atividade registrada.'))+'</section>';
}
function logBoardActivity(x,text){
 x.boardActivity=[...asList(x.boardActivity),{at:new Date().toISOString(),text}].slice(-100);
}
function saveBoardDetails(k,x,previous,form,fd){
 x.done=fd.getAll('step').map(Number);
 x.boardLabels=[...new Map([...form.querySelectorAll('[data-board-label]')].flatMap(row=>{
  const name=clean(row.querySelector('[name="boardLabelName"]').value);
  const label={name,color:cleanColor(row.querySelector('[name="boardLabelColor"]').value)};
  return name?[[boardLabelKey(label),label]]:[];
 })).values()];
 x.boardChecklists=[...form.querySelectorAll('[data-board-checklists] [data-board-checklist]')].flatMap(row=>{
  const items=[...row.querySelectorAll('[data-board-item]')].flatMap(item=>{
   const name=clean(item.querySelector('[name="boardItem"]').value);
   return name?[{id:item.dataset.id||uid(),name,done:item.querySelector('input[type="checkbox"]').checked}]:[];
  });
  const title=clean(row.querySelector('[name="boardChecklistName"]').value);
  return title||items.length?[{id:row.dataset.id||uid(),name:title||'Checklist',items}]:[];
 });
 x.boardComplete=fd.has('boardComplete');
 if(!previous)logBoardActivity(x,'Cartão criado em '+x.stage+'.');
 else if(previous.stage!==x.stage)logBoardActivity(x,'Movido de '+previous.stage+' para '+x.stage+'.');
 else if(Boolean(previous.boardComplete)!==x.boardComplete)logBoardActivity(x,x.boardComplete?'Cartão concluído.':'Cartão reaberto.');
 else if(cardProgress(k,previous).count!==cardProgress(k,x).count)logBoardActivity(x,'Progresso do checklist atualizado.');
 const comment=clean(fd.get('boardComment'));
 if(comment)x.boardComments=[...asList(x.boardComments),{at:new Date().toISOString(),author:db.profile.name||services.displayName,text:comment}];
}
function boardFilesEditor(x,k){
 const files=asList(x.boardFiles);
 return '<h3>Arquivos e mídias</h3><label class="input-wrap">Adicionar arquivos (até 25 MB por arquivo)<input type="file" class="field" name="boardFiles" multiple></label>'+
  files.map(file=>'<div class="kanban-file">'+esc(file.name)+'<div class="inline">'+
   (boardFileType(file)?button('Prévia','board-file|preview|'+k+'|'+x.id+'|'+file.id,{ic:'play'}):'')+
   button('Baixar','board-file|download|'+k+'|'+x.id+'|'+file.id,{ic:'download'})+
   '<label class="share-check"><input type="checkbox" name="boardRemoveFile" value="'+esc(file.id)+'"> Remover</label></div><div data-board-preview="'+esc(file.id)+'"></div></div>').join('');
}
async function openBoardFile(mode,k,id,assetId,trigger){
 const file=asList(get(k,id)?.boardFiles).find(candidate=>candidate.id===assetId);
 if(!file)return;
 const preview=trigger.closest('.kanban-file')?.querySelector('[data-board-preview]');
 if(mode==='preview'&&preview?.firstChild){preview.release?.();return}
 trigger.disabled=true;
 try{
  const blob=await fileStore('get',file.id);
  if(!blob)throw Error('Arquivo indisponível.');
  if(mode==='download'){download(file.name,blob);return}
  const type=boardFileType(file);
  if(!type||!preview?.isConnected)return;
  const media=document.createElement(type.startsWith('video')?'video':'audio');
  const url=URL.createObjectURL(blob.slice(0,blob.size,type));
  media.src=url;media.controls=true;media.preload='metadata';
  preview.append(media);
  preview.release=()=>{media.pause();media.removeAttribute('src');URL.revokeObjectURL(url);preview.replaceChildren();delete preview.release};
 }catch{toast('Não foi possível abrir o arquivo.')}
 finally{trigger.disabled=false}
}
function releaseBoardMedia(){
 overlay.querySelectorAll('[data-board-preview]').forEach(slot=>slot.release?.());
}
function boardCardActions(k,x){
 if(!x.id)return '';
 if(x.boardArchivedAt)return button('Restaurar','board-restore|'+k+'|'+x.id,{ic:'repeat'});
 return button('Duplicar','board-copy|'+k+'|'+x.id,{ic:'copy'})+button('Arquivar','board-archive|'+k+'|'+x.id,{ic:'folder'});
}
function boardArchiveList(k){
 modal('Cartões arquivados · '+navName(k),db[k].filter(x=>x.boardArchivedAt).slice().reverse().map(x=>
  '<div class="attachment-row"><span>'+esc(x.name)+'</span>'+button('Abrir','open|'+k+'|'+x.id)+
  button('Restaurar','board-restore|'+k+'|'+x.id,{ic:'repeat'})+'</div>').join('')||empty('Nenhum cartão arquivado.'));
}
function setBoardArchive(k,id,archive){
 const row=get(k,id);if(!row)return;
 row.boardArchivedAt=archive?new Date().toISOString():'';
 logBoardActivity(row,archive?'Cartão arquivado.':'Cartão restaurado.');
 finish(archive?'Cartão arquivado.':'Cartão restaurado.');
}
function toggleBoardComplete(k,id){
 const row=get(k,id);if(!row)return;
 row.boardComplete=!row.boardComplete;
 logBoardActivity(row,row.boardComplete?'Cartão concluído.':'Cartão reaberto.');
 renderBoardPosition(k);
 if(persist())main.querySelectorAll('[data-card]').forEach(card=>{
  if(card.dataset.card===id)card.querySelector('.kanban-check')?.focus({preventScroll:true});
 });
}
function copyBoardCard(k,id){
 const original=get(k,id);if(!original)return;
 const row=clone(original);
 for(const key of ['folder','project','paymentDue','paymentRemoved','closedOn','clientDetached','signed','paid','publishedDate','metrics','boardActivity','boardComments','boardArchivedAt','boardComplete'])delete row[key];
 for(const [key] of workMetricFields(k))delete row[key];
 Object.assign(row,{id:uid(),name:original.name+' · Cópia',stage:definitions[k].labels[0],done:[]});
 for(const list of asList(row.boardChecklists))for(const item of list.items)item.done=false;
 if(workBoards().includes(k)){row.amount=0;row.paymentMode=nonPaidProject(original.paymentMode)?original.paymentMode:'pending'}
 logBoardActivity(row,'Cartão duplicado.');
 db[k].push(row);finish('Cartão duplicado.');
}
function placeBoardCard(k,row,stage,before){
 row.stage=stage;
 const cards=db[k];
 const index=cards.indexOf(row);
 if(index<0||before===row)return;
 cards.splice(index,1);
 const anchor=before?cards.indexOf(before):-1;
 const last=cards.findLastIndex(x=>x.stage===stage);
 cards.splice(anchor>=0?anchor:last>=0?last+1:cards.length,0,row);
}
function moveBoardCard(k,id,stage,beforeId){
 const row=get(k,id), before=get(k,beforeId);
 if(!row||!definitions[k].labels.includes(stage)||before===row)return;
 const oldStage=row.stage;
 placeBoardCard(k,row,stage,before);
 if(oldStage!==stage){
  if((k==='content'||editorialBoard(k))&&stage==='Publicado'&&!row.publishedDate)row.publishedDate=today;
  if(k==='crm'&&stage==='Fechado'){row.clientDetached=false;row.closedOn ||= today;createProject(row)}
  logBoardActivity(row,'Movido de '+oldStage+' para '+stage+'.');
 }
 renderBoardPosition(k);
 if(persist()&&oldStage!==stage)toast(k==='crm'&&stage==='Fechado'?'Negócio fechado. Ficha e pasta do cliente prontas.':'Movido para '+stage+'.');
}
function renderBoardPosition(k){
 const wrap=main.querySelector('.kanban-wrap');
 const left=wrap?.scrollLeft||0;
 const offsets=new Map([...main.querySelectorAll('[data-lane]')].map(lane=>[lane.dataset.lane,lane.querySelector('.kanban-lane-cards').scrollTop]));
 render();
 const next=main.querySelector('.kanban-wrap');
 if(!next||state.view!==k)return;
 next.scrollLeft=left;
 for(const lane of next.querySelectorAll('[data-lane]'))lane.querySelector('.kanban-lane-cards').scrollTop=offsets.get(lane.dataset.lane)||0;
}
