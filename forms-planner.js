// Escala Kids: planejamento local por respostas do Google Forms.
// Nenhum dado importado é enviado ao servidor ou persistido neste módulo.
const norm = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s+/g,' ').trim();
const esc = s => String(s ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const iso = d => [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
const nextMonth = () => {const d=new Date();return iso(new Date(d.getFullYear(),d.getMonth()+1,1)).slice(0,7)};
const allowedMonth = v => /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
const roles = [
 {id:'m1',label:'Maternal 1 · 3 e 4 anos',count:1,room:true},
 {id:'m2',label:'Maternal 2 · 5 e 6 anos',count:1,room:true},
 {id:'jun',label:'Primário/Juniores · 7 a 9 anos',count:1,room:true},
 {id:'teens',label:'Teens · 10+ anos',count:1,room:true},
 {id:'aux',label:'Auxiliar de sala (por turma)',count:1},
 {id:'port',label:'Portaria',count:2},
 {id:'coz',label:'Cozinha',count:1},
 {id:'lan',label:'Lanche',count:1},
 {id:'ab',label:'Abertura e fechamento',count:1},
];
const shiftLabels = {domingo_manha:'Domingo · manhã',domingo_noite:'Domingo · noite',quarta_noite:'Quarta-feira · noite',extra:'Congresso · noite'};
export function readDelimited(text) {
 text=String(text).replace(/^\uFEFF/,'');
 if(!text.trim())throw Error('O arquivo está vazio.');
 const first=text.split(/\r?\n/,1)[0];
 const delimiter=first.includes('\t')?'\t':first.includes(';')?';':',';
 const rows=[];let row=[],cell='',quoted=false;
 for(let i=0;i<text.length;i++){
   const c=text[i];
   if(c==='"'){
     if(quoted && text[i+1]==='"'){cell+='"';i++}
     else if(quoted || !cell.length){quoted=!quoted}
     else cell+=c;
   } else if(!quoted&&c===delimiter){row.push(cell);cell=''}
   else if(!quoted&&(c==='\n'||c==='\r')){
     if(c==='\r'&&text[i+1]==='\n')i++;
     row.push(cell);if(row.some(x=>x.trim()))rows.push(row);row=[];cell='';
   } else cell+=c;
 }
 if(quoted)throw Error('O arquivo contém aspas abertas. Exporte novamente como CSV.');
 row.push(cell);if(row.some(x=>x.trim()))rows.push(row);
 return rows;
}
function availabilityFor(raw){
 const s=norm(raw),k=[];
 if(/domingo[s]?[^,;\n]*manha/.test(s))k.push('domingo_manha');
 if(/domingo[s]?[^,;\n]*noite/.test(s))k.push('domingo_noite');
 if(/quarta[s]?[^,;\n]*noite/.test(s))k.push('quarta_noite');
 // Datas extras são escolhas específicas, não disponibilidade recorrente.
 for(const m of s.matchAll(/\b(\d{1,2})[\/-](\d{1,2})(?:[\/-](\d{4}))?\s*(?:\([^)]*\))?[^,;\n]*congresso/g)){
  const day=Number(m[1]),month=Number(m[2]);
  if(day>=1&&day<=31&&month>=1&&month<=12)k.push('extra:'+String(month).padStart(2,'0')+'-'+String(day).padStart(2,'0')+(m[3]?':'+m[3]:''));
 }
 return [...new Set(k)];
}
function rolesFor(raw){
 const s=norm(raw),out=[];
 for(const [id,re] of [
 ['m1',/\bmaternal\s*1\b/],['m2',/\bmaternal\s*2\b/],['jun',/primario|juniores/],
 ['teens',/\bteens\b/],['aux',/auxiliar/],['port',/portaria/],['coz',/cozinha/],['lan',/lanche/],['ab',/abertura|fechamento/],
 ])if(re.test(s))out.push(id);
 return out;
}
export function parseForms(text){
 const rows=readDelimited(text),h=(rows[0]||[]).map(norm);
 const name=h.findIndex(x=>x.includes('nome')&&!x.includes('funcao'));
 const availability=h.findIndex(x=>x.includes('disponib')||x.includes('quais cultos')||x==='cultos');
 const fun=h.findIndex(x=>x.includes('funco')||x.includes('funcao')||x.includes('apto'));
 if([name,availability,fun].some(x=>x<0)||new Set([name,availability,fun]).size!==3)
   throw Error('Não encontrei as colunas Nome, Disponibilidade e Funções. Exporte a aba de respostas do Forms com os cabeçalhos.');
 const people=new Map(),warnings=[];
 for(const [idx,row] of rows.slice(1).entries()){
  const label=String(row[name]||'').trim().replace(/\s+/g,' ');if(!label)continue;
  const id=norm(label);
  if(people.has(id))warnings.push('Resposta repetida: '+label+' — usada a última linha.');
  const avail=availabilityFor(row[availability]),sk=rolesFor(row[fun]);
  if(!avail.length)warnings.push(label+': nenhuma disponibilidade reconhecida.');
  if(!sk.length)warnings.push(label+': nenhuma função reconhecida.');
  people.set(id,{id,name:label,avail,roles:sk});
 }
 if(!people.size)throw Error('Não há respostas com nomes nesta planilha.');
 return {people:[...people.values()],warnings,rows:rows.length-1};
}
export function buildSlots(month,counts,people){
 if(!allowedMonth(month))throw Error('Selecione um mês válido.');
 const [y,m]=month.split('-').map(Number);
 const extra=new Set(people.flatMap(p=>p.avail).filter(x=>x.startsWith('extra:')).map(x=>x.slice(6)));
 if(month==='2027-01'){extra.add('01-11');extra.add('01-12')}
 const services=[];
 for(let i=1;i<=new Date(y,m,0).getDate();i++){
  const date=new Date(y,m-1,i,12),dia=iso(date),day=date.getDay();
  if(day===0)services.push({dia,shift:'domingo_manha'},{dia,shift:'domingo_noite'});
  if(day===3)services.push({dia,shift:'quarta_noite'});
  const md=dia.slice(5);
  if(extra.has(md)||extra.has(md+':'+y))services.push({dia,shift:'extra'});
 }
 const slots=[];
 for(const svc of services){
  const add=(role,label,index)=>slots.push({...svc,role,label:label+(index>0?' '+(index+1):''),id:svc.dia+'|'+svc.shift+'|'+role+'|'+slots.length});
  for(const r of roles){
   const n=Math.max(0,Math.min(5,Number(counts[r.id])||0));
   if(r.id==='aux'){
    for(const rm of roles.filter(x=>x.room && Number(counts[x.id])>0))for(let j=0;j<n;j++)add('aux','Auxiliar · '+rm.label.split(' · ')[0],j);
   }else for(let j=0;j<n;j++)add(r.id,r.label,j);
  }
 }
 return slots;
}
const eligible=(p,s)=>p.roles.includes(s.role)&&(s.shift==='extra'?
 p.avail.includes('extra:'+s.dia.slice(5))||p.avail.includes('extra:'+s.dia.slice(5)+':'+s.dia.slice(0,4)):
 p.avail.includes(s.shift));
const capOf=(p,opts)=>Math.max(0,Math.min(31,Number(opts.overrides?.[p.id]??opts.limit)||0));
const existingDays=(p,opts)=>opts.existing?.[p.id]||[];
const monthCount=(p,opts)=>existingDays(p,opts).length;
const permitted=(p,s,opts)=>eligible(p,s)&&!existingDays(p,opts).includes(s.dia)&&!(opts.ceia?.has(p.id)&&s.shift.startsWith('domingo')&&Number(s.dia.slice(-2))>=8&&Number(s.dia.slice(-2))<=14);
// Fluxo de custo mínimo: maximiza a cobertura, depois favorece quem tem menos escalas.
export function generateAssignments(people,slots,opts){
 const graph=[];const node=()=>{graph.push([]);return graph.length-1};
 const source=node(),sink=node(),edges=[];
 function edge(a,b,cap,cost){
  const f={to:b,rev:graph[b].length,cap,cost},r={to:a,rev:graph[a].length,cap:0,cost:-cost};
  graph[a].push(f);graph[b].push(r);return f;
 }
 const sn=slots.map(()=>node());
 sn.forEach(n=>edge(n,sink,1,0));
 for(const p of people){
  const max=capOf(p,opts),used=monthCount(p,opts);if(max<=used)continue;
  const pn=node();
  // Marginal cost de cada nova escala. Prefere distribuir antes de repetir.
  for(let j=used;j<max;j++)edge(source,pn,1,10*j);
  const perDay=new Map();
  slots.forEach((s,i)=>{
   if(!permitted(p,s,opts))return;
   let dn=perDay.get(s.dia);
   if(dn===undefined){dn=node();perDay.set(s.dia,dn);edge(pn,dn,1,0)}
   edges.push({slot:i,person:p.id,edge:edge(dn,sn[i],1,0)});
  });
 }
 let flow=0;
 for(;;){
  const dist=Array(graph.length).fill(Infinity),prev=Array(graph.length),inq=Array(graph.length).fill(false),q=[source];
  dist[source]=0;inq[source]=true;
  for(let k=0;k<q.length;k++){
   const u=q[k];inq[u]=false;
   graph[u].forEach((e,i)=>{
    if(e.cap>0&&dist[u]+e.cost<dist[e.to]){
      dist[e.to]=dist[u]+e.cost;prev[e.to]=[u,i];
      if(!inq[e.to]){q.push(e.to);inq[e.to]=true}
    }
   });
  }
  if(!prev[sink])break;
  for(let v=sink;v!==source;){const [u,i]=prev[v],e=graph[u][i];e.cap--;graph[v][e.rev].cap++;v=u}
  flow++;
 }
 const assign=Object.create(null);
 for(const e of edges)if(e.edge.cap===0)assign[slots[e.slot].id]=e.person;
 return {assign,flow};
}
function csvCell(value){
 let s=String(value??'');if(/^[=+\-@\t\r]/.test(s))s="'"+s;
 return '"'+s.replace(/"/g,'""')+'"';
}
export function exportCSV(slots,assign,people){
 const names=new Map(people.map(p=>[p.id,p.name]));
 return '\uFEFF'+[['Data','Culto','Função','Voluntário','Situação'],...slots.map(s=>[s.dia,shiftLabels[s.shift],s.label,names.get(assign[s.id])||'',assign[s.id]?'Escalado':'Vaga aberta'])].map(x=>x.map(csvCell).join(';')).join('\r\n');
}
const fresh=()=>({opened:false,month:nextMonth(),counts:Object.fromEntries(roles.map(r=>[r.id,r.count])),limit:1,overrides:Object.create(null),ceia:new Set(),parsed:null,slots:[],assign:Object.create(null),message:'',error:false,expanded:new Set(),settings:new Set()});
let model=fresh(),currentOwner=null,ctx={};
function opts(){
 const existing=Object.create(null), names=new Map(ctx.people?.map(p=>[p.id,norm(p.nome)])||[]);
 for(const row of ctx.schedules||[]){
  if(!row.dia?.startsWith(model.month+'-'))continue;
  const id=names.get(row.pessoa_id);if(id)(existing[id]??=[]).push(row.dia);
 }
 return {limit:model.limit,overrides:model.overrides,ceia:model.ceia,existing};
}
function resetDraft(){model.slots=[];model.assign=Object.create(null);model.expanded.clear()}
function countUsed(id,skip){return Object.entries(model.assign).filter(([k,v])=>k!==skip&&v===id).length}
function dateText(d){return d.slice(8,10)+'/'+d.slice(5,7)}
function draw(root){
 root.querySelectorAll('details[data-setting]').forEach(el=>{if(el.open)model.settings.add(el.dataset.setting);else model.settings.delete(el.dataset.setting)});
 const p=model.parsed,slots=model.slots,assigned=Object.values(model.assign).filter(Boolean).length;
 const optionSet=opts();
 const choices=(slot)=>p.people.filter(v=>permitted(v,slot,optionSet)&&(model.assign[slot.id]===v.id||
   (countUsed(v.id,slot.id)+monthCount(v,optionSet)<capOf(v,optionSet)&&!slots.some(s=>s.id!==slot.id&&s.dia===slot.dia&&model.assign[s.id]===v.id))));
 const groups=new Map();for(const s of slots){const k=s.dia+'|'+s.shift;if(!groups.has(k))groups.set(k,[]);groups.get(k).push(s)}
 const label=(k)=>shiftLabels[k]||k;
 root.innerHTML='<section class="card agenda-panel" style="margin-top:14px"><div class="agenda-section-title"><h3>Escala automática</h3></div>'+
 '<p class="mut">Importe as disponibilidades do Google Forms e monte um rascunho por culto.</p>'+
 '<button type="button" class="btn pri" data-p="toggle" style="margin-top:12px">'+(model.opened?'Fechar gerador':'Importar planilha do Forms')+'</button>'+
 (!model.opened?'':'<div style="margin-top:16px;display:grid;gap:12px">'+
 '<div class="field"><label for="fp-file">Arquivo CSV do Google Sheets</label><input id="fp-file" class="in" type="file" accept=".csv,.tsv,text/csv,text/tab-separated-values" style="max-width:100%"><small class="mut">Na planilha: Arquivo → Fazer download → Valores separados por vírgulas (.csv).</small></div>'+
 '<details><summary>Ou cole as células da planilha (inclua cabeçalhos)</summary><textarea id="fp-paste" class="in" rows="4" style="width:100%;margin:10px 0" placeholder="Cole as linhas copiadas"></textarea><button type="button" class="btn ghost" data-p="paste">Importar células</button></details>'+
 (model.message?'<p role="status" class="'+(model.error?'alert':'mut')+'">'+esc(model.message)+'</p>':'')+
 (p?'<div class="card" style="margin:0"><strong>'+p.people.length+' voluntários importados</strong><p class="mut">'+p.rows+' respostas · '+p.warnings.length+' alertas</p>'+
 (p.warnings.length?'<details><summary>Conferir alertas de importação</summary><ul>'+p.warnings.map(w=>'<li>'+esc(w)+'</li>').join('')+'</ul></details>':'')+'</div>'+
 '<div class="fieldgrid"><div class="field"><label for="fp-month">Mês da escala</label><input id="fp-month" class="in" type="month" value="'+esc(model.month)+'"></div>'+
 '<div class="field"><label for="fp-limit">Máximo por pessoa no mês</label><input id="fp-limit" class="in" type="number" min="1" max="31" value="'+model.limit+'"></div></div>'+
 '<details data-setting="counts" '+(model.settings.has('counts')?'open':'')+'><summary>Configurar vagas por culto</summary><p class="mut" style="margin:8px 0">Auxiliares são por turma ativa. Abertura/fechamento pode ser zero.</p>'+
 '<div style="display:grid;grid-template-columns:1fr 70px;gap:8px;align-items:center">'+roles.map(r=>'<label for="fp-count-'+r.id+'">'+esc(r.label)+'</label><input class="in" id="fp-count-'+r.id+'" type="number" data-count="'+r.id+'" min="0" max="5" value="'+model.counts[r.id]+'">').join('')+'</div></details>'+
 '<details data-setting="exceptions" '+(model.settings.has('exceptions')?'open':'')+'><summary>Exceções e descanso da Santa Ceia</summary><p class="mut">Altere o limite individual se houver exceção combinada; marque quem deve descansar no segundo domingo.</p>'+
 '<div style="max-height:300px;overflow:auto">'+p.people.map((v,i)=>'<div style="border-bottom:1px solid #ddd;padding:8px 0"><strong>'+esc(v.name)+'</strong><div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><label for="fp-person-'+i+'">Máximo individual</label><input class="in" id="fp-person-'+i+'" data-person="'+esc(v.id)+'" type="number" min="0" max="31" value="'+capOf(v,optionSet)+'" style="width:70px"><label><input type="checkbox" data-ceia="'+esc(v.id)+'" '+(model.ceia.has(v.id)?'checked':'')+'> Descanso Ceia</label></div></div>').join('')+'</div></details>'+
 '<button type="button" class="btn pri" data-p="generate">Gerar escala automática</button>'+
 '<p class="mut">Respeita função, disponibilidade e limite individual; não escala a mesma pessoa duas vezes no mesmo dia. Escalas publicadas são consideradas no limite e no conflito de data quando o nome coincide com o cadastro.</p>'+
 (slots.length?'<div class="card" style="margin:0"><h3>Rascunho de '+esc(model.month.slice(5)+'/'+model.month.slice(0,4))+'</h3><strong>'+assigned+' de '+slots.length+' vagas preenchidas</strong><p class="mut">'+(slots.length-assigned)+' vagas abertas · '+groups.size+' cultos</p><p class="mut">Revise e ajuste abaixo. A exportação inclui as vagas em aberto; nada é publicado automaticamente.</p>'+
 '<button class="btn pri" type="button" data-p="download" style="margin-top:8px">Exportar rascunho CSV</button></div>'+
 [...groups].map(([k,ss])=>{
   const filled=ss.filter(s=>model.assign[s.id]).length;
   return '<details data-group="'+esc(k)+'" '+(model.expanded.has(k)?'open':'')+' style="border:1px solid #ddd;border-radius:12px;padding:12px"><summary><strong>'+dateText(ss[0].dia)+' · '+esc(label(ss[0].shift))+'</strong><span class="mut" style="display:block">'+filled+'/'+ss.length+' preenchidas</span></summary>'+
   ss.map((s,i)=>'<div class="field" style="margin-top:9px"><label for="fp-slot-'+esc(s.id)+'">'+esc(s.label)+'</label><select class="in" id="fp-slot-'+esc(s.id)+'" data-slot="'+esc(s.id)+'"><option value="">Vaga aberta</option>'+choices(s).map(v=>'<option value="'+esc(v.id)+'" '+(model.assign[s.id]===v.id?'selected':'')+'>'+esc(v.name)+'</option>').join('')+'</select></div>').join('')+'</details>';
 }).join(''):''):'')+
 '<p class="mut">Dados da planilha ficam somente nesta sessão do navegador. O rascunho não altera o cadastro nem as escalas oficiais; exporte antes de fechar a página.</p></div>')+'</section>';
 root.querySelectorAll('details[data-setting]').forEach(el=>el.addEventListener('toggle',()=>{if(el.open)model.settings.add(el.dataset.setting);else model.settings.delete(el.dataset.setting)}));
 root.querySelectorAll('details[data-group]').forEach(el=>el.addEventListener('toggle',()=>{if(el.open)model.expanded.add(el.dataset.group);else model.expanded.delete(el.dataset.group)}));
}
function msg(root,text,error=false){model.message=text;model.error=error;draw(root)}
function loadText(root,text){
 try{
  const parsed=parseForms(text);model.parsed=parsed;model.overrides=Object.create(null);model.ceia=new Set();resetDraft();
  msg(root,'Importação concluída. Confira as configurações e gere a escala.');
 }catch(e){msg(root,e.message||'Não foi possível importar o arquivo.',true)}
}
export function mountFormsPlanner({root,owner,people=[],schedules=[]}){
 if(owner!==currentOwner){model=fresh();currentOwner=owner}
 if(!root||!owner)return;
 ctx={people,schedules};draw(root);
 root.addEventListener('click',e=>{
  const b=e.target.closest('button[data-p]');if(!b)return;
  const action=b.dataset.p;
  if(action==='toggle'){model.opened=!model.opened;draw(root)}
  if(action==='paste'){loadText(root,root.querySelector('#fp-paste')?.value||'')}
  if(action==='generate'){
   try{
    model.slots=buildSlots(model.month,model.counts,model.parsed.people);
    if(!model.slots.length)throw Error('Configure pelo menos uma vaga.');
    model.assign=generateAssignments(model.parsed.people,model.slots,opts()).assign;model.expanded.clear();
    msg(root,'Rascunho gerado. Revise antes de exportar.');
   }catch(e){msg(root,e.message,true)}
  }
  if(action==='download'){
   const blob=new Blob([exportCSV(model.slots,model.assign,model.parsed.people)],{type:'text/csv;charset=utf-8'});
   const url=URL.createObjectURL(blob),a=document.createElement('a');
   a.href=url;a.download='Escala_Kids_'+model.month+'.csv';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
  }
 });
 root.addEventListener('change',async e=>{
  const t=e.target;
  if(t.id==='fp-file'){
   const f=t.files?.[0];if(!f)return;
   if(f.size>5*1024*1024){msg(root,'O arquivo deve ter até 5 MB.',true);return}
   if(!/\.(csv|tsv)$/i.test(f.name)){msg(root,'Escolha um arquivo CSV ou TSV, não XLSX.',true);return}
   const initialOwner=owner;
   try{const content=await f.text();if(initialOwner===currentOwner&&root.isConnected)loadText(root,content)}catch{msg(root,'Não foi possível ler o arquivo.',true)}
  }else if(t.id==='fp-month'||t.id==='fp-limit'||t.dataset.count||t.dataset.person||t.dataset.ceia){
   if(t.id==='fp-month'&&allowedMonth(t.value))model.month=t.value;
   if(t.id==='fp-limit')model.limit=Math.min(31,Math.max(1,Math.floor(Number(t.value)||1)));
   if(t.dataset.count)model.counts[t.dataset.count]=Math.min(5,Math.max(0,Math.floor(Number(t.value)||0)));
   if(t.dataset.person)model.overrides[t.dataset.person]=Math.min(31,Math.max(0,Math.floor(Number(t.value)||0)));
   if(t.dataset.ceia){if(t.checked)model.ceia.add(t.dataset.ceia);else model.ceia.delete(t.dataset.ceia)}
   if(model.slots.length){resetDraft();model.message='Configuração alterada. Gere novamente para atualizar o rascunho.'}
   draw(root);
  }else if(t.dataset.slot){
   const s=model.slots.find(x=>x.id===t.dataset.slot);if(!s)return;
   const id=t.value,p=model.parsed.people.find(v=>v.id===id),op=opts();
   if(!id)delete model.assign[s.id];
   else if(p&&permitted(p,s,op)&&countUsed(id,s.id)+monthCount(p,op)<capOf(p,op)&&!model.slots.some(x=>x.id!==s.id&&x.dia===s.dia&&model.assign[x.id]===id))model.assign[s.id]=id;
   else {msg(root,'Essa atribuição excede o limite, conflita com o dia ou não corresponde à disponibilidade.',true);return}
   model.expanded.add(s.dia+'|'+s.shift);draw(root);
  }
 });
}
