import {cloud} from './cloud.js';
import {calculateReminders,reminderDay,validPhone} from './lembretes.mjs';
import {adminView,profileLabel,saveAdminForm} from './admin.mjs';
import {bindPasswordForms,bindAccountDialog} from './conta.mjs';
import {prepareRecovery} from './recuperacao.mjs';
const byId = id => document.getElementById(id);
function initialSolar() { return {clients:[],months:{},meterPeriods:{}}; }
const seedVehicles = [];

const vehiclePlate = value => value.toUpperCase().replace(/[\s-]/g,'');
const vehicleRenavam = value => value.replace(/[\s.-]/g,'');
function validateVehicles(rows) {
  if (!Array.isArray(rows)) throw Error('Cadastro de veículos inválido');
  const plates = new Set(), codes = new Set(), ids = new Set();
  return rows.map(raw=>{
    const row = cleanFields(raw,['id','name','plate','renavam','due','notes']);
    row.owner = raw.owner ?? '';
    row.uf = raw.uf ?? '';
    row.licensedYear = raw.licensedYear ?? '';
    row.paidYear = raw.paidYear ?? '';
    if (typeof row.paidYear!=='string' || (row.paidYear!==''&&!/^20\d{2}$/.test(row.paidYear))) {
      throw Error('Exercício de pagamento inválido');
    }
    if (!['','PA','TO','PE','OUTRA'].includes(row.uf) || typeof row.licensedYear!=='string' ||
        (row.licensedYear!==''&&!/^20\d{2}$/.test(row.licensedYear))) throw Error('Informações de licenciamento inválidas');
    if (typeof row.owner!=='string' || row.owner.length>120) throw Error('Nome do proprietário inválido');
    row.plate = vehiclePlate(row.plate);
    row.renavam = vehicleRenavam(row.renavam);
    if (!/^[a-zA-Z0-9-]+$/.test(row.id) || ids.has(row.id) || !row.name.trim() ||
        !/^[A-Z]{3}\d[A-Z0-9]\d{2}$/.test(row.plate) || plates.has(row.plate) ||
        (row.renavam && (!/^\d{11}$/.test(row.renavam)||codes.has(row.renavam))) ||
        (row.due && !validPaymentDate(row.due))) throw Error('Veículo inválido ou duplicado');
    ids.add(row.id);
    plates.add(row.plate);
    if (row.renavam) codes.add(row.renavam);
    return row;
  });
}
const validSolarPeriod = value => /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
const validSolarNumber = (value,decimals) => typeof value === 'string' &&
  (value==='' || (new RegExp('^\\d+(?:\\.\\d{1,'+decimals+'})?$').test(value) && Number(value)<=999999999));
function validSolarDates({startDate,endDate},period) {
  const valid = value => value==='' || validPaymentDate(value) && value.slice(0,7)===period;
  return valid(startDate) && valid(endDate) && (!endDate || !!startDate && endDate>=startDate);
}
function validMeterEntry(row,period) {
  return validPaymentDate(row.startDate) && validPaymentDate(row.endDate) &&
    row.endDate.slice(0,7)===period && row.startDate<=row.endDate &&
    !!row.startReading && !!row.endReading && validSolarNumber(row.startReading,3) &&
    validSolarNumber(row.endReading,3) && Number(row.endReading)>=Number(row.startReading) &&
    validSolarNumber(row.lighting,2);
}
function validateSolar(solar) {
  if (!Array.isArray(solar.clients) || !solar.months || typeof solar.months!=='object' || Array.isArray(solar.months)) throw Error('Energia solar inválida');
  const ids = new Set();
  const clients = solar.clients.map(row=>{
    const client = cleanFields(row,['id','name']);
    if (!/^[a-z0-9-]+$/.test(client.id) || ids.has(client.id) || !client.name.trim() || client.name.length>120) throw Error('Cliente inválido');
    ids.add(client.id);
    return client;
  });
  const months = {};
  for (const [period,rows] of Object.entries(solar.months)) {
    if (!validSolarPeriod(period) || !Array.isArray(rows)) throw Error('Mês inválido');
    const seen = new Set();
    months[period] = rows.map(row=>{
      const entry = {...cleanFields(row,['id','kwh','amount']),startDate:row.startDate ?? '',endDate:row.endDate ?? ''};
      if (!ids.has(entry.id) || seen.has(entry.id) || !validSolarNumber(entry.kwh,3) ||
          !validSolarNumber(entry.amount,2) || !validSolarDates(entry,period)) throw Error('Consumo inválido');
      seen.add(entry.id);
      return entry;
    });
  }
  const meterPeriods = solar.meterPeriods ?? {};
  if (!meterPeriods || typeof meterPeriods!=='object' || Array.isArray(meterPeriods)) throw Error('Leituras inválidas');
  const readings = {};
  for (const [period,rows] of Object.entries(meterPeriods)) {
    if (!validSolarPeriod(period) || !Array.isArray(rows)) throw Error('Competência inválida');
    const seen = new Set();
    readings[period] = rows.map(row=>{
      const entry = cleanFields(row,['id','startDate','endDate','startReading','endReading','lighting']);
      if (!ids.has(entry.id) || seen.has(entry.id) || !validMeterEntry(entry,period)) throw Error('Leitura inválida');
      seen.add(entry.id);
      return entry;
    });
  }
  return {clients,months,meterPeriods:readings};
}
const businessDay = new Intl.DateTimeFormat('en-CA',{timeZone:'America/Belem',year:'numeric',month:'2-digit',day:'2-digit'});
const dayKey = date => !date ? businessDay.format(new Date()) : [date.getFullYear(), String(date.getMonth()+1).padStart(2,'0'), String(date.getDate()).padStart(2,'0')].join('-');
const dateLabel = key => key ? key.split('-').reverse().join('/') : 'Sem data';
const money = amount => Number(amount).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const cleanFields = (row, names) => Object.fromEntries(names.map(name => {
  if (typeof row[name] !== 'string') throw Error('Campo inválido');
  return [name,row[name]];
}));
function validPaymentAmount(value) {
  return typeof value==='string' && /^\d+(?:\.\d{1,2})?$/.test(value) && Number(value)>0 && Number(value)<=999999999;
}
function validPaymentDate(value) {
  return typeof value==='string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    value>='1900-01-01' && !isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0,10)===value;
}
const iptuFieldLimit = 100;
function validateIptuFields(value) {
  if (!value || typeof value!=='object' || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).filter(([registration,alias])=>
    /^\d{2}\.\d{2}\.\d{4}\.\d{4}\.\d{3}$/.test(registration) &&
    typeof alias==='string' && alias.trim().length>0 && alias.length<=iptuFieldLimit
  ).map(([registration,alias])=>[registration,alias.trim()]));
}
const taskPriorities = [['urgent','Urgente'],['less-urgent','Menos urgente'],['normal','Normal']];
const taskPriorityStyle = {urgent:'task-blue-dark','less-urgent':'task-blue-mid',normal:'task-blue-light'};
function validate(data) {
  if (!Array.isArray(data?.tasks) || !Array.isArray(data?.rentals)) throw Error('Backup inválido');
  const ids = new Set();
  function verifyId(row) {
    if (!/^[a-zA-Z0-9-]+$/.test(row.id) || ids.has(row.id) || !row.name.trim()) throw Error('Registro inválido');
    ids.add(row.id);
  }
  const validDate = value => value === '' || /^\d{4}-\d{2}-\d{2}$/.test(value) && !isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value;
  const tasks = data.tasks.map(row => {
    const task = cleanFields(row,['id','name','priority','date','time','notes']);
    verifyId(task);
    if (!taskPriorities.some(([key])=>key===task.priority) || typeof row.done !== 'boolean' || !validDate(task.date) || !/^$|^(?:[01]\d|2[0-3]):[0-5]\d$/.test(task.time)) throw Error('Tarefa inválida');
    return {...task,done:row.done};
  });
  const rentals = data.rentals.map(row => {
    const rental = cleanFields(row,['id','name','address','tenant','amount','due','status','paid','notes']);
    verifyId(rental);
    if (!['occupied','available'].includes(rental.status) || rental.amount !== '' && !/^\d+(\.\d{1,2})?$/.test(rental.amount) || !Number.isFinite(+rental.amount) || rental.due !== '' && !/^([1-9]|[12]\d|3[01])$/.test(rental.due) || !/^$|^\d{4}-(0[1-9]|1[0-2])$/.test(rental.paid)) throw Error('Imóvel inválido');
    rental.whatsapp = typeof row.whatsapp === 'string' && validPhone(row.whatsapp) ? row.whatsapp : '';
    rental.reminderAllowed = row.reminderAllowed === true;
    rental.description = row.description ?? '';
    if (typeof rental.description!=='string' || rental.description.length>3000) throw Error('Descrição inválida');
    return rental;
  });
  const ledger = {};
  for (const [period, rows] of Object.entries(data.ledger ?? {})) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period) || !Array.isArray(rows)) throw Error('Histórico inválido');
    const rowIds = new Set();
    ledger[period] = rows.map(row => {
      const entry = cleanFields(row,['id','name','tenant','amount','due']);
      if (!/^[a-zA-Z0-9-]+$/.test(entry.id) || rowIds.has(entry.id) || !entry.name.trim() ||
          !/^(?:\d+(?:\.\d{1,2})?)?$/.test(entry.amount) || !Number.isFinite(+entry.amount) ||
          !/^(?:[1-9]|[12]\d|3[01])?$/.test(entry.due) || typeof row.received !== 'boolean') throw Error('Histórico inválido');
      rowIds.add(entry.id);
      const paymentAmount = row.paymentAmount ?? '';
      const paymentDate = row.paymentDate ?? '';
      const paymentNote = row.paymentNote ?? '';
      if (typeof paymentNote!=='string' || paymentNote.length>240) throw Error('Observação de pagamento inválida');
      if ((paymentAmount!=='' && !validPaymentAmount(paymentAmount)) ||
          (paymentDate!=='' && !validPaymentDate(paymentDate))) throw Error('Pagamento inválido');
      return {...entry,received:row.received,paymentAmount,paymentDate,paymentNote};
    });
  }
  const propertyFileScope = data.propertyFileScope ?? 'base';
  if (typeof propertyFileScope!=='string'||!/^[a-z0-9-]+$/.test(propertyFileScope)) throw Error('Referência de anexos inválida');
  return {tasks,rentals,ledger,companyTaxId:typeof data.companyTaxId === 'string' ? data.companyTaxId : '',iptuDocuments:data.iptuDocuments ?? {},propertyAttachments:data.propertyAttachments ?? {},reminderLog:data.reminderLog ?? {},iptuAliases:validateIptuFields(data.iptuAliases),iptuMatriculas:validateIptuFields(data.iptuMatriculas),photoAgendaImported:data.photoAgendaImported===true,propertyFileScope,propertyHasFiles:data.propertyHasFiles===true,imported:data.imported===true,solar:validateSolar(data.solar ?? initialSolar()),vehicles:validateVehicles(data.vehicles ?? seedVehicles)};
}
let state;
let revision;
let reminderRun = null;
let access;
let adminData;
let adminError = '';
const isAdmin = () => access?.perfil === 'admin';
const canEdit = () => isAdmin() || access?.perfil === 'operador';
const writeActions = new Set(['add-task','edit-task','edit-vehicle','delete-vehicle','edit-rental','occupy-rental','toggle','pay','rent-origin-pay','open-reminder','mark-reminder']);
let saving = false;
let savingTask = false;
const currentPeriod = () => dayKey().slice(0,7);

function withoutLegacySeeds(data) {
  return {...data, imported:true, photoAgendaImported:true};
}

function updateLedger(data) {
  const period = currentPeriod();
  const rentals = new Map(data.rentals.map(rental => [rental.id,rental]));
  const rows = (data.ledger[period] ?? []).map(row => {
    const rental = rentals.get(row.id);
    if (!rental || rental.status !== 'occupied' || row.received || (row.tenant && row.tenant !== rental.tenant)) return row;
    return {...row,tenant:row.tenant || rental.tenant,amount:row.amount || rental.amount,due:row.due || rental.due};
  });
  const present = new Set(rows.map(row => row.id));
  const additions = data.rentals.filter(rental => rental.status === 'occupied' && !present.has(rental.id))
    .map(({id, name, tenant, amount, due, paid}) => ({
      id, name, tenant, amount, due, received: paid === period, paymentAmount:'', paymentDate:'', paymentNote:''
    }));
  return {...data, ledger:{...data.ledger, [period]:[...rows, ...additions]}};
}

const reminderDrafts = new Map();

function reminderOptions() {
  return calculateReminders(state).map(row => {
    const {rental,charge,period,due,balance} = row;
    const text = 'Olá, ' + rental.tenant + '! Aqui é da GM Liber. Lembramos que o aluguel de ' +
      charge.name + ' referente a ' + period.split('-').reverse().join('/') + ' vence em ' +
      dateLabel(due) + '. Saldo: ' + money(balance) + '. Obrigado!';
    return {...row,text};
  });
}

function remindersView() {
  const rows = reminderOptions();
  const run = reminderRun?.dia === reminderDay() ? '<p class="meta" role="status">Rotina diária concluída · ' +
    Number(reminderRun.prontos) + ' pronto(s), ' + Number(reminderRun.revisar) + ' para revisar na hora da conferência.</p>' : '';
  if (!rows.length) return run + '<section class="panel">' + emptyMessage('Nenhum lembrete previsto para hoje.') + '</section>';
  return run + '<div class="reminder-grid">' + rows.map(({rental,due,balance,key,sent,ready,text}) =>
    '<article class="panel reminder"><h2>' + escape(rental.name) +
    '</h2><p>' + escape(rental.tenant || 'Inquilino a confirmar') + ' · ' + dateLabel(due) +
    (balance > 0 ? ' · ' + money(balance) : '') + '</p>' +
    (sent ? '<p class="meta">Envio registrado.</p>' : ready ?
      (canEdit() ? '<label>Mensagem para ' + escape(rental.tenant) +
        '<textarea rows="4" data-reminder-message="' + escape(key) + '">' +
        escape(reminderDrafts.get(key) ?? text) + '</textarea></label><div class="actions">' +
        action('reset-reminder-message',key,'Usar mensagem padrão') +
        '<button class="primary" data-action="open-reminder" data-id="' + escape(key) + '">Abrir no WhatsApp</button>' +
        action('mark-reminder',key,'Marcar como enviado') + '</div>' :
        '<p class="reminder-preview">' + escape(text) + '</p>') :
      '<p class="meta">Revise o inquilino, o telefone, a autorização e o valor.</p>' +
      action('edit-rental',rental.id,'Revisar cadastro')) + '</article>').join('') + '</div>';
}

let reportPeriod = currentPeriod();
let rentalPdfPreview = false;
let rentalSection = 'properties';
let solarPeriod = currentPeriod();
let solarMode = 'meter';
let view = 'agenda', selectedDay = dayKey(), month = new Date(selectedDay+'T12:00:00');
let editing = null, editorType = 'tasks';
const views = {
  admin:['Administração','Gerencie a equipe, os avisos do serviço e os dados do painel.',''],
  reminders:['Lembretes de hoje','Confira os avisos de aluguel antes de abrir o WhatsApp.',''],
  tasks:['Minhas tarefas','Organize o que precisa fazer por prioridade.','+ Nova tarefa'],
  agenda:['Minha agenda','Selecione um dia para ver ou adicionar tarefas.','+ Agendar tarefa'],
  iptu:['IPTU Guilherme','Cadastros Imobiliários Fiscais de Redenção–PA.','+ Novo cadastro de IPTU'],
  iptuCompany:['IPTU GM LIBER','Cadastros Imobiliários Fiscais de Redenção–PA.','+ Novo cadastro de IPTU'],
  rentals:['Aluguéis','Consulte os imóveis, os recebimentos e o fechamento.','+ Novo imóvel'],
  solar:['Controle de energia solar','Registre o período de uso, o consumo e o valor de cada inquilino.',''],
  vehicleQueries:['Consultas de veículos','Filtre os cadastros e imprima os resultados.',''],
  vehicles:['Veículos','Controle o vencimento dos documentos por placa.','+ Novo veículo']
};

async function save(next, restore = false, refresh = true) {
  if (!canEdit() || saving || savingTask) return false;
  saving = true;
  const feedback = byId('notice');
  feedback.textContent = 'Salvando…';
  try {
    next = updateLedger(withoutLegacySeeds(next));
    revision = await cloud.save(next, revision);
    state = next;
    feedback.textContent = '';
    if (refresh) render();
    return true;
  } catch (error) {
    feedback.textContent = error.message || 'Não foi possível salvar.';
    return false;
  } finally { saving = false; }
}

async function changeTask(task, previous, archive = false, feedback = byId('notice')) {
  if (!canEdit() || saving || savingTask) return false;
  savingTask = true;
  feedback.textContent = 'Salvando tarefa…';
  try {
    const updated = await cloud.saveTask(task,previous,archive);
    const remaining = state.tasks.filter(item => item.id !== task.id);
    state = {...state,tasks:archive ? remaining : [...remaining,updated]};
    feedback.textContent = '';
    render();
    return true;
  } catch (error) {
    feedback.textContent = error.message || 'Não foi possível salvar a tarefa.';
    return false;
  } finally {
    savingTask = false;
  }
}
const stat = (label,value) => '<div class="stat"><span class="muted">'+label+'</span><strong>'+value+'</strong></div>';
const emptyMessage = text => '<p class="empty">'+text+'</p>';
const action = (actionName,id,label) => '<button class="small" data-action="'+actionName+'" data-id="'+id+'">'+label+'</button>';
const order = (a,b) => (a.date || '9999').localeCompare(b.date || '9999') || (a.time || '99').localeCompare(b.time || '99') || a.name.localeCompare(b.name,'pt-BR');
function taskRow(task, showPriority = false) {
  const schedule = [dateLabel(task.date),task.time].filter(Boolean).join(' · ');
  const overdue = !task.done && task.date && task.date < dayKey();
  const priority = '<span class="badge '+taskPriorityStyle[task.priority]+'">'+filterLabel(taskPriorities,task.priority)+'</span>';
  return '<article class="row task-color '+taskPriorityStyle[task.priority]+' '+(task.done?'done':'')+'"><div><h3>'+escape(task.name)+'</h3><p class="meta">'+schedule+(overdue?' · Atrasada':'')+'</p>'+(showPriority?priority:'')+(task.notes?'<p class="meta">'+escape(task.notes)+'</p>':'')+'</div><div class="actions">'+action('toggle',task.id,task.done?'Reabrir':'Concluir')+action('edit-task',task.id,'Editar')+'</div></article>';
}
function tasksView() {
  const pending = state.tasks.filter(task=>!task.done).sort(order);
  const urgent = pending.filter(task=>task.priority==='urgent');
  const lessUrgent = pending.filter(task=>task.priority==='less-urgent');
  const normal = pending.filter(task=>task.priority==='normal');
  const done = state.tasks.filter(task=>task.done).sort(order);
  const column = (title,items,style,priority) => '<section class="panel"><div class="panel-head"><h2>'+title+' <span class="badge '+style+'">'+items.length+'</span></h2><button class="small" data-action="add-task" data-id="'+priority+'">Adicionar</button></div>'+(items.map(task=>taskRow(task)).join('')||emptyMessage('Nenhuma tarefa pendente.'))+'</section>';
  return '<div class="stats task-priority-stats">'+stat('Urgentes pendentes',urgent.length)+stat('Menos urgentes pendentes',lessUrgent.length)+stat('Normais pendentes',normal.length)+stat('Concluídas',done.length)+'</div><div class="columns task-priority-columns">'+column('Urgentes',urgent,taskPriorityStyle.urgent,'urgent')+column('Menos urgentes',lessUrgent,taskPriorityStyle['less-urgent'],'less-urgent')+column('Normais',normal,taskPriorityStyle.normal,'normal')+'</div>'+(done.length?'<details class="panel"><summary>Tarefas concluídas ('+done.length+')</summary>'+done.map(task=>taskRow(task,true)).join('')+'</details>':'');
}
function agendaView() {
  const year = month.getFullYear(), index = month.getMonth();
  const first = new Date(year,index,1);
  const length = new Date(year,index+1,0).getDate();
  const prefix = dayKey(first).slice(0,8);
  const heading = first.toLocaleDateString('pt-BR',{month:'long',year:'numeric'});
  const counts = new Map();
  for (const task of state.tasks) counts.set(task.date,(counts.get(task.date)||0)+1);
  const cells = ['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'].map(day=>'<span class="weekday">'+day+'</span>');
  for (let i=0;i<first.getDay();i++) cells.push('<span></span>');
  for (let i=1;i<=length;i++) {
    const key = prefix+String(i).padStart(2,'0'), count = counts.get(key)||0;
    cells.push('<button class="'+(key===dayKey()?'today':'')+'" data-action="day" data-id="'+key+'" aria-label="'+dateLabel(key)+', '+count+' tarefas" aria-pressed="'+(key===selectedDay)+'">'+i+(count?'<small>'+count+' '+(count===1?'tarefa':'tarefas')+'</small>':'')+'</button>');
  }
  const tasks = state.tasks.filter(task=>task.date===selectedDay).sort(order);
  return '<section class="panel"><div class="panel-head"><h2 style="text-transform:capitalize">'+heading+'</h2><div class="actions">'+action('month','-1','Anterior')+action('today','','Hoje')+action('month','1','Próximo')+'</div></div><div class="calendar">'+cells.join('')+'</div><div class="panel-head"><h2>Tarefas de '+dateLabel(selectedDay)+'</h2></div>'+(tasks.map(task=>taskRow(task,true)).join('')||emptyMessage('Nenhuma tarefa agendada para este dia.'))+'</section>';
}
const cents = value => Math.round(Number(value)*100);
const balance = row => row.amount==='' || (row.received && row.paymentAmount==='') ? null : Math.max(0,cents(row.amount)-cents(row.received?row.paymentAmount:0));
const partial = row => row.received && row.paymentAmount!=='' && balance(row)>0;
const byDueDate = (a,b) => Number(a.due||32)-Number(b.due||32)||a.name.localeCompare(b.name,'pt-BR');
const receiptReady = row => row?.received && row.paymentAmount && row.paymentDate;
const rentalFilters = [['all','Todas'],['paid','Pagos / quitados'],['received','Recebidos sem valor completo'],
  ['partial','Parciais'],['overdue','Em atraso'],['pending','Pendentes'],['available','Disponíveis']];
const receiptFilters = rentalFilters.slice(0,4);
let rentalFilter = 'all', receiptFilter = 'all';
function receiptCategory(row) {
  return partial(row)?'partial':row.amount===''||row.paymentAmount===''?'received':'paid';
}
function rentalCategory(rental,payment,today) {
  if (rental.status!=='occupied') return 'available';
  if (payment) return receiptCategory(payment);
  const due = Math.min(Number(rental.due),new Date(today.getFullYear(),today.getMonth()+1,0).getDate());
  return due&&today.getDate()>due?'overdue':'pending';
}
function filterLabel(choices,key) {
  return choices.find(([value])=>value===key)[1];
}
function rentalReportControls(viewName,choices,selected,extra='') {
  return '<div class="toolbar filter-toolbar no-report-print">'+extra+
    options('Situação',viewName,choices,selected).replace('<select ','<select data-report-filter="true" ')+
    action('print-rental-section',viewName==='rentalFilter'?'properties':'receipts','Imprimir / Salvar em PDF')+'</div>';
}
let rentalQuery = '';
function rentalDashboardResults(now,payments) {
  const words = normalizeSearch(rentalQuery).trim().split(/\s+/).filter(Boolean);
  const selected = state.rentals.filter(row=>{
    const text = normalizeSearch([row.name,row.address,row.tenant].join(' '));
    return (rentalFilter==='all'||rentalCategory(row,payments.get(row.id),now)===rentalFilter) &&
      words.every(word=>text.includes(word));
  });
  const rows = [...selected].sort(byDueDate).map(row=>{
    const payment = payments.get(row.id);
    const status = rentalCategory(row,payment,now);
    const overdue = status==='overdue'||status==='partial';
    const due = row.due ? Math.min(Number(row.due),new Date(now.getFullYear(),now.getMonth()+1,0).getDate()) : 0;
    return '<tr><th scope="row">'+escape(row.name)+(row.address?'<p class="meta">'+escape(row.address)+'</p>':'')+
      (row.notes?'<details class="no-report-print"><summary>Observações</summary><p class="meta">'+escape(row.notes)+'</p></details>':'')+
      '</th><td>'+escape(row.tenant||'—')+'</td><td>'+(due?'Dia '+due:'—')+'</td>'+
      '<td class="rent-money">'+(row.amount===''?'A informar':money(row.amount))+'</td>'+
      '<td><span class="badge '+(overdue?'urgent':status==='paid'?'':'neutral')+'">'+filterLabel(rentalFilters,status)+'</span></td>'+
      '<td class="no-report-print"><div class="actions">'+(row.status==='occupied'?action('pay',row.id,payment?'Editar pagamento':'Registrar pagamento'):action('occupy-rental',row.id,'Alugar imóvel'))+
      (receiptReady(payment)?action('receipt-current',row.id,'Imprimir recibo'):'')+action('property-sheet',row.id,'Abrir ficha')+action('edit-rental',row.id,'Editar imóvel')+'</div></td></tr>';
  }).join('');
  return '<p class="meta filtered-count" role="status">'+selected.length+' imóvel(is) · '+filterLabel(rentalFilters,rentalFilter)+'</p>'+
    (rows?'<div class="received-table"><table aria-label="Imóveis e situação dos aluguéis"><thead><tr><th scope="col">Imóvel</th>'+
    '<th scope="col">Inquilino</th><th scope="col" aria-sort="ascending">Vencimento</th><th scope="col">Aluguel</th>'+
    '<th scope="col">Situação</th><th scope="col" class="no-report-print">Ações</th></tr></thead><tbody>'+rows+'</tbody></table></div>':
    emptyMessage('Nenhum imóvel corresponde aos filtros.'));
}
function rentalPropertiesView() {
  const now = new Date(), period = dayKey(now).slice(0,7);
  const entries = state.ledger[period]||[];
  const payments = new Map(entries.filter(row=>row.received).map(row=>[row.id,row]));
  const received = entries.reduce((sum,row)=>sum+(row.received?cents(row.paymentAmount):0),0);
  const outstanding = entries.reduce((sum,row)=>sum+(balance(row)??0),0);
  const partialCount = entries.filter(partial).length;
  const overdue = state.rentals.filter(row=>rentalCategory(row,payments.get(row.id),now)==='overdue').length;
  const withoutPayment = entries.filter(row=>!row.received).length;
  const occupied = state.rentals.filter(row=>row.status==='occupied').length;
  const metric = (label,value) => '<dt>'+label+'</dt><dd>'+value+'</dd>';
  const card = (title,metrics,button) => '<article class="rent-summary-card"><h3>'+title+'</h3><dl>'+metrics+'</dl>'+button+'</article>';
  return '<section class="filtered-report rental-dashboard" id="rentalProperties" data-rent-report tabindex="-1" aria-labelledby="rentalPropertiesTitle">'+
    '<div class="rent-main"><div class="rent-overview no-report-print"><h2 id="rentalPropertiesTitle">Imóveis e aluguéis</h2>'+
    '<p class="meta">Mês atual · '+monthName(period)+'</p>'+
    '<div class="rent-summary-grid">'+
    card('Financeiro',metric('Recebido',money(received/100))+metric('Saldo com valor informado',money(outstanding/100)),
      action('rent-section','receipts','Ver recebimentos'))+
    card('Pendências',metric('Em atraso',overdue)+metric('Sem pagamento registrado',withoutPayment)+metric('Pagamentos parciais',partialCount),
      action('rent-filter','overdue','Ver atrasados'))+
    card('Imóveis',metric('Alugados',occupied)+metric('Disponíveis',state.rentals.length-occupied)+metric('Total cadastrado',state.rentals.length),
      action('rent-filter','available','Ver disponíveis'))+'</div></div>'+
    '<section class="rent-register">'+
    '<h2 class="report-print-only">Imóveis e aluguéis · '+monthName(period)+'</h2>'+
    rentalReportControls('rentalFilter',rentalFilters,rentalFilter,
      '<label>Buscar imóvel ou inquilino<input type="search" id="rentalQuery" value="'+escape(rentalQuery)+'" placeholder="Nome, endereço ou inquilino"></label>')+
    '<div id="rentalDashboardResults">'+rentalDashboardResults(now,payments)+'</div></section></div></section>';
}
const normalizeSearch = value => value.normalize('NFD').replace(/\p{M}/gu,'').toLocaleLowerCase('pt-BR');
const rentalSections = {
  properties:['Imóveis',rentalPropertiesView],
  receipts:['Recebimentos',receivedView],
  billing:['Faturamento',rentalBillingView],
  pending:['Pendências anteriores',rentalPendingView],
  closing:['Fechamento',monthlyReport]
};
function rentalsView() {
  const selector = reportMonthSelector();
  const buttons = Object.entries(rentalSections).map(([key,[label]])=>
    '<button type="button" class="small" data-action="rent-section" data-id="'+key+
    '" aria-current="'+String(rentalSection===key)+'">'+label+'</button>').join('');
  return '<section class="panel rental-hub-nav no-report-print" aria-label="Seções de aluguéis e mês dos relatórios">'+
    '<div class="toolbar">'+(rentalSection==='properties'?'':selector)+'<div class="actions">'+buttons+
    '</div></div></section>'+rentalSections[rentalSection][1]();
}
function rentalBillingView() {
  const {entries} = closingSummary(reportPeriod);
  const billed = entries.filter(row=>cents(row.amount)>0);
  const total = billed.reduce((sum,row)=>sum+cents(row.amount),0);
  const rows = billed.map(row=>'<tr><th scope="row">'+escape(row.name)+'</th>'+
    '<td>'+escape(row.tenant||'—')+'</td><td>'+(row.due?'Dia '+row.due:'—')+'</td>'+
    '<td class="rent-money">'+money(row.amount)+'</td></tr>').join('');
  return '<section class="panel filtered-report" id="rentalBilling" data-rent-report>'+
    '<div class="panel-head"><h2>Faturamento · '+monthName(reportPeriod)+'</h2>'+
    '<div class="no-report-print">'+action('print-rental-section','billing','Imprimir / Salvar em PDF')+'</div></div>'+
    '<div class="stats">'+stat('Aluguéis com valor lançado',billed.length)+stat('Total faturado',money(total/100))+'</div>'+
    (rows?'<div class="received-table"><table aria-label="Aluguéis faturados"><thead><tr>'+
      '<th scope="col">Imóvel</th><th scope="col">Inquilino</th><th scope="col">Vencimento</th>'+
      '<th scope="col">Valor do aluguel</th></tr></thead><tbody>'+rows+'</tbody></table></div>':
      emptyMessage('Nenhum aluguel com valor lançado neste mês.'))+'</section>';
}
function rentalPendingView() {
  const {carried,carriedDue} = closingSummary(reportPeriod);
  return '<section class="panel filtered-report" id="rentalPendingReport" data-rent-report>'+
    '<div class="panel-head"><h2>Pendências anteriores · '+monthName(reportPeriod)+'</h2>'+
    '<div class="no-report-print">'+action('print-rental-section','pending','Imprimir / Salvar em PDF')+'</div></div>'+
    '<div class="stats">'+stat('Saldo com valor informado',money(carriedDue/100))+'</div>'+
    carriedRentTable(carried,'Aluguéis em aberto')+'</section>';
}
function rentalClosingDate(period) {
  const [year,month] = period.split('-').map(Number);
  return period+'-'+Math.min(30,new Date(year,month,0).getDate());
}
function rentalRowAt(row,cutoff) {
  if (!row.received || !row.paymentDate || row.paymentDate<=cutoff) return row;
  return {...row,received:false,paymentAmount:'',paymentDate:'',paymentNote:''};
}
function earlierRentRows(period) {
  return Object.keys(state.ledger).filter(origin=>origin<period).sort().flatMap(origin=>
    state.ledger[origin].map(row=>({...row,origin})).sort(byDueDate));
}
function carriedRents(period,cutoff=dayKey()) {
  return earlierRentRows(period).map(row=>rentalRowAt(row,cutoff))
    .filter(row=>!row.received || partial(row));
}
function carriedRentTable(rows,title='Pendências de meses anteriores') {
  const body = rows.map(row=>'<tr><th scope="row">'+escape(row.name)+
    (row.tenant?'<p class="meta">'+escape(row.tenant)+'</p>':'')+
    '<div class="actions no-report-print">'+action('rent-origin-pay',row.origin+'/'+row.id,
      row.received?'Editar pagamento':'Registrar pagamento')+'</div></th>'+
    '<td>'+escape(monthName(row.origin))+'</td><td>'+
    (balance(row)===null?'A informar':money(balance(row)/100))+'</td></tr>').join('');
  return '<section class="rent-register carried-rents" id="rentalPending" tabindex="-1"><h3>'+title+' ('+rows.length+')</h3>'+
    (rows.length?'<div class="closing-table"><table><thead><tr><th scope="col">Imóvel</th>'+
      '<th scope="col">Mês de origem</th><th scope="col">Saldo</th></tr></thead><tbody>'+body+
      '</tbody></table></div>':emptyMessage('Nenhum saldo de meses anteriores.'))+'</section>';
}
function closingSummary(period) {
  const closingDate = rentalClosingDate(period);
  const cutoff = dayKey()<closingDate?dayKey():closingDate;
  const entries = (state.ledger[period]||[]).map(row=>rentalRowAt(row,cutoff)).sort(byDueDate);
  const carried = carriedRents(period,cutoff);
  const priorClose = rentalClosingDate(previousSolarPeriod(period));
  const recovered = earlierRentRows(period).filter(row=>row.received && row.paymentDate>priorClose && row.paymentDate<=cutoff);
  const paid = entries.filter(row=>row.received&&!partial(row));
  const outstanding = entries.filter(row=>!row.received||partial(row));
  const received = [...entries,...recovered].reduce((total,row)=>total+(row.received?cents(row.paymentAmount):0),0);
  const due = outstanding.reduce((total,row)=>total+(balance(row)??0),0);
  const carriedDue = carried.reduce((total,row)=>total+(balance(row)??0),0);
  const missing = [...outstanding,...carried].filter(row=>balance(row)===null).length;
  return {entries,paid,outstanding,received,due,missing,carried,carriedDue,recovered,closingDate,cutoff};
}
function closingPdf(period, report) {
  const pages = [];
  let commands, y;
  const hex = value => Array.from(String(value).normalize('NFC'), char => {
    const code = char.codePointAt(0);
    return (code >= 32 && code <= 255 ? code : 63).toString(16).padStart(2,'0');
  }).join('');
  const text = (value,x,at,size=10,bold=false) => {
    commands.push('BT /'+(bold?'B':'R')+' '+size+' Tf 0.07 0.16 0.29 rg '+x+' '+at+' Td <'+hex(value)+'> Tj ET');
  };
  function page() {
    commands = [];
    pages.push(commands);
    commands.push('q 55 0 0 55 39 748 cm /Logo Do Q');
    text('GM Liber Ltda Imobiliária',108,787,11,true);
    text('Fechamento mensal de aluguéis',108,761,20,true);
    text('Competência '+period.split('-').reverse().join('/')+'  |  Fechamento '+dateLabel(report.closingDate)+'  |  Dados até '+dateLabel(report.cutoff),108,742);
    text('Página '+pages.length,39,34,9);
    y = 708;
  }
  function heading(title) {
    commands.push('0.9 0.94 0.98 rg 39 '+(y-6)+' 517 23 re f');
    text(title,47,y+2,11,true);
    y -= 30;
  }
  function wrapped(value) {
    const chars = Array.from(value.replace(/\s+/g,' ').trim());
    const lines = [];
    while (chars.length>75) {
      const breakAt = chars.slice(0,76).lastIndexOf(' ');
      const length = breakAt>0?breakAt:75;
      lines.push(chars.splice(0,length).join(''));
      if (chars[0]===' ') chars.shift();
    }
    lines.push(chars.join(''));
    return lines;
  }
  const amount = value => value===''?'A informar':money(value).replace(/\s/g,' ');
  page();
  text('Total recebido: '+amount(report.received/100),39,y,12,true);
  text('Saldo do mês com valor cadastrado: '+amount(report.due/100),39,y-18,11,true);
  text('Pendências anteriores com valor cadastrado: '+amount(report.carriedDue/100),39,y-36,11,true);
  y -= 57;
  if (report.missing) {
    text(report.missing+' imóvel(is) em aberto com aluguel a informar.',39,y);
    y -= 20;
  }
  for (const [title,rows] of [
    ['Pagaram',report.paid],
    ['Sem pagamento registrado',report.outstanding.filter(row=>!row.received)],
    ['Pagamento parcial',report.outstanding.filter(partial)],
    ['Recebimentos de competências anteriores',report.recovered],
    ['Pendências de meses anteriores',report.carried]
  ]) {
    if (y<155) page();
    heading(title+' ('+rows.length+')');
    if (!rows.length) {
      text('Nenhum imóvel nesta lista.',47,y);
      y -= 28;
    }
    for (const row of rows) {
      const lines = wrapped(row.name+(row.tenant?' | Inquilino: '+row.tenant:''));
      const notes = row.received && row.paymentNote ? wrapped('Conta de destino / observação: '+row.paymentNote) : [];
      const size = (lines.length+notes.length)*13+28;
      if (y-size<51) {
        page();
        heading(title+' (continuação)');
      }
      for (const line of lines) {
        text(line,47,y,10,true);
        y -= 13;
      }
      const details = [];
      if (row.origin) details.push('Origem: '+row.origin.split('-').reverse().join('/'));
      if (row.due) details.push('Venc.: dia '+row.due);
      if (row.received) {
        details.push('Recebido: '+amount(row.paymentAmount));
        details.push('Pagamento: '+(row.paymentDate?dateLabel(row.paymentDate):'A informar'));
      }
      if (!row.received || partial(row)) details.push('Saldo: '+(balance(row)===null?'A informar':amount(balance(row)/100)));
      text(details.join('   |   '),47,y,9);
      for (const note of notes) {
        y -= 13;
        text(note,47,y,9);
      }
      commands.push('0.86 0.89 0.93 RG 39 '+(y-7)+' m 556 '+(y-7)+' l S');
      y -= 21;
    }
    y -= 14;
  }

  // Text and image streams use ASCII, so string offsets equal PDF byte offsets.
  const logo = 'ffd8ffe000104a46494600010100000100010000ffdb0043000504040404030504040406050506080d0808070708100b0c090d131014131210121214171d1914161c1612121a231a1c1e1f212121141924272420261d202120ffdb0043010506060807080f08080f201512152020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020ffc000110800c800c803012200021101031101ffc4001f0000010501010101010100000000000000000102030405060708090a0bffc400b5100002010303020403050504040000017d01020300041105122131410613516107227114328191a1082342b1c11552d1f02433627282090a161718191a25262728292a3435363738393a434445464748494a535455565758595a636465666768696a737475767778797a838485868788898a92939495969798999aa2a3a4a5a6a7a8a9aab2b3b4b5b6b7b8b9bac2c3c4c5c6c7c8c9cad2d3d4d5d6d7d8d9dae1e2e3e4e5e6e7e8e9eaf1f2f3f4f5f6f7f8f9faffc4001f0100030101010101010101010000000000000102030405060708090a0bffc400b51100020102040403040705040400010277000102031104052131061241510761711322328108144291a1b1c109233352f0156272d10a162434e125f11718191a262728292a35363738393a434445464748494a535455565758595a636465666768696a737475767778797a82838485868788898a92939495969798999aa2a3a4a5a6a7a8a9aab2b3b4b5b6b7b8b9bac2c3c4c5c6c7c8c9cad2d3d4d5d6d7d8d9dae2e3e4e5e6e7e8e9eaf2f3f4f5f6f7f8f9faffda000c03010002110311003f00fb0350d42d74bd3e5bfbe90c76f0805dc296da0903381cf7ac7d7fc4d1e9be1d4d474a48352b9b89ada0b681a6f2c4ad3c8a89920120618b743c29a6f897c4569a5cd0e9326917baadc5ec12ca21b58a3702342aacce6465403322f535c7687a16a5aaea36b77791c76eb69ff1ed040cb22dbb6cd8679a44011e608595238c6c8f713924e467294a13bcadcb6dbab7fd7dc5a4a51b2dff00036c789bc58cbb934ef0e329e846a97041ff00c96a77fc249e2eff00a067877ff06773ff00c8d5dac512430a4312ed4450aaa3b01c0a7534ea75b7dcff00cc9b47cff0ff002387ff008493c5dff40cf0effe0cee7ff91697fe124f16ff00d033c3bff833b9ff00e46aee2929de7e5f73ff0030b47cff00af91c40f1278bbfe819e1dff00c19dcfff0022d1ff0009278b7fe819e1dffc19dcff00f2357714945e7e5f73ff0030b47cff00af91c47fc249e2dffa06787bff0006773ffc8d41f1278bbfe819e1dffc19dcff00f23576f45179f97dcffcc2d1f3febe4711ff0009278bb3ff0020cf0eff00e0cee7ff0091a8ff008493c5bff40cf0f7fe0cee7ff91abb7a28bcfcbee7fe6168f9fe1fe47107c4be2dff00a06787bff06773ff00c8d47fc249e2dffa067877ff0006773ffc8d5dbfe34b45e7e5f73ff30b47cff0ff0023873e24f1676d33c3dff833b9ff00e46a3fe124f16ffd033c3bff00833b9ffe46aede8a2f3f2fb9ff00985a3e7f87f91c47fc249e2dff00a067877ff06773ff00c8d47fc249e2effa06787bff0006773ffc8d5dc525179f97dcff00cc2d1f3febe4711ff09278b7fe819e1dcffd84ee7ff91a8ff8493c5dff0040cf0eff00e0cee7ff0091abb8fce928bcfcbee7fe6168f9ff005f2388ff008493c5dff40cf0effe0cee7ff91a93fe124f1767fe419e1dff00c19dcfff0022d7714b45e7e5f73ff30b47cffaf91c31f12f8b546e7d3bc38aa3a93aa5c0007fe0356be83e268f51f0fc9a86aab6fa75cdb4d7305cc0b3798b1b4323231048048c286e838615bf2c69342f0c83723a9561ea0f06bcb75dd0f50d2f51bab9b68e29e1bcc7daade7648c5cb04082786470512628aaaf1c802bed0410464c4a728a69dafd1ecafd9eaf7294537a5cf4bd3f50b4d534f8afec64f36de604a3ed2370ce3383f4a2b17c35e22b4d5659f4a8b48bdd2a7b282294c17514680c6e5c2b218d9908cc6dd0f6a2b48a924b9b725b4de9b191e2601bc7da682010747bbc82339ff4ab3aee8000600c01dab87f127fc940d37fec1177ff00a55675dcd4bfe27c97e6c17c3f37f920a28a2ac414514500145145001451450014514500145145001451450014514500145145001494b4500148406182320f506968a00e17c3181e3fd540000fec8b3e00c0ff008f9bca297c33ff00250355ff00b0459ffe94de51530f823e8bf2437f13f57f987893fe4a069bff00608bbffd2ab3aee6b86f127fc940d37fec1175ff00a55675dcd27fc4f92fcd82f87e6ff24145149562168a28a0028a28a0028a28a0028a28a00e5fc6de3df0cfc3fd08eafe24bf5810e443027cd35c30fe145ee7dfa0ee45789ea1fb4bdde99e1af0af8b6e3c3713e95ad5e5fdbcb691ca7cf8e385e358d958fca5b0c490460f623ad617ed43e08d4b50d4aebc75f6cb64d3b4ab0b5b5f2379696491e7707e5fe050181c9eb8c01debc5fc5383fb3f7c38ff00affd5fff0046455ead0a14a508caf7bbb3fb9e87055ad523292b5acbf53ef3f05f8e7c37e3ff000f8d6fc337df69b70de5c88ea52485f0094753d0e08f51e84d74d5f367ec8073f0ebc43ff615ff00da31d7d275c15a0a151c5743ae9c9ca0a4c28a28ac4d028a28a0028a28a0028a28a00e1bc33ff23feaa3fea1367ffa5379451e19ff0091ff0055ff00b04d9ffe94de51530f823e8bf2437f13f57f987893fe4a069bff00608bbffd2ab3aee6b86f12ff00c8ff00a6ff00d822ebff004aacebb9a4ff0089f25f9b05f0fcdfe4828a28ab10514514005145140051599abf88741f0fdb7da75dd6ac74b87a87bcb84841fa6e2335c6c9f1bfe15c64ff00c5636b2a8382f0c72ca9ff007d2a11fad5a84a5b225c92dd9e8b58be24d46e34ed2c496c42c9236cdc4676f04f1ef589a4fc57f86dadc8b1e9be37d1e691ba235d2c6c7f07c1ab7e33911f42824460e8d2643039046d3deb833173a5869c968ec74e17967562b747847c5899e6f821e33791d9dcdc5812cc7249f3fb9af1d6f0f5ef8b3e15fc23f0d69f24515dea5ab6ad6f1c93121109922396c0271807a57ac7c4e72df03bc69ed3e9ff00fa3cd721f0f8ff00a1fc05ff00b18355ff00d092baf2093596c25d6f2fd4e7cca29e324bc97e87a9f86be0a0f0158f97e18f1bea7a6f89616576be63bacae4b4658c725b74f2f11f5c961d73dabd17c31e3fd425d76dbc25e38d10e89e22b8566b592dc99acb52555dccd04bd885e4a36081eb5a7ab9ff0089a5c0e472bffa4d3d7197e49f8b1f0f324b6dbfbd0327a0fecb4358d1c64eb55953abaeb2b3eba5dfe869528469c14a1a6df8d8f62a29296b72028a28a0028a28a0028a28a00e1bc33ff250355ffb04d9ff00e94de5147867fe47fd57fec1367ffa5379454c7e08fa2fc90dfc4fd5fe61e24ff9281a6ffd822ebff4aacebb9ae1bc49ff0025034dff00b045d7fe9559d77349ff0013e4bf360be1f9bfc90514515620a28a28022b9b9b7b3b596eeee78e0b7850c924b230554503249278000ef5f2c78b3e3d78afc7de308fc07f066dcc7f68731ff6abafef2451f79d7231146073bc82c47400e335ff006acf89372b7307c35d26e0c71b46b73aa321c170798e13edc6f23bfcbef5d77ecb1e048344f87cfe32ba841d4b5d63e53b0e63b646c281e9b98163ebf2fa577c29c6952f6d3576f6472ca6e73f671f99d5f823e05785fc3c5757f1467c5fe26930f3ea3aae670aff00f4cd1f2147b9cb7b8e95eb091a47188e345445180aa3000fa53a96b8e7394dde4ce88c545591e7be3af839e03f1fd94a9ab68d15b5f30f9350b35114e87d49030e3d98115e61e03f871e29f863a378a747d73526bfd2e5bbb6fecb759098d902c85d82127cb6e5430e9c771835f46cc27311fb3bc6b27ac8a587e845719e2ad52fac6de38b51d32caf22724a93bb6e47b6783cd79f98e25c70b3a527a35bee91d385a29d68ce2b54782fc476cfc0ff001b7fd77d3bff00479ae57e1f7fc79fc05ffb0feabffa1257a37c5682cf52f805e2bbed26c44371e6599bbb68412b1ac7367cc19e76953cfa60d79cfc3de2cbe028ff00a98355ff00d092bb7248f2e5b057beb2fc99863ddf19276e8bf43eaad63fe42b727dd7ff0049a7ae3af39f8abf0f8fa6a179ff00a6b4aebb5a6dbaa5ce7fbcbffa4b3d71b76d9f8aff000f40efa8de67ff0005495e560ffde9facbf267657fe0affb77f347b3515e75e3ff001c5ee817d6da6e8ed17da36f9b3b3a6f0a0fdd5faf7fa63d69be09d5fc57e298ae2eeeb5582ded6093cbc456aa5dce33d49c0e08ec6ade614bdbfd5e29b9795bfcc5f559fb3f6ada48f47a29aa0aa2a962e40c163d4fbf14eaf48e40a28a2800a28a280386f0cffc8ffaaffd826cff00f4a6f28a3c33ff0023feabff00609b3ffd29bca2a63f047d17e486fe27eaff0030f120cfc40d33fec1177ffa55675dcd70de24ff009281a6ff00d822ebff004aacebb9a4ff0089f25f9b05f0fcdfe4828a28ab105252d25007e65fc51d565d6be2df8bb53958b17d4ae11093d1118a28fc15057e8af8274f8b4af87de1ed36150a96ba75bc400f68d6bf3a7e286972e8ff0016fc5fa6caa54a6a570ca08eaaec5d4fe2ac2bf457c11a845ab7c3df0eea70b064bad3ade5047bc6b9fd6bd5c6ff000e16d8f3f0df1cefb9d0d2647ad2d73fad7876eb567792d7c53ace8eec303ec5245b471fdd923615e5a57dcef66fe47ad61788f4c8f575b2b490e15e471b87f0feedb07f302bc0fe3141f16fe1b7850f8a34bf8b77da8d92dc470496f73616e92207c80c1d570dce38c0eb5ce7c00f1e7c47f88bf1405af883c63753e9ba5dabdf3c022897ce6c88d549080e3e724fd2b4ad81f6d41bba71ebbf7f422189f67552b3b9e876d73ff08f6bf7361ac5b09ace50d697d6ee32b2c4dc371dc60e7e9f5ae3ef7c1a9e03f1e7c19f0e4170971671f88353b8b4914e4b4126c78f77b80707d719ef5ebbf14bc3cd358a7882d133240025c01dd3b3fe1d0fb1f6ae73c2b6363e3193c3d6f7f2f97aaf85af96fec666192f09cac917d3047e4be95f3795d69603132c1547eecb58fdcffaf53d7c5d3589a4b1105aad19dc6ba71aa5ce7d57ff004927acb5d374d4bcb7f18ea13b20f0ebc93471af024925b3863e4fd323eac3d2b53598de7f10cb6f18dcd24a9181ea4da4e07f3a8eead7fb57c43a67859155ac74d8d2eb512bd1e40a04687d738c9f6a7194e1394e1bdda5eaeebfe0bf2426a328a8cb6b26fe4717e2bd3ae6dfc2169abea4b8d4f55bd373303ff2cc18ced4fa015d4fc21ff9162fff00ebf0ff00e80b51fc5eff009026983b7da5bff40352fc22ff009162fbfebf0ffe80b5c7429aa599f22e8bf4dfe66f526e783e67dff53d1a8a28afaa3c60a28a2800a28a280387f0d7fc8ffaaffd826cff00f4a6f28a4f0d7fc8ff00aafa7f64d9ff00e94de51531f823e8bf240fe27eaff30f1273e3fd37fec1175ffa55675dcd70de24ff0091ff004dff00b045d7fe9559d77349ff0013e4bf3635f0fcdfe4828a4a5ab1051451401f1efed61f0fa7b6d6ed3e2369d016b5b944b4d44a8cf9722f1139f661f2e7d557d6bbbfd95fc7906b5e007f065d4e06a5a1b131213cc96ced9523d76b12a7d06df5af7bd534cd3f5ad26eb49d56d23bcb1bb8cc53412ae56453d41af917c51f01bc7df0c7c5d1f8cfe13dc4da95b5b3992381086ba814f58d94f13211c71c91d4679af469d48d5a5ec66ecd6c724e0e153da476ea7d8d457867833f692f09ea6aba678ea393c1baf47f2cb0df23242cdeaae4657e8f8c7a9aeef59f8a5e0fd3b4e8a5d2f5483c45a85d9d965a6e8f2a5cdc5dbe33855527000e4b36154724d71ca8ce2ecd1d0a716ae99c37ed4c40f8117792066fad719ff7ebc2be03ea90fc2b5d53e21f8c637b1d26ff004f36da74471f68d424f315bf7319e4a61797385071cd59f881f1064d57c510c9ada5b78bfc531c9b34ed02cc9b8d2b4873c61f1ff1f971eb8f901e390315dd780bf67dd5bc45adaf8e3e34dfcb7d7f3e1d34a7901e07dd5948e028ed12600e87b8af4636a54796a3d1ff005a7f99c92bcea7343747b6f81be227843e28787a4b8d16e965263db77a7ce02cd06460abafa1fef0c83eb5e5da8417be04f1d05b724f90e25858f49623d8fe1953ee2b23c7bfb3fea9a06b1ff09c7c15bf934dd46dc991b4c8a5dbf5f258f183de26f94f41e959ba4fc5eb2f8836f0f85bc6f0c3e1cf1958bf931dc5c29860b96e8d1be7985c9c70df2e7a119c57ce66d973c4d155f0baca3aaee7ab81c5fb1a9ecebe8a5a791f414977a72595c78cda512d9f951dcc0b9c1dea8e9b4fbfcf8fad5bf08697358e8ed7b7c07f696a4e6eee8fa33745fa0181f9d79ef84b4ad66ef528bc2daa42f169da75c7dba78e55eadfc0a3b152df37a75af64ae4c0375ff7d28dad7d3fbcfe27fa2f99d1895ecff769deff00974ff33cd3e2ff00fc8174cffaf86ffd00d4df084ffc5317dff5f87ff405a87e2fff00c81f4c1ff4f0dffa054bf0878f0c5f8ffa7c3ffa02d712ff0091bbf4fd0e87fee2bd7f53d1e8a28afa53c80a28a2800a28a280386f0d7fc8ff00aaff00d826cfff004a6f28a3c35ff250355ffb04d9ff00e94de51531f823e8bf240fe27eaff30f127fc940d37fec1175ff00a55675dcd70de24ff9281a6ffd822ebff4aacebb9a4ff89f25f9b1af87e6ff00241451595a8788fc3fa4dc8b6d4f5cb0b29caee114f7088e47aed2738f7ad126f611ab4554b1d4f4dd4ecfed9a6ea16d7b6c7389ade559138ebf329229b63ab695aa19469ba95ade98b024fb3ccb26cce719da4e3a1fca8b302ed3599554b310140c927802a0bdbfb1d3adbed3a85e41670642f993c8b1ae4f419240a9219adeeed9668258e78255caba3065707d08e08a5603cb3c7ff163e0f6890341e24bdd375eb98c716304297b27d0f555ff0081115f3bc7ab78abe316bd73a07c26f0469de0cd166022bfbdb3b7481da227389e7450769ebe5275ef915f63c9a8f862daf869b2dfe970dde428b7696257c9e836e7393f4ad276b4b1b692691a1b6813e677621157dc9e82bae155535a475f37fa184a9b9bd5e9fd753cdbe177c14f0afc32b45b8b68c6a3aeba6d9b539d00619eab1af48d7d8727b935d0f8c2d8cfaa787dc69f7375e5dcb1dd01c08b81cb7ca78fcab76df5ed12eeda7b9b5d66c6782dc665923b94658c7fb441c0fc6a187c51e1ab89d20b7f10e992cae76aa25e46ccc7d000dcd70e2a9cb130719bdffe1ce9a32549a71327c0d6c6db4fbe0d637369bee58edb8392dc9e47ca38ae77e297c15f0afc4eb269eea3feced71136c3a94080b1c745917fe5a2fb1e47622bd0eff56d2f4b08753d4ad6c8499d9f689963dd8eb8dc466aadbf89bc3979751dada6bfa6dc4f29c24515dc6cce7d803934b0b4e586828c1edd42b49559372ea7cb1e1ff1dfc4df809aec3e13f881a5dcebbe1a3f2db5dc19959231de190fde503fe59be08ed8eff51687e2cd03c49e1c8fc41a35fadd5838e5951b721eeac98dcac33d08cd4b3f89fc376d70f6f73e20d3619a3243c725dc6aca7b8209c8ad1b7b8b7bab74b9b59a39e1906e592260cac3d411c1aebad3e757e5b3fc3ee30a71e5d2f74792fc45d46f3c40f6967a5e8ba8c905b333b4c6d241bd88c0006338c679a93e1d6a977a04173a7eaba36a31453c8255996d2460a700104019c7039af5bcfbd19e339e2bc0fece9fd63eb3ed3def4d3b773d4fad47d97b1e5d3d48edee22b98166858b2374254a9fc8f352d267de8dc38191cf4f7af5d5eda9c02d14526412467914c05a28a280386f0d7fc940d57fec1367ff00a5379451e1aff9281aaffd826cff00f4a6f28a98fc11f45f921bf89fabfcc3c49ff23fe9bff608baff00d2ab3aee6b86f12ffc8ffa6ffd822ebff4aacebb9a4ff89f25f9b05f0fcdfe48e17e2ef8aaff00c15f083c45e24d2c0fb75adb810311908eeea81b1feceecfe1507c27f0e69de1ef867a4df83f69d4b53b48f50d435197e79aea59103b33b9c96c6700760062badf10685a6789fc397fe1fd620f3ec2fe168264ce0953dc1ec47507b102b8bf08685e3bf02e83178614d8789b49b25f2b4fba92e1ad2e63887dd8e55d8cadb4701948e07ddae94d3a7cab7b99bbf35cb9e15bbf8753f8d75db8f096a36326b17c91ff00695b5a1e8d19701dd00f95cef209382768f4af168a66f869f1c53c7a18c7e1ef156b37da2eabc6120956722190f6038fd1fd6bd77e1f781759f0d78a7c69e2ad62e6cdaf3c4d731dc0b3b46768edc206014c8c01727772768c554d43e1b5ff0089fe16f89bc1fe245d3e19f53bcbabeb49eda47956092499a58d8ee553956201c7519e99ad6328c64d5ee9d93febc88716d2ee79b7ed2570fe23f0a5fcaaec749f0fea36b68a07dc9ef246065cfa88e32aa3fda91fbad7d3310558515542a851800600e2bc7fc77f09f56d67e0be9bf0f3c3577668f6f24334d7ba84b2664746deee76ab16677249248eb5eb765f69fb0c3f6c8e38ee020122c4e5d41f6620123f01515249c22974bfe838a7ccdb3c4bc4d0c07f6d0f04b9850b9d06e4ee2a3391e7639af719955ade45650ca548208c83c5796f883c0fe2ebef8efa2fc44d37fb21acb49b092c45adc5cca924dbf7e5b2b1b05c6fe9cf4f7aeb231e3a9f58927bbb6d1edb4f8ece458ad61bc92479ae19976b3b18942a050dd01396a2a5a4a367b208e97bf73ccbf6648611f03a7510c603ea5781805186e40e7d78af26f07dcd81fd9075ad2e7f0adcea0d35cdd2a5e0b3dd6f66c5c627790025447f78900918af7ef84be05f137c3cf87177e1bd41f4cbdbbfb44d710496f3c8b1bf99ced6dc995c1ee01ac0f05fc36f881e10f8417fe01865f0fcb35eb5c7fc4c4cf332c4b30c31f2bcb058804e3e600f19addd48f349dfaa7f999a8be54bc8e53e31c512fec99e1846d661f11795369ebfda319f316e480416527939e473cfaf39af5db7b9f0ff00887c55a669b3783afacee2cd0ea76f797761f67113c6cab846c72c44872076cfad71be29f82ba9cff02b43f85fe16d42d1974e9e39e4bdd45dd3795667385456fbccc78cf03d6bd0ee87c40ba5b3b782cf44d393cf88dd5ca5f4b33888303208d4c2a371008049e339ace524e2927d596934f5f23c86e757d07c39fb5b78bb58d793658c3e1889e6956d1e7d803212cc11588181c93c574ff03b45bd827f1778a6da25b0f0bf88ef96f745d3959711c3839976292b1efc83b07231c815a767e02f1027c7cd67c79789a54ba36a5a62e966d7ce7694202a77b029b4e7690573d0f53527c3cf017887e1d6b9ab691a75f59ddf81ee676b9b0b59647171a6b372f1afca55a3cf4190475ea4e5ce7170b27ad90453bdd995fb42c3149e0cf0ebba02dff091d847bb1cec690865cfa11c11debd2b57f0de91aeae9f16a96a9716d613fda23b775063670ac8bb97a10031c0e99c7a572ff157c1dae78db41d274dd124b185ecf54b7d45def24750442db8200aadd73d7b7bd7436ade2f9b5b8e4beb6d32cf4c8a19098adee9e69269491b325a250aa06ecf52491e9595fdc8d9ed72adabb9e4df083c2da26b30f8c65bcb088dc69be34ba7b499570f0089e364453d93a8dbd304f14ef85fe1ad035af10fc53b5d5748b5bb8a2f134f0c5e646330a6c53b50f541924fca462bb4f865e0fd7bc1f1f89d3596b097fb6359b8d5a2fb24cedb04b8fddb6e45e46dea3ae7a0acdf09784fc75e13d4bc657b15be8574fe22d564d4e1dd7b328b7dca06c7022f9f181d08cfb56b29ddcacfb1118d92ba287c2ef116a1a6f8cbe20780359d566bfd3fc2b345359deddc85e48ed6542fe5c921e5b601f78f38eb58de16f11eada2fc798a7d72e98e99f116c45d5944e47fa1cf0e7cb87d8980a93eac7daba3b7f85fabe99e1ed66186fed756d6fc537c973afdf5c16b759600c37410a287dabb374632780c4927a549f12be14c7e22f0fd82f826c347d075fd3efa1beb5bf11087c968ce707cb425811c6381d0f6a39a0e4fcffabfde3b4ade87ab5155ac4deb58407528e18ef0a0f396072f186efb490091f502ac5719b1c3f86bfe4a06aa7fea1367ff00a5379451e19ff9281ab7fd822cff00f4a6f28a987c11f45f921bf89fabfcc3c4bff23fe9bff608baff00d2ab3aee6b86f127fc8ffa6ffd822ebff4aacebb9a4ff89f25f9b05f0fcdfe48648e510b2c6d211fc2b8c9fcc8a83ed52ffcf85c7fe39ffc555aa29b4decc132afdaa5ff009f0b8ffc73ff008aa3ed52ff00cf85c7fe39ff00c555aa2972bee3baec55fb54bff3e173ff008e7ff154cbdbb92dee34f8d02e2e6e3ca6ddd40d8cdc7be5455cfc2919118a9640c54e54919c1e991f99a4e32b68c1357d8e6752f115e58ea57f68904721f2d52d383ccc577156f6c7cddb856ab936ab73fd9ba43a3c10cda814532c8b9442632e7032324e30067bd6c18612e58c2858f2495193c63f9122924b7b796dfecf2411bc3803cb6405703a0c74ac3d955bcbdfdf6fbeff00f00d79e1a7ba619d6ae97c39aa5ee609a7b16923592307cb94a8182067df0467a83cd10eb3787c3baade4822375626418db81f2a861b80623a1ecc7f0e83716dedd6dbeccb04620c6df2c20db8f4c74c5225adb476e6da3b7892020e6354014e7af1d28f6556ff00174b7cc39e1dba952e2fcc1aad85b3346b1dc4723316e0e542e31ff7d1a71bc906be96002f96d6cd37fb590e07e5cd589ed2d6e828b9b58a709ca8910363e99a976279825d8bbf1b77639c7a67d2b5e59ddeba5d7fc31178db639fd3b5d179e24bab42e0c0c196dce080c63387e48c1c93c63b29a6d8eb37f73e269ec1e38fecc924a8094da709b790dbbe6396e46063835d02c10a840b0a011f28028f97e9e9d6905bc01f788503ee2db828ce4f04fd6b254aae9796ceff00f00b7386b68f433a2d5c25aeab7577b562b199d32bdd5554fe7cff002a6e81aac9aa58c86e5512ee07d92aa2b2819019701b9e840fa835a861859594c2855cee6054618fa9f7e053822091a40803b000b01c9c74e6b450a8a49b96843946cd58aff6a97fe7c2e7ff001cff00e2a8fb54bff3e173ff008e7ff1556a92b4e57dc9baec56fb54bff3e173ff008e7ff1547daa5ff9f0b8ff00c73ff8aab34b472bee175d86a31740c51909fe16c647e54ea28ab24e1bc33ff23feabff609b3ff00d29bca28f0cffc8ffaaffd826cff00f4a6f28a98fc11f45f921bf89fabfcc3c4bff23fe9bff608baff00d2ab3aee6b86f127fc8ffa6ffd822ebff4aacebb9a4ff89f25f9b05f0fcdfe4828a28ab105723e2687507f146892cb6f7775a02c372b7515a6e244e76792ceaa773200251c670cca48e8475d494d3b3b899e61a8e93e241a8cb79a3c7a94b632ad9dadce9b753b03e5e17f7f1b963fbd8ce778070eb9fe203302691e22865f146af2beafb5ae6fadad6ca00ec67597608e5e5beea10c5768046e6fa57ab515a7b462e539df0ca6a96ba643637de799edac2d50acca3679be59df89724b9dc3927a71d735c2cb63f101a2d48ea96f74e8fab34b2259dd349e64474f2a822e1488d6e7671ea093d093eb945253b3bd8394f37f105978bf52f035859db4f771eb9651a4570a14aa5e4ed6bb77091586d5491c3efe99423078aadacd9f8ce2bed467d03ed925e0d1dada69db7a2b5c2b458923566d8e4a79a57685da54839ddc7a8d14d54b740e538dd3e4be97c1f3e9dac68b7ace22b9645b53244d3c4921118dc5f7a4922ed382d9e4e48e958b2f85fc516575e1a8b4cd467223f27ed68f2c8c96d89fcd99c48cc77ef52d0856dc71b48c006bd3314b4b9dad8394f33d2d351967d7a1b3b6d774f1ab5dc56f125f090881406f36746666c16504f18507cb1d49aa1a8699f103fb63c4434a7ba8ddadf505b690cb88ca9821166a849c0657127b83b89fbc33eb5453f69adec1ca78e6a3a6f8e1ec6e574e8b524b477d43fb362f31849048c90fd919f27214389cfcd90030cf6aee2dd35c4f1b788de0594c2f6367f653725fecde7033799b7d3831e7039e3d0d7574b49d4bab58146c79edfc77f2fc40f3d2df5db66834e9639a7b6577b5b8768c101559b6fc8471c062cd8ce01ceb7806c752d3bc392da6a50ed64b993ca95bcd0f711f1b646491dd918f236eeed9006703abc0f4a2939dd5876d6e2d14515030a28a280385f0cffc940d57fec1367ffa5379451e19ff009281aaff00d822cfff004a6f28a987c11f45f921bf89fabfcc3c4c42f8f34f763b51747bb2cc7a002e6d39aed619e0b9884b6f324d19e8f1b0607f11585e25d0347d4847ab6a17375633d84522c7776d7d25a18d5b6960590804128bc30238e95c5e93abea3a76ab6897179fda0b7b85b6bb3b564f3361905b5c140124de8ac6398007236919c6e89b4a574f5b6dd6cafaafbf62a2b4d76bee7ab5151c32a5c5bc73c47747228753ea08c8a92b44efaa2028a28a601451450014514500145145001451450014514500145145001451450014514500151cd3c16d1196e2648630796918281f89a26952dede49e5388e352ec7d001935e57ac6b1a8ea7ab5dc505eff66c76195babd1b1a4126c121b6b72e0a47b1194c93104e582819cedce73b7e6dbd922a31b9bde1920f8fb54653956d22cc83ea0dcde1068ad9f0df87f47d304baae9d73757b3dfc51ac977737d25db48abb8a80cec4000bb70a00e7a5156adca9277b25f912ef777362fac6d352b196c6fa113dbca0078d89c360e7b7b8ac8f117879b54f0dae99a5cb069f716f35b4f6d2b445d22686549141504123e5dbc11c1345142494b9d2d46db6b97a186be1cf1a22844d5340445e02ad9dd8007a01f69a77fc23fe36ff00a0b685ff0080977ffc934514b921fcabee4179777f787fc23fe36cff00c85b42ff00c04bbffe49a53e1ff1affd05b42ffc04bbff00e49a28a3921fcabee4179777f789ff0008ff008dbfe82da17fe025dfff0024d1ff0008ff008d8ffcc5b42ffc04bbff00e49a28a3921fcabee4179777f787fc23fe36ff00a0b685ff0080977ffc9347fc23fe36edab685ff80977ff00c9345147243f957dc8579777f780f0ff008dbfe82da17fe025dfff0024d2ff00c23fe363d756d0bff012efff009268a28e487f2afb90ef2eefef0ff847fc6b8e356d0bff00012eff00f92693fe11ff001bff00d05b41ff00c04bbffe49a28a3921fcabee42bcbbbfbc53e1ff001ae78d5b42ff00c05bbffe49a4ff00847fc6dff416d0bff012efff009268a28e487f2afb905e5ddfde1ff08ff8dbfe82da17fe025dff00f24d03c3fe35efab685ff80977ff00c9345147243f957dc82f2eefef01e1ff001b6ee756d071ff005e977ffc9341f0ff008dbfe82da17fe025dfff0024d1451c90fe55f721de5ddfde1ff08ff8dbfe82da0ffe025dff00f24d1ff08ff8dbfe82da0ffe025dff00f24d1451c90fe55f720bcbbbfbc6b7873c68ea51f54d01d4f055aceec823d08fb4d6e7877c3c74bf0dbe9baac906a1717335cdc5d489094495a695a460149240f9b6f24f0051453b4526924afe42bbbdee6bd8d8da69b63158d8c2b05bc40848d7385c9cf7fad1451424a2acb61b6dbbb3ffd9>';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count '+pages.length+' /Kids ['+pages.map((_,i)=>(6+i*2)+' 0 R').join(' ')+'] >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
    '<< /Type /XObject /Subtype /Image /Width 200 /Height 200 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter [/ASCIIHexDecode /DCTDecode] /Length '+logo.length+' >>\nstream\n'+logo+'\nendstream'
  ];
  for (const [i,lines] of pages.entries()) {
    const stream = lines.join('\n');
    objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /R 3 0 R /B 4 0 R >> /XObject << /Logo 5 0 R >> >> /Contents '+(7+i*2)+' 0 R >>');
    objects.push('<< /Length '+stream.length+' >>\nstream\n'+stream+'\nendstream');
  }
  let file = '%PDF-1.4\n';
  const offsets = objects.map((object,i)=>{
    const offset = file.length;
    file += (i+1)+' 0 obj\n'+object+'\nendobj\n';
    return offset;
  });
  const xref = file.length;
  file += 'xref\n0 '+(objects.length+1)+'\n0000000000 65535 f \n';
  file += offsets.map(offset=>String(offset).padStart(10,'0')+' 00000 n \n').join('');
  return file+'trailer\n<< /Size '+(objects.length+1)+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';
}
function closingPdfUrl(period) {
  const file = closingPdf(period,closingSummary(period));
  return URL.createObjectURL(new Blob([file],{type:'application/pdf'}));
}
let previewUrl = '';
function downloadClosingPdf() {
  const period = reportPeriod;
  const url = closingPdfUrl(period);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'Fechamento_GM_Liber_'+period+'.pdf';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
const monthName = period => new Date(period+'-01T12:00:00').toLocaleDateString('pt-BR',{month:'long',year:'numeric'});
function reportMonthSelector() {
  const next = new Date(currentPeriod()+'-01T00:00:00Z');
  next.setUTCMonth(next.getUTCMonth()+1);
  const periods = [...new Set([...Object.keys(state.ledger),next.toISOString().slice(0,7)])].sort().reverse();
  if (!periods.includes(reportPeriod)) reportPeriod = currentPeriod();
  return '<label>Mês dos relatórios<select id="reportPeriod">'+periods.map(period=>'<option value="'+period+'"'+
    (period===reportPeriod?' selected':'')+'>'+monthName(period)+'</option>').join('')+'</select></label>';
}
function selectedReceiptPayments() {
  const {entries,recovered} = closingSummary(reportPeriod);
  return [...entries,...recovered].filter(row=>row.received&&(receiptFilter==='all'||receiptCategory(row)===receiptFilter)).sort((a,b)=>
    b.paymentDate.localeCompare(a.paymentDate)||a.name.localeCompare(b.name,'pt-BR'));
}
function receiptStatusLabel(row) {
  return {partial:'Parcial',received:'Recebido',paid:'Quitado'}[receiptCategory(row)];
}
function receivedView() {
  const payments = selectedReceiptPayments();
  const rows = payments.map(row=>{
    const isPartial = partial(row);
    const status = receiptStatusLabel(row);
    return '<tr><th scope="row">'+escape(row.name)+(row.tenant?'<p class="meta">'+escape(row.tenant)+'</p>':'')+'</th>'+
      '<td>'+(row.paymentDate?dateLabel(row.paymentDate):'A informar')+
      (row.paymentNote?'<p class="meta">'+escape(row.paymentNote)+'</p>':'')+'</td>'+
      '<td class="receipt-amount">'+(row.paymentAmount===''?'A informar':money(row.paymentAmount))+'</td>'+
      '<td><span class="badge '+(isPartial?'urgent':'')+'">'+status+'</span>'+
      (isPartial?'<p class="meta">Faltam '+money(balance(row)/100)+'</p>':'')+'</td>'+
      '<td><div class="actions">'+action('rent-origin-pay',(row.origin||reportPeriod)+'/'+row.id,'Editar pagamento')+
      (receiptReady(row)?action('rent-origin-receipt',(row.origin||reportPeriod)+'/'+row.id,'Imprimir recibo'):'')+'</div></td></tr>';
  }).join('');
  const received = payments.reduce((total,row)=>total+cents(row.paymentAmount),0);
  return '<section class="panel received-panel filtered-report" id="rentalReceipts" data-rent-report tabindex="-1" aria-labelledby="rentalReceiptsTitle">'+
    '<h2 id="rentalReceiptsTitle">Recebimentos · '+monthName(reportPeriod)+'</h2>'+
    rentalReportControls('receiptFilter',receiptFilters,receiptFilter)+
    '<p class="meta filtered-count">'+filterLabel(receiptFilters,receiptFilter)+'</p>'+
    '<div class="actions no-report-print">'+action('download-receipts-xlsx','','Baixar planilha Excel')+'</div>'+
    '<div class="stats">'+stat('Total da seleção',money(received/100))+stat('Com recebimento',payments.length)+
    stat('Pagamentos parciais',payments.filter(partial).length)+'</div>'+
    (payments.some(row=>row.paymentAmount==='')?'<p class="meta receipt-note">O total soma apenas os pagamentos com valor informado.</p>':'')+
    (rows?'<div class="received-table"><table aria-label="Aluguéis recebidos"><thead><tr>'+
    '<th scope="col">Imóvel</th><th scope="col">Data do pagamento</th><th scope="col">Valor recebido</th>'+
    '<th scope="col">Situação</th><th scope="col">Ações</th></tr></thead><tbody>'+rows+'</tbody></table></div>':
    emptyMessage('Nenhum pagamento registrado para este mês.'))+'</section>';
}
function receiptSpreadsheet(period,payments,filter) {
  return rentalSpreadsheet(period,[{name:'Recebimentos',title:'Recebimentos de aluguéis',rows:payments,description:filter}]);
}

function rentalSpreadsheet(period,sheets) {
  const namespace = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const relations = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const packageRelations = 'http://schemas.openxmlformats.org/package/2006/relationships';
  const xml = value => String(value ?? '').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g,'').replace(/[&<>]/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[char]));
  const text = (value,style='') => '<c t="inlineStr"'+style+'><is><t xml:space="preserve">'+xml(value)+'</t></is></c>';
  const number = (value,style) => value===null?'<c/>':'<c s="'+style+'"><v>'+value+'</v></c>';
  const row = (index,cells) => '<row r="'+index+'">'+cells.join('')+'</row>';
  const amount = value => value===''?null:cents(value)/100;
  const date = value => {
    if (!value) return null;
    const days = Date.parse(value+'T00:00:00Z')/86400000;
    return days+(value<'1900-03-01'?25568:25569);
  };
  const headings = ['Imóvel','Inquilino','Competência de origem','Data do pagamento','Valor recebido (R$)',
    'Situação','Saldo em aberto (R$)','Conta de destino / observação','Valor do aluguel (R$)','Dia do vencimento'];
  function worksheet({title,rows:payments,description,closing}) {
    const detailRows = payments.map((payment,index)=>row(index+5,[
      text(payment.name),text(payment.tenant),text((payment.origin||period).split('-').reverse().join('/')),
      number(date(payment.paymentDate),2),number(amount(payment.paymentAmount),3),
      text(payment.received?receiptStatusLabel(payment):'Sem pagamento'),
      number(balance(payment)===null?null:balance(payment)/100,3),text(payment.paymentNote,' s="4"'),
      ...(closing?[number(amount(payment.amount),3),text(payment.due)]:[])
    ]));
    const received = payments.reduce((sum,payment)=>sum+cents(payment.paymentAmount),0)/100;
    const lastDetail = 4+payments.length;
    const total = row(lastDetail+1,[text('Total recebido',' s="1"'),'<c/>','<c/>','<c/>',
      payments.length?'<c s="5"><f>SUM(E5:E'+lastDetail+')</f><v>'+received+'</v></c>':number(0,5)]);
    const columns = [34,30,23,20,23,19,23,58,...(closing?[24,20]:[])].map((width,index)=>
      '<col min="'+(index+1)+'" max="'+(index+1)+'" width="'+width+'" customWidth="1"/>').join('');
    return '<worksheet xmlns="'+namespace+'"><sheetViews><sheetView workbookViewId="0">'+
      '<pane ySplit="4" topLeftCell="A5" activePane="bottomLeft" state="frozen"/>'+
      '</sheetView></sheetViews><cols>'+columns+'</cols><sheetData>'+
      row(1,[text(title,' s="1"')])+
      row(2,[text(monthName(period)+' · '+description)])+
      row(4,headings.slice(0,closing?10:8).map(label=>text(label,' s="1"')))+detailRows.join('')+total+
      '</sheetData><autoFilter ref="A4:'+(closing?'J':'H')+lastDetail+'"/></worksheet>';
  }
  const styles = '<styleSheet xmlns="'+namespace+'">'+
    '<numFmts count="2"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/><numFmt numFmtId="165" formatCode="&quot;R$&quot; #,##0.00"/></numFmts>'+
    '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>'+
    '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>'+
    '<borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'+
    '<cellXfs count="6"><xf xfId="0"/><xf fontId="1" applyFont="1" xfId="0"/>'+
    '<xf numFmtId="164" applyNumberFormat="1" xfId="0"/><xf numFmtId="165" applyNumberFormat="1" xfId="0"/>'+
    '<xf applyAlignment="1" xfId="0"><alignment wrapText="1" vertical="top"/></xf>'+
    '<xf numFmtId="165" applyNumberFormat="1" fontId="1" applyFont="1" xfId="0"/></cellXfs>'+
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
  const sheetParts = sheets.map((_,index)=>'worksheets/sheet'+(index+1));
  const overrides = [['workbook','sheet.main'],...sheetParts.map(part=>[part,'worksheet']),['styles','styles']].map(([file,type])=>
    '<Override PartName="/xl/'+file+'.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.'+type+'+xml"/>').join('');
  const relationship = (id,type,target) => '<Relationship Id="rId'+id+'" Type="'+relations+'/'+type+'" Target="'+target+'"/>';
  return zipSpreadsheet({
    '[Content_Types].xml':'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'+
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'+
      '<Default Extension="xml" ContentType="application/xml"/>'+overrides+'</Types>',
    '_rels/.rels':'<Relationships xmlns="'+packageRelations+'">'+relationship(1,'officeDocument','xl/workbook.xml')+'</Relationships>',
    'xl/workbook.xml':'<workbook xmlns="'+namespace+'" xmlns:r="'+relations+'"><bookViews><workbookView/></bookViews>'+
      '<sheets>'+sheets.map(({name},index)=>'<sheet name="'+name+'" sheetId="'+(index+1)+'" r:id="rId'+(index+1)+'"/>').join('')+'</sheets></workbook>',
    'xl/_rels/workbook.xml.rels':'<Relationships xmlns="'+packageRelations+'">'+
      sheetParts.map((part,index)=>relationship(index+1,'worksheet',part+'.xml')).join('')+
      relationship(sheets.length+1,'styles','styles.xml')+'</Relationships>',
    'xl/styles.xml':styles,
    ...Object.fromEntries(sheets.map((sheet,index)=>['xl/'+sheetParts[index]+'.xml',worksheet(sheet)]))
  });
}
function zipSpreadsheet(files) {
  const encoder = new TextEncoder();
  const contents = [], directory = [];
  let offset = 0, directorySize = 0;
  for (const [path,content] of Object.entries(files)) {
    const name = encoder.encode(path);
    const data = encoder.encode('<?xml version="1.0" encoding="UTF-8"?>'+content);
    let crc = 0xffffffff;
    for (const byte of data) {
      crc ^= byte;
      for (let bit=0;bit<8;bit++) crc=(crc>>>1)^((crc&1)?0xedb88320:0);
    }
    crc ^= 0xffffffff;
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0,0x04034b50,true);
    local.setUint16(4,20,true);
    local.setUint16(12,33,true);
    local.setUint32(14,crc,true);
    local.setUint32(18,data.length,true);
    local.setUint32(22,data.length,true);
    local.setUint16(26,name.length,true);
    contents.push(local.buffer,name,data);
    const central = new DataView(new ArrayBuffer(46));
    central.setUint32(0,0x02014b50,true);
    central.setUint16(4,20,true);
    central.setUint16(6,20,true);
    central.setUint16(14,33,true);
    central.setUint32(16,crc,true);
    central.setUint32(20,data.length,true);
    central.setUint32(24,data.length,true);
    central.setUint16(28,name.length,true);
    central.setUint32(42,offset,true);
    directory.push(central.buffer,name);
    offset += local.byteLength+name.length+data.length;
    directorySize += central.byteLength+name.length;
  }
  const footer = new DataView(new ArrayBuffer(22));
  footer.setUint32(0,0x06054b50,true);
  footer.setUint16(8,directory.length/2,true);
  footer.setUint16(10,directory.length/2,true);
  footer.setUint32(12,directorySize,true);
  footer.setUint32(16,offset,true);
  return new Blob([...contents,...directory,footer.buffer],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
}
function downloadReceiptsSpreadsheet() {
  downloadSpreadsheet(receiptSpreadsheet(reportPeriod,selectedReceiptPayments(),filterLabel(receiptFilters,receiptFilter)),
    'Recebimentos_GM_Liber_'+reportPeriod+'.xlsx');
}

function downloadClosingSpreadsheet() {
  const {entries,recovered,outstanding,carried,cutoff} = closingSummary(reportPeriod);
  const description = 'Dados até '+dateLabel(cutoff);
  const file = rentalSpreadsheet(reportPeriod,[
    {name:'Pagamentos',title:'Pagamentos do fechamento',rows:[...entries.filter(row=>row.received),...recovered]},
    {name:'Em aberto',title:'Aluguéis em aberto',rows:[...outstanding,...carried]},
    {name:'Comparativo',title:'Pagos e em aberto na competência',rows:[...entries.filter(row=>row.received&&!partial(row)),...outstanding]}
  ].map(sheet=>({...sheet,description,closing:true})));
  downloadSpreadsheet(file,'Fechamento_GM_Liber_'+reportPeriod+'.xlsx');
}

function downloadSpreadsheet(file,filename) {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function monthlyReport() {
  const preview = rentalPdfPreview;
  const {entries,paid,outstanding,received,due,missing,carried,carriedDue,recovered,closingDate,cutoff} = closingSummary(reportPeriod);
  const showAmount = value => value==='' ? 'A informar' : money(value);
  const table = (title,rows,isPaid) => {
    const headers = isPaid?['Imóvel','Data do pagamento','Recebido']:['Imóvel','Vencimento','Situação','Saldo'];
    const body = rows.map(row=>{
      const key = (row.origin||reportPeriod)+'/'+row.id;
      const buttons = action('rent-origin-pay',key,row.received?'Editar pagamento':'Registrar pagamento')+
        (receiptReady(row)?action('rent-origin-receipt',key,'Imprimir recibo'):'');
      const details = isPaid ?
        '<td>'+(row.paymentDate?dateLabel(row.paymentDate):'A informar')+'</td><td>'+showAmount(row.paymentAmount)+'</td>' :
        '<td>'+(row.due?'Dia '+row.due:'A informar')+'</td><td>'+(partial(row)?'Parcial':'Sem pagamento')+
        '</td><td>'+(balance(row)===null?'A informar':money(balance(row)/100))+'</td>';
      return '<tr><th scope="row">'+escape(row.name)+(row.tenant?'<p class="meta">'+escape(row.tenant)+'</p>':'')+
        (row.origin?'<p class="meta">Origem '+escape(monthName(row.origin))+'</p>':'')+
        (row.received && row.paymentNote?'<p class="meta">Conta / observação: '+escape(row.paymentNote)+'</p>':'')+
        '<div class="actions closing-controls">'+buttons+'</div></th>'+details+'</tr>';
    }).join('');
    return '<section><h3>'+title+' ('+rows.length+')</h3>'+
      (rows.length?'<div class="closing-table"><table aria-label="'+title+'"><thead><tr>'+
        headers.map(label=>'<th scope="col">'+label+'</th>').join('')+'</tr></thead><tbody>'+body+'</tbody></table></div>':
        emptyMessage('Nenhum imóvel nesta lista.'))+'</section>';
  };
  return '<section class="panel closing" id="closing" data-rent-report tabindex="-1" aria-labelledby="rentalClosingTitle"><div class="panel-head"><div class="closing-heading"><img id="closingLogo" alt="GM Liber Ltda Imobiliária"><h2 id="rentalClosingTitle">Fechamento mensal · '+monthName(reportPeriod)+'</h2></div>'+
    '<div class="actions closing-controls">'+action('view-closing-pdf','',preview?'Ocultar prévia do PDF':'Visualizar PDF')+
    '<button class="primary small" data-action="download-closing">Baixar PDF do mês</button>'+
    action('download-closing-xlsx','','Baixar Excel do fechamento')+
    action('print-rental-section','closing','Imprimir')+'</div></div>'+
    (preview?'<div class="pdf-preview"><p class="meta"><a id="openPdf" target="_blank" rel="noopener">Abrir PDF em outra guia</a></p>'+
      '<iframe id="closingPdfFrame" title="Prévia do PDF de fechamento mensal"></iframe></div>':'')+
    '<p class="meta">Fechamento em '+dateLabel(closingDate)+' · Dados até '+dateLabel(cutoff)+'</p>'+
    '<div class="stats">'+stat('Aluguéis do mês',entries.length)+stat('Total recebido',money(received/100))+
    stat('Saldo do mês',money(due/100))+stat('Saldo de meses anteriores',money(carriedDue/100))+'</div>'+
    (missing?'<p class="meta closing-note">'+missing+' imóvel(is) em aberto com valor de aluguel a informar.</p>':'')+
    '<div class="columns">'+table('Pagaram',paid,true)+table('Sem pagamento integral',outstanding,false)+
    (recovered.length?table('Recebimentos de competências anteriores',recovered,true):'')+
    carriedRentTable(carried)+'</div></section>';
}
const solarKwh = milliKwh => (milliKwh/1000).toLocaleString('pt-BR',{maximumFractionDigits:3})+' kWh';
const solarMilliKwh = entry => Math.round(Number(entry?.kwh ?? '')*1000);
const solarRateCents = 100;
const hasSolarKwh = entry => typeof entry?.kwh==='string' && entry.kwh!=='';
const solarChargeCents = milliKwh => Math.round(milliKwh*solarRateCents/1000);
const solarCharge = milliKwh => money(solarChargeCents(milliKwh)/100);
const solarMonthCharge = entry => hasSolarKwh(entry)?solarCharge(solarMilliKwh(entry)):'—';
const solarTotalLabel = milliKwh => solarKwh(milliKwh)+' · '+solarCharge(milliKwh);
function previousSolarPeriod(period) {
  const priorDate = new Date(period+'-01T00:00:00Z');
  priorDate.setUTCMonth(priorDate.getUTCMonth()-1);
  return priorDate.toISOString().slice(0,7);
}
function solarComparisonRow({id,name},first,second) {
  const kwh = solarMilliKwh(first)+solarMilliKwh(second);
  return {id,name,first,second,kwh,amount:solarChargeCents(kwh)};
}
function solarComparison(period) {
  const previousPeriod = previousSolarPeriod(period);
  const {clients,months} = state.solar;
  const previous = new Map((months[previousPeriod]||[]).map(row=>[row.id,row]));
  const current = new Map((months[period]||[]).map(row=>[row.id,row]));
  const rows = clients.map(client=>solarComparisonRow(client,previous.get(client.id),current.get(client.id)));
  return {previousPeriod,rows,kwh:rows.reduce((sum,row)=>sum+row.kwh,0),amount:rows.reduce((sum,row)=>sum+row.amount,0)};
}
function solarMonthCell(entry) {
  if (!entry) return '<td class="meta">Sem lançamento</td>';
  const usage = entry.startDate ? '<p class="meta">Início '+dateLabel(entry.startDate)+
    (entry.endDate?' · Fim '+dateLabel(entry.endDate):' · Fim em aberto')+'</p>' : '';
  return '<td><strong>'+(entry.kwh===''?'Consumo a informar':solarKwh(solarMilliKwh(entry)))+'</strong>'+
    (hasSolarKwh(entry)?'<p class="meta">'+solarMonthCharge(entry)+'</p>':'')+usage+'</td>';
}
function solarComparisonView(period,individual) {
  const report = individual ? {previousPeriod:previousSolarPeriod(period),rows:[individual]} : solarComparison(period);
  const {previousPeriod,rows,kwh,amount} = report;
  const body = rows.map(row=>'<tr><th scope="row">'+escape(row.name)+'</th>'+
    solarMonthCell(row.first)+solarMonthCell(row.second)+'<td><strong>'+
    ([row.first,row.second].some(hasSolarKwh) ? solarKwh(row.kwh) : '—')+'</strong>'+
    ([row.first,row.second].some(hasSolarKwh) ? '<p class="meta">'+money(row.amount/100)+'</p>' : '')+'</td></tr>').join('');
  const footer = individual ? '' : '<tfoot><tr><th scope="row" colspan="3">Total geral lançado</th><td><strong>'+
    solarKwh(kwh)+'</strong><p class="meta">'+money(amount/100)+'</p></td></tr></tfoot>';
  const headingId = individual ? 'solarIndividualTitle' : 'solarComparisonTitle';
  return '<section class="panel solar-comparison" aria-labelledby="'+headingId+'">'+
    '<div class="panel-head"><h2 id="'+headingId+'">'+
    (individual?'Relatório individual de energia solar':'Comparativo de energia solar')+'</h2>'+
    (individual?'':'<div class="no-report-print">'+action('print-solar','','Imprimir / Salvar em PDF')+'</div>')+'</div>'+
    '<p class="meta">Tarifa aplicada: '+money(solarRateCents/100)+' por kWh.</p>'+
    '<div class="solar-table"><table><thead><tr><th scope="col">Inquilino</th>'+
    '<th scope="col">'+escape(monthName(previousPeriod))+'</th><th scope="col">'+escape(monthName(period))+'</th>'+
    '<th scope="col">Total dos dois meses</th></tr></thead><tbody>'+body+
    '</tbody>'+footer+'</table></div></section>';
}
function solarEntryFields({id,name},entry,period,label) {
  const firstDay = period+'-01';
  const endOfMonth = new Date(firstDay+'T00:00:00Z');
  endOfMonth.setUTCMonth(endOfMonth.getUTCMonth()+1,0);
  const dateBounds = 'min="'+firstDay+'" max="'+endOfMonth.toISOString().slice(0,10)+'"';
  const scope = ' de '+escape(name)+' em '+escape(monthName(period));
  const input = (title,key,type,attributes) => '<label>'+title+'<input type="'+type+'" name="'+
    key+'-'+period+'-'+id+'" aria-label="'+title+scope+'" value="'+escape(entry?.[key])+'" '+attributes+'></label>';
  return '<fieldset class="solar-month-entry"><legend>'+label+' · '+escape(monthName(period))+
    '</legend><div class="solar-month-fields">'+
    input('Consumo (kWh)','kwh','number','min="0" max="999999999" step="0.001" data-solar-kwh="'+id+'"')+
    '<div class="solar-month-charge">Valor calculado <output id="solarCharge-'+period+'-'+id+'">'+
    solarMonthCharge(entry)+'</output></div>'+
    input('Início do uso','startDate','date',dateBounds)+input('Fim do uso','endDate','date',dateBounds)+
    '</div></fieldset>';
}
function solarMonthlyView() {
  const {previousPeriod,rows} = solarComparison(solarPeriod);
  const entries = rows.map(row=>'<article class="solar-client-entry">'+
    '<div class="panel-head"><h3>'+escape(row.name)+'</h3><div class="solar-entry-total">Total dos dois meses <output id="solarTotal-'+
    row.id+'">'+solarTotalLabel(row.kwh)+'</output></div>'+
    '<button type="button" class="small" data-action="print-solar-client" data-id="'+row.id+
    '" aria-label="Imprimir ou salvar PDF de '+escape(row.name)+'">Imprimir PDF individual</button>'+
    '</div><div class="solar-months">'+
    solarEntryFields(row,row.first,previousPeriod,'Mês anterior')+
    solarEntryFields(row,row.second,solarPeriod,'Mês de referência')+'</div></article>').join('');
  return '<section class="panel solar-panel">'+solarToolbar()+
    '<p class="meta">Informe as datas e o consumo de cada mês. O valor é calculado automaticamente a '+money(solarRateCents/100)+' por kWh.</p>'+
    '<form id="solarEntries">'+entries+'<div class="actions"><button class="primary">Salvar os dois meses</button></div></form>'+
    '<details><summary>Adicionar cliente</summary><form id="solarClient"><label>Nome do cliente'+
    '<input name="clientName" maxlength="120" required></label><div class="actions"><button type="submit">Cadastrar cliente</button></div></form></details>'+
    '<p id="solarFeedback" class="meta" role="status"></p></section>'+solarComparisonView(solarPeriod);
}
function solarToolbar() {
  const alternateLabel = solarMode==='meter'?'Ver lançamentos mensais':'Voltar às leituras do medidor';
  return '<div class="toolbar"><label>Mês de referência<input type="month" id="solarPeriod" min="1900-01" value="'+
    solarPeriod+'"></label>'+action('switch-solar-mode','',alternateLabel)+'</div>';
}
function meterNumber(value,decimals=3) {
  return Number(value).toLocaleString('pt-BR',{maximumFractionDigits:decimals});
}
function meterSummary(entry) {
  const usage = entry.startReading && entry.endReading && validSolarNumber(entry.startReading,3) &&
    validSolarNumber(entry.endReading,3) ?
    solarMilliKwh({kwh:entry.endReading})-solarMilliKwh({kwh:entry.startReading}) : null;
  const charge = usage!==null && usage>=0 ? solarChargeCents(usage) : null;
  const lighting = entry.lighting==='' || entry.lighting===undefined ? 0 :
    validSolarNumber(entry.lighting,2) ? cents(entry.lighting) : null;
  const range = validPaymentDate(entry.startDate) && validPaymentDate(entry.endDate) ?
    'Consumo de '+dateLabel(entry.startDate)+' a '+dateLabel(entry.endDate) : 'Consumo no período';
  const value = amount=>amount===null?'—':money(amount/100);
  return '<tr><th scope="row" colspan="2">Total de uso no período</th><td>'+
    (charge===null?'—':solarKwh(usage))+'</td><td></td><td></td><td></td></tr>'+
    '<tr class="solar-meter-heading"><th scope="rowgroup" colspan="6">Resumo do período</th></tr>'+
    '<tr><th scope="row" colspan="4">'+range+'</th><td>'+value(charge)+'</td><td>Diferença entre as leituras</td></tr>'+
    '<tr><th scope="row" colspan="4">Iluminação pública</th><td>'+value(lighting)+'</td><td>Encargo adicional</td></tr>'+
    '<tr class="solar-meter-heading"><th scope="row" colspan="4">Total energia</th><td><strong>'+
    value(charge===null || lighting===null?null:charge+lighting)+'</strong></td><td>Valor total do período</td></tr>';
}
function meterTable(entry={},editable=false) {
  const field = (key,label,type) => {
    const value = entry[key] ?? '';
    if (!editable) return value ? (type==='date'?dateLabel(value):meterNumber(value)) : '—';
    return '<input type="'+type+'" name="'+key+'" aria-label="'+label+'" required value="'+
      escape(type==='date'||value===''?value:meterNumber(value))+'"'+
      (type==='date'?'':' inputmode="decimal" maxlength="24" placeholder="0"')+'>';
  };
  const readingRow = (label,date,reading,note) => '<tr><th scope="row">'+label+'</th><td>'+
    field(date,'Data da '+label.toLowerCase(),'date')+'</td><td>'+field(reading,label,'text')+
    '</td><td>kWh</td><td></td><td>'+note+'</td></tr>';
  return '<div class="solar-table solar-meter-table"><table><thead><tr>'+
    '<th scope="col">Descrição</th><th scope="col">Data</th><th scope="col">Leitura</th>'+
    '<th scope="col">Unidade</th><th scope="col">Valor</th><th scope="col">Observação</th></tr></thead><tbody>'+
    readingRow('Leitura anterior','startDate','startReading','Medição inicial')+
    readingRow('Leitura atual','endDate','endReading','Medição final')+
    '</tbody><tbody'+(editable?' data-meter-summary':'')+'>'+meterSummary(entry)+'</tbody></table></div>';
}
function solarView() {
  if (solarMode==='monthly') return solarMonthlyView();
  return '<section class="panel solar-panel">'+solarToolbar()+
    '<p class="meta">Informe as datas e as leituras acumuladas do medidor. A data final deve corresponder ao mês de referência. Tarifa de '+money(solarRateCents/100)+' por kWh.</p>'+
    state.solar.clients.map(client=>{
      const entry = state.solar.meterPeriods[solarPeriod]?.find(row=>row.id===client.id);
      return '<form class="solar-client-entry" data-meter-client="'+client.id+'"><h3>'+escape(client.name)+'</h3>'+
        meterTable(entry,true)+'<div class="toolbar"><label>Iluminação pública (R$)'+
        '<input name="lighting" type="text" inputmode="decimal" maxlength="24" placeholder="0,00" value="'+
        escape(entry?.lighting?meterNumber(entry.lighting,2):'')+'"></label></div>'+
        '<div class="actions"><button type="submit" class="primary">Salvar leitura</button>'+
        '<button type="button" class="small" data-action="print-solar-meter" data-id="'+client.id+'">Imprimir PDF individual</button></div>'+
        '<p class="meta" role="status" data-meter-feedback></p></form>';
    }).join('')+
    '<details><summary>Adicionar cliente</summary><form id="solarClient"><label>Nome do cliente'+
    '<input name="clientName" maxlength="120" required></label><div class="actions"><button type="submit">Cadastrar cliente</button></div></form></details>'+
    '<p id="solarFeedback" class="meta" role="status"></p></section>';
}
const vehicleAlertDays = 30;
const vehicleStates = [['','A confirmar'],['PA','Pará'],['TO','Tocantins'],['PE','Pernambuco'],['OUTRA','Outra UF']];
const licensingCalendars = {
  2026:{
    PA:['10-23','03-06','03-27','04-24','05-22','06-19','07-10','08-14','09-04','09-25',
        '11-06','03-13','04-10','05-08','05-29','06-26','07-17','08-21','09-11','10-02',
        '11-13','03-20','04-17','05-15','06-12','07-03','08-07','08-28','09-18','10-16'],
    TO:['10-30','09-30','09-30','10-30','10-30','10-30','10-30','10-30','10-30','10-30'],
    PE:['12-31','09-30','09-30','10-31','10-31','10-31','11-30','11-30','11-30','12-31']
  }
};
function officialVehicleDue(plate,uf,year) {
  const match = vehiclePlate(plate).match(/(\d)(\d)$/);
  const dates = licensingCalendars[year]?.[uf];
  if (!match||!dates) return '';
  const group = Number(match[2])+(uf==='PA'?(Number(match[1])>=7?20:Number(match[1])>=4?10:0):0);
  return year+'-'+dates[group];
}
function vehicleDeadline(vehicle,year) {
  return officialVehicleDue(vehicle.plate,vehicle.uf,year) ||
    (vehicle.due.startsWith(year+'-')?vehicle.due:'');
}
function vehicleDaysLeft(vehicle, today = dayKey()) {
  const year = today.slice(0,4);
  const due = vehicleDeadline(vehicle,year);
  const recorded = Number(vehicle.licensedYear||0)>=Number(year) || vehicle.paidYear===year;
  return due && !recorded ? (Date.parse(due)-Date.parse(today))/86400000 : Infinity;
}
function vehicleStatus(vehicle,year,deadline,days) {
  if (Number(vehicle.licensedYear||0)>=Number(year)) return {key:'crlv',label:'CRLV informado'};
  if (vehicle.paidYear===year) return {key:'paid',label:'Pago informado'};
  if (!deadline) return {key:'unknown',label:!vehicle.uf?'Confirmar UF':'Calendário indisponível'};
  if (days<0) return {key:'overdue',label:'Prazo passou'};
  if (days===0) return {key:'upcoming',label:'Prazo termina hoje'};
  if (days<=vehicleAlertDays) return {key:'upcoming',label:'Faltam '+days+' dia(s)'};
  return {key:'current',label:'No prazo'};
}
const queryStates = [['all','Todas'],...vehicleStates];
const queryStatuses = [
  ['all','Todas'],['settled','Quitados (pagos ou com CRLV)'],['paid','Pagamento informado'],
  ['crlv','CRLV informado'],['overdue','Prazo passou'],['upcoming','Vencem em até 30 dias'],
  ['current','No prazo (mais de 30 dias)'],['unknown','Sem prazo definido']
];
const defaultVehicleFilters = {uf:'all',status:'all',from:'',to:''};
let vehicleFilters = {...defaultVehicleFilters};
function filteredVehicles(today,year) {
  const {uf,status,from,to} = vehicleFilters;
  return state.vehicles.map(vehicle=>{
    const deadline = vehicleDeadline(vehicle,year);
    return {vehicle,deadline,status:vehicleStatus(vehicle,year,deadline,vehicleDaysLeft(vehicle,today))};
  }).filter(row=>
    (uf==='all'||(row.vehicle.uf||'')===uf) &&
    (status==='all'||status===row.status.key||(status==='settled'&&['paid','crlv'].includes(row.status.key))) &&
    (!from||(row.deadline&&row.deadline>=from)) && (!to||(row.deadline&&row.deadline<=to))
  ).sort((a,b)=>(a.deadline||'9999').localeCompare(b.deadline||'9999')||a.vehicle.plate.localeCompare(b.vehicle.plate));
}
function vehicleFilterControls() {
  const {uf,status,from,to} = vehicleFilters;
  return '<form id="vehicleQueryForm" class="query-controls">'+
    options('UF de registro','uf',queryStates,uf)+options('Situação','status',queryStatuses,status)+
    field('Vencimento a partir de','from','date',from)+field('Vencimento até','to','date',to)+
    '<div class="actions"><button type="submit" class="primary">Filtrar</button>'+
    '<button type="button" data-action="clear-vehicle-query">Limpar filtros</button>'+
    '<button type="button" data-action="print">Imprimir / Salvar em PDF</button></div>'+
    '<p id="vehicleQueryError" role="status"></p></form>';
}
function vehicleQueriesView() {
  const today = dayKey(), year = today.slice(0,4);
  const {uf,status,from,to} = vehicleFilters;
  const matches = filteredVehicles(today,year);
  const rows = matches.map(({vehicle,deadline,status:result})=>
    '<tr><th scope="row">'+escape(vehicle.name)+'</th><td>'+escape(vehicle.plate)+'</td>'+
    '<td>'+escape(vehicle.owner||'A informar')+'</td><td>'+escape(vehicle.uf||'A confirmar')+'</td>'+
    '<td>'+(deadline?dateLabel(deadline):'—')+'</td><td>'+result.label+'</td></tr>'
  ).join('');
  const chosen = (choices,value) => choices.find(([key])=>key===value)[1];
  return '<section class="panel vehicle-query">'+vehicleFilterControls()+
    '<h2>Relatório de veículos</h2><p class="meta">Exercício '+year+' · '+matches.length+' veículo(s) · Consulta em '+dateLabel(today)+'</p>'+
    '<p class="meta">UF: '+chosen(queryStates,uf)+' · Situação: '+chosen(queryStatuses,status)+
    ' · Vencimento: '+(from||to?(from?dateLabel(from):'Sem início')+' a '+(to?dateLabel(to):'sem limite'):'Todos')+'</p>'+
    (rows?'<div class="received-table"><table aria-label="Resultado da consulta de veículos"><thead><tr>'+
    '<th scope="col">Veículo</th><th scope="col">Placa</th><th scope="col">Em nome de</th><th scope="col">UF</th>'+
    '<th scope="col">Prazo</th><th scope="col">Situação</th></tr></thead><tbody>'+rows+'</tbody></table></div>':
    emptyMessage('Nenhum veículo corresponde aos filtros.'))+'</section>';
}
function vehiclesView() {
  const today = dayKey();
  const year = today.slice(0,4);
  const matches = filteredVehicles(today,year);
  const vehicles = matches.map(row=>row.vehicle);
  const next = matches.find(row=>row.deadline>=today&&['upcoming','current'].includes(row.status.key));
  const nextLabel = next ? '<strong>'+dateLabel(next.deadline)+'</strong><p>'+
    escape(next.vehicle.name)+' · '+escape(next.vehicle.plate)+'</p>' :
    '<p>Nenhum vencimento futuro em aberto com data definida nesta seleção.</p>';
  const overdue = vehicles.filter(vehicle=>vehicleDaysLeft(vehicle,today)<0).length;
  const upcoming = vehicles.filter(vehicle=>vehicleDaysLeft(vehicle,today)>=0&&vehicleDaysLeft(vehicle,today)<=vehicleAlertDays).length;
  const rows = vehicles.map(vehicle=>{
    const days = vehicleDaysLeft(vehicle,today);
    const official = officialVehicleDue(vehicle.plate,vehicle.uf,year);
    const deadline = vehicleDeadline(vehicle,year);
    const candidates = !vehicle.uf ? ['PA','TO','PE'].map(uf=>{
      const due = officialVehicleDue(vehicle.plate,uf,year);
      return due?uf+' '+dateLabel(due):'';
    }).filter(Boolean).join(' · ') : '';
    const status = vehicleStatus(vehicle,year,deadline,days).label;
    const dateDetails = (deadline?dateLabel(deadline):'—')+
      (official?'<p class="meta">'+(vehicle.uf==='PE'?'Limite do CRLV anterior':'Licenciamento anual')+'</p>':
        deadline?'<p class="meta">Data cadastrada</p>':'')+
      (candidates?'<p class="meta">Conforme a UF: '+candidates+'</p>':'');
    const urgent = days<=vehicleAlertDays?'urgent':'';
    return '<tr'+(next?.vehicle.id===vehicle.id?' class="next-vehicle-row"':'')+'><th scope="row">'+escape(vehicle.name)+(vehicle.notes?'<p class="meta">'+escape(vehicle.notes)+'</p>':'')+'</th>'+
      '<td>'+vehicle.plate+'</td><td>'+escape(vehicle.renavam||'—')+'</td><td>'+escape(vehicle.owner||'A informar')+'</td>'+
      '<td>'+escape(vehicle.uf||'A confirmar')+'</td><td>'+dateDetails+'</td>'+
      '<td><label class="vehicle-paid"><input type="checkbox" id="vehicle-paid-'+vehicle.id+'" data-vehicle-paid="'+vehicle.id+'"'+
      ' aria-label="Já paguei o licenciamento de '+vehicle.plate+' em '+year+'"'+(vehicle.paidYear===year?' checked':'')+
      '>Já paguei</label></td><td><span class="badge '+urgent+'">'+status+'</span></td>'+
      '<td>'+(canEdit()?'<div class="actions">'+action('edit-vehicle',vehicle.id,'Editar')+
        action('delete-vehicle',vehicle.id,'Excluir')+'</div>':'')+'</td></tr>';
  }).join('');
  return '<section class="panel filtered-report vehicle-management">'+
    '<div class="next-vehicle no-report-print"><h2>Próximo vencimento em aberto</h2>'+nextLabel+'</div>'+
    vehicleFilterControls()+
    '<h2 class="report-print-only">Relatório de veículos · '+year+'</h2>'+
    '<div class="stats">'+stat('Veículos no resultado',vehicles.length)+stat('Prazos passados',overdue)+
    stat('Vencem em até 30 dias',upcoming)+'</div>'+
    '<p class="meta">Exercício '+year+'. Selecione a UF de registro que consta no CRLV. Em PE, a data é o limite para circular com o CRLV anterior.'+
    ' Marque Já paguei para encerrar o alerta do exercício. Registre a emissão do CRLV separadamente após conferir no Detran.</p>'+
    '<p class="meta vehicle-sources">Calendários de 2026: <a target="_blank" rel="noopener" href="https://www.ioepa.com.br/arquivos/2025/2025.12.16.DOE.pdf#page=34">Pará</a> · '+
    '<a target="_blank" rel="noopener" href="https://www.to.gov.br/detran/noticias">Tocantins</a> · '+
    '<a target="_blank" rel="noopener" href="https://www.detran.pe.gov.br/documento-do-veiculo-crlv">Pernambuco</a></p>'+
    (rows?'<div class="received-table vehicle-table"><table aria-label="Documentos dos veículos"><thead><tr><th scope="col">Veículo</th>'+
    '<th scope="col">Placa</th><th scope="col">RENAVAM</th><th scope="col">Em nome de</th><th scope="col">UF</th><th scope="col" aria-sort="ascending">Vencimento</th><th scope="col">Pagamento '+year+'</th><th scope="col">Situação</th><th scope="col">Ações</th>'+
    '</tr></thead><tbody>'+rows+'</tbody></table></div>':emptyMessage('Nenhum veículo corresponde aos filtros.'))+'</section>';
}
function refreshVehicleAlerts() {
  const today = dayKey();
  const expired = state.vehicles.filter(vehicle=>vehicleDaysLeft(vehicle,today)<0).length;
  const upcoming = state.vehicles.filter(vehicle=>vehicleDaysLeft(vehicle,today)>=0&&vehicleDaysLeft(vehicle,today)<=vehicleAlertDays).length;
  const banner = byId('vehicleAlerts');
  banner.hidden = view==='vehicles'||expired+upcoming===0;
  banner.innerHTML = banner.hidden?'':'<button type="button" id="openVehicleAlerts">Documentos veiculares: '+expired+
    ' com prazo passado e '+upcoming+' com vencimento em até 30 dias. Ver veículos</button>';
}
const iptuQueries = {iptu:'', iptuCompany:''};
function iptuResults() {
  const iptuQuery = iptuQueries[view];
  const sourceRecords = (state.iptuDocuments[view] ?? []);
  const terms = normalizeSearch(iptuQuery.trim()).split(/\s+/).filter(Boolean);
  const lotSearch = normalizeSearch(iptuQuery.trim()).match(/^lote\s+(\d+)$/);
  const records = sourceRecords.filter(record=>{
    const alias = normalizeSearch(state.iptuAliases[record.registration] || '');
    if (lotSearch) {
      return record.lot.replace(/^0+(?=\d)/,'') === lotSearch[1].replace(/^0+(?=\d)/,'') ||
        alias.includes(terms.join(' '));
    }
    const matricula = state.iptuMatriculas[record.registration] || '';
    const compactMatricula = matricula.replace(/[.\s-]/g,'');
    const compactQuery = iptuQuery.trim().replace(/[.\s-]/g,'');
    if (/^\d+$/.test(compactQuery) && compactMatricula===compactQuery) return true;
    const searchable = alias+' '+normalizeSearch([matricula,record.cif,record.street,record.neighborhood,
      record.lot,record.text,record.registration,record.registration.replace(/\./g,'')].join(' '));
    return terms.every(term=>searchable.includes(term));
  });
  const rows = records.map(record=>{
    const alias = state.iptuAliases[record.registration];
    const matricula = state.iptuMatriculas[record.registration];
    return '<tr><th scope="row">'+escape(record.cif)+'</th><td>'+escape(record.registration)+'</td>'+
    '<td>'+escape(matricula || '—')+'</td>'+
    '<td>'+(alias?'<div><strong>'+escape(alias)+'</strong></div>':'')+escape(record.street)+'<p class="meta">'+escape(record.neighborhood+(record.lot?' · Lote '+record.lot:''))+'</p>'+
      (record.ownershipNote?'<p class="meta">'+escape(record.ownershipNote)+'</p>':'')+'</td>'+
    '<td>'+escape(record.land)+'</td><td>'+escape(record.assessed)+'</td>'+
    '<td><div class="actions">'+action('view-iptu',record.cif,'Ver cadastro')+action('save-iptu',record.cif,'Baixar PDF')+'</div></td></tr>';
  }).join('');
  return '<p class="meta filtered-count" role="status">'+records.length+' de '+sourceRecords.length+' cadastro(s)</p>'+
    (rows?'<div class="received-table"><table aria-label="Cadastros imobiliários fiscais"><thead><tr>'+
      '<th scope="col">CIF</th><th scope="col">Inscrição cartográfica</th><th scope="col">Matrícula cadastrada</th><th scope="col">Localização</th>'+
      '<th scope="col">Área do terreno</th><th scope="col">Valor venal</th><th scope="col">Documentos</th>'+
      '</tr></thead><tbody>'+rows+'</tbody></table></div>':emptyMessage('Nenhum cadastro encontrado.'));
}
function iptuView() {
  return '<section class="panel"><div class="toolbar"><label>Buscar por apelido, inscrição, endereço, lote ou matrícula'+
    '<input id="iptuQuery" type="search" value="'+escape(iptuQueries[view])+'"></label></div>'+
    '<div id="iptuResults">'+iptuResults()+'</div></section>';
}
function findIptuRecord(id) {
  return (state.iptuDocuments[view] ?? [])?.find(record=>record.cif===id);
}
function openIptuRecord(record) {
  if (!record) return;
  byId('iptuTitle').textContent = 'Cadastro fiscal · CIF '+record.cif;
  const fields = [
    ['iptuAliases', byId('iptuAlias')],
    ['iptuMatriculas', byId('iptuMatricula')]
  ];
  for (const [key,input] of fields) {
    input.value = state[key][record.registration] || '';
    input.readOnly = !canEdit();
  }
  const feedback = byId('iptuDetailsStatus');
  feedback.textContent = '';
  byId('iptuDetailsForm').onsubmit = async event => {
    event.preventDefault();
    const next = {...state};
    for (const [key, input] of fields) {
      const value = input.value.trim();
      if (value.length>iptuFieldLimit) {
        feedback.textContent = 'Use até '+iptuFieldLimit+' caracteres por campo.';
        return;
      }
      next[key] = {...state[key]};
      if (value) next[key][record.registration] = value;
      else delete next[key][record.registration];
    }
    if (await save(next)) {
      for (const [,input] of fields) input.value = input.value.trim();
      feedback.textContent = 'Dados salvos.';
    } else {
      feedback.textContent = 'Não foi possível salvar os dados no painel.';
    }
  };
  byId('iptuText').textContent = record.text;
  byId('iptuDownload').onclick = () => downloadIptu(record);
  byId('iptuEdit').hidden = !isAdmin();
  byId('iptuEdit').onclick = () => {
    byId('iptuDialog').close();
    openIptuEditor(view,record);
  };
  byId('iptuDialog').showModal();
}

function openIptuEditor(group,existing) {
  if (!isAdmin() || !['iptu','iptuCompany'].includes(group)) return;
  const form = byId('iptuEditorForm');
  const feedback = byId('iptuEditorStatus');
  byId('iptuEditorTitle').textContent = existing ? 'Editar cadastro fiscal' : 'Novo cadastro de IPTU';
  byId('iptuEditorFields').innerHTML =
    field('CIF','cif','text',existing?.cif,'inputmode="numeric" maxlength="30" required') +
    field('Inscrição cartográfica','registration','text',existing?.registration,'maxlength="30" required') +
    field('Endereço','street','text',existing?.street,'maxlength="200" required') +
    field('Bairro','neighborhood','text',existing?.neighborhood,'maxlength="150"') +
    field('Lote','lot','text',existing?.lot,'maxlength="60"') +
    field('Área do terreno','land','text',existing?.land,'maxlength="60"') +
    field('Valor venal','assessed','text',existing?.assessed,'maxlength="60"') +
    field('Observações','ownershipNote','text',existing?.ownershipNote,'maxlength="500"') +
    '<label>' + (existing ? 'Substituir PDF (opcional)' : 'PDF do cadastro') +
    '<input name="pdf" type="file" accept=".pdf,application/pdf" ' + (existing ? '' : 'required') + '></label>';
  feedback.textContent = '';
  form.onsubmit = async event => {
    event.preventDefault();
    if (!isAdmin() || saving || savingTask) return;
    const data = Object.fromEntries(new FormData(form));
    const {pdf,...raw} = data;
    const record = Object.fromEntries(Object.entries(raw).map(([key,value]) => [key,value.trim()]));
    if (!/^\d{1,30}$/.test(record.cif) || !/^\d{2}\.\d{2}\.\d{4}\.\d{4}\.\d{3}$/.test(record.registration) || !record.street) {
      feedback.textContent = 'Confira o CIF, o endereço e a inscrição cartográfica no padrão 00.00.0000.0000.000.';
      return;
    }
    const records = state.iptuDocuments[group] ?? [];
    if (records.some(row => row !== existing && (row.cif === record.cif || row.registration === record.registration))) {
      feedback.textContent = 'Já existe um cadastro com esse CIF ou inscrição neste grupo.';
      return;
    }
    const startRevision = revision;
    const submit = event.submitter;
    if (submit) submit.disabled = true;
    feedback.textContent = 'Salvando cadastro fiscal…';
    try {
      const file = pdf.size ? pdf : null;
      if (file && (file.size > 20971520 || await file.slice(0,5).text() !== '%PDF-')) {
        throw new Error('Envie um arquivo PDF de até 20 MB.');
      }
      if (!file && !existing) throw new Error('Anexe o PDF do cadastro.');
      if (file) {
        record.name = file.name;
        record.path = 'iptu/' + group + '/' + record.cif + '-' + await fileDigest(file) + '.pdf';
        await cloud.upload(record.path,new Blob([file],{type:'application/pdf'}),{reuse:true});
      } else {
        record.path = existing.path;
        record.name = existing.name;
      }
      record.text = !file && existing?.text ? existing.text : [record.street,record.neighborhood,record.ownershipNote].filter(Boolean).join('\n');
      if (revision !== startRevision) throw new Error('O painel mudou. Abra o cadastro novamente antes de salvar.');
      const next = {...state,iptuDocuments:{...state.iptuDocuments,[group]:existing ?
        records.map(row => row === existing ? record : row) : [...records,record]}};
      if (existing && existing.registration !== record.registration) {
        for (const key of ['iptuAliases','iptuMatriculas']) {
          const value = state[key][existing.registration];
          if (value && !state[key][record.registration]) next[key] = {...state[key],[record.registration]:value};
        }
      }
      if (!await save(next)) throw new Error(byId('notice').textContent || 'Não foi possível salvar o cadastro.');
      byId('iptuEditor').close();
      byId('notice').textContent = 'Cadastro fiscal salvo.';
    } catch (error) {
      feedback.textContent = error.message;
    } finally { if (submit) submit.disabled = false; }
  };
  byId('iptuEditor').showModal();
  form.elements.cif.focus();
}
byId('iptuEditorCancel').onclick = () => byId('iptuEditor').close();

async function downloadIptu(record) {
  if (!record) return;
  try {
    const url = URL.createObjectURL(await cloud.download(record.path));
    const link = document.createElement('a');
    link.href = url;
    link.download = record.name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url),1000);
  } catch { byId(byId('iptuDialog').open ? 'iptuDetailsStatus' : 'notice').textContent = 'Não foi possível baixar o PDF.'; }
}
function render() {
  state = updateLedger(state);
  const [title,subtitle,label] = views[view];
  byId('title').textContent = title;
  byId('subtitle').textContent = subtitle;
  byId('add').textContent = label;
  byId('add').hidden = !canEdit() || !label || view==='rentals' && rentalSection!=='properties' ||
    ['iptu','iptuCompany'].includes(view) && !isAdmin();
  byId('adminNav').hidden = !isAdmin();
  const mobile = byId('mobileView');
  if (!mobile.options.length) {
    for (const button of document.querySelectorAll('[data-view]:not([hidden])')) {
      mobile.add(new Option(button.textContent,button.dataset.view));
    }
  }
  mobile.value = view;
  byId('adminTools').hidden = !isAdmin() || view !== 'admin';
  byId('legacySetup').hidden = !isAdmin();
  document.querySelectorAll('[data-view]').forEach(button=>button.setAttribute('aria-current',String(button.dataset.view===view)));
  byId('content').innerHTML = {tasks:tasksView,agenda:agendaView,rentals:rentalsView,iptu:iptuView,iptuCompany:iptuView,solar:solarView,vehicles:vehiclesView,vehicleQueries:vehicleQueriesView,reminders:remindersView,admin:()=>adminView(adminData,adminError)}[view]();
  if (!canEdit() && view === 'solar') {
    for (const input of byId('content').querySelectorAll('#solarEntries input, [data-meter-client] input')) input.readOnly = true;
  }
  if (!canEdit() && view === 'vehicles') {
    for (const input of byId('content').querySelectorAll('[data-vehicle-paid]')) input.disabled = true;
  }
  refreshVehicleAlerts();
  if (previewUrl) {
    URL.revokeObjectURL(previewUrl);
    previewUrl = '';
  }
  if (view==='rentals' && rentalSection==='closing') byId('closingLogo').src = byId('brandLogo').src;
  if (view==='rentals' && rentalSection==='closing' && rentalPdfPreview) {
    previewUrl = closingPdfUrl(reportPeriod);
    byId('closingPdfFrame').src = previewUrl;
    byId('openPdf').href = previewUrl;
  }
}
const field = (label,name,type,value,attributes='') => '<label>'+label+'<input name="'+name+'" type="'+type+'" value="'+escape(value)+'" '+attributes+'></label>';
const options = (label,name,values,selected) => '<label>'+label+'<select name="'+name+'">'+values.map(([value,text])=>'<option value="'+value+'"'+(selected===value?' selected':'')+'>'+text+'</option>').join('')+'</select></label>';
function openEditor(type,id='',priority='normal',startRental=false) {
  if (!canEdit()) return;
  editorType = type;
  editing = state[type].find(row=>row.id===id) || null;
  const row = editing || {};
  const rental = type==='rentals', vehicle = type==='vehicles';
  byId('formTitle').textContent = vehicle?(editing?'Editar veículo':'Novo veículo'):rental?(startRental?'Alugar imóvel':editing?'Editar imóvel':'Novo imóvel'):(editing?'Editar tarefa':'Nova tarefa');
  byId('fields').innerHTML = field(vehicle?'Modelo do veículo':rental?'Nome do imóvel':'Nome da tarefa','name','text',row.name,'required maxlength="120" autofocus')+
    (vehicle ? field('Placa','plate','text',row.plate,'required maxlength="10"')+
     field('RENAVAM','renavam','text',row.renavam,'inputmode="numeric" maxlength="18"')+
     field('Em nome de quem está o veículo','owner','text',row.owner,'maxlength="120"')+
     options('UF de registro (conforme CRLV)','uf',vehicleStates,row.uf||'')+
     field('Exercício do licenciamento pago','paidYear','text',row.paidYear,'inputmode="numeric" maxlength="4" pattern="20[0-9]{2}" placeholder="Ex.: 2026"')+
     field('Exercício do CRLV já emitido','licensedYear','text',row.licensedYear,'inputmode="numeric" maxlength="4" pattern="20[0-9]{2}"')+
     field('Data cadastrada (quando não houver calendário)','due','date',row.due,'min="1900-01-01" max="9999-12-31"') :
    rental ? field('Endereço','address','text',row.address,'maxlength="240"')+field('Inquilino','tenant','text',row.tenant,'maxlength="120"')+
     field('WhatsApp com código do país','whatsapp','tel',row.whatsapp,'maxlength="24" placeholder="55 + DDD + número"')+
     '<label><span><input name="reminderAllowed" type="checkbox"'+(row.reminderAllowed?' checked':'')+'> Cliente autorizou lembretes de aluguel</span></label>'+
     field('Aluguel mensal (R$)','amount','number',row.amount,'min="0" max="999999999" step="0.01"')+
     '<label>Descrição do imóvel<textarea name="description" maxlength="3000" rows="3">'+escape(row.description)+'</textarea></label>'+
     field('Dia do vencimento mensal do aluguel','due','number',row.due,'min="1" max="31" step="1"')+
     options('Ocupação','status',[['occupied','Alugado'],['available','Disponível']],(startRental?'occupied':row.status)||'occupied') :
     options('Prioridade','priority',taskPriorities,row.priority||priority)+
     field('Data','date','date',row.date??(view==='agenda'?selectedDay:''),'min="1900-01-01" max="9999-12-31"')+field('Hora','time','time',row.time))+
     '<label>Observações<textarea name="notes" maxlength="1000">'+escape(row.notes)+'</textarea></label>'+
     (editing?'<button type="button" id="delete">Excluir '+(vehicle?'veículo':rental?'imóvel':'tarefa')+'</button>':'')+'<p id="formError" role="status" class="small"></p>';
  byId('editor').showModal();
  byId('form').elements.name.focus();
  if (editing) byId('delete').onclick = async () => {
    const previous = editing;
    if (type === 'vehicles') {
      if (await deleteVehicle(previous.id)) byId('editor').close();
      return;
    }
    if (!confirm('Excluir “'+previous.name+'”?')) return;
    const saved = type === 'tasks' ? await changeTask(previous,previous,true,byId('formError')) :
      await save({...state,[type]:state[type].filter(item=>item.id!==previous.id)});
    if (saved) byId('editor').close();
  };
}
byId('form').onsubmit = async event => {
  event.preventDefault();
  const data = Object.fromEntries(new FormData(event.currentTarget));
  data.name = data.name.trim();
  if (!data.name) { byId('formError').textContent = 'Informe um nome.'; return; }
  if (data.time && !data.date) { byId('formError').textContent = 'Informe a data para usar um horário.'; return; }
  const id = editing?.id || (globalThis.crypto?.randomUUID?.() || Date.now()+'-'+Math.random().toString(36).slice(2));
  if (editorType==='tasks') data.done = editing?.done ?? false;
  else if (editorType==='vehicles') {
    data.owner = data.owner.trim();
    data.plate = vehiclePlate(data.plate);
    data.renavam = vehicleRenavam(data.renavam);
    if (!/^[A-Z]{3}\d[A-Z0-9]\d{2}$/.test(data.plate) ||
        (data.renavam && !/^\d{11}$/.test(data.renavam)) || (data.due && !validPaymentDate(data.due))) {
      byId('formError').textContent = 'Confira a placa, o RENAVAM e a data de vencimento.';
      return;
    }
    if (state.vehicles.some(row=>row.id!==id&&(row.plate===data.plate||(data.renavam&&row.renavam===data.renavam)))) {
      byId('formError').textContent = 'Já existe um veículo com esta placa ou RENAVAM.';
      return;
    }
  } else {
    data.amount = data.amount === '' ? '' : Number(data.amount).toFixed(2);
    data.due = data.due === '' ? '' : String(Number(data.due));
    data.paid = editing?.paid ?? '';
    const phone = data.whatsapp.replace(/[^0-9]/g,'');
    if (phone && !validPhone(phone)) { byId('formError').textContent = 'Confira o número com código do país e DDD.'; return; }
    const changed = editing && (editing.tenant !== data.tenant || (editing.whatsapp ?? '') !== phone);
    data.whatsapp = phone;
    data.reminderAllowed = data.reminderAllowed === 'on' && Boolean(phone) && (!changed || confirm('O cliente deste número autorizou os lembretes?'));
  }
  const row = {...data,id};
  const items = editing ? state[editorType].map(item=>item.id===id?row:item) : [...state[editorType],row];
  const saved = editorType === 'tasks' ? await changeTask(row,editing,false,byId('formError')) :
    await save({...state,[editorType]:items});
  if (!saved) {
    if (!byId('formError').textContent) byId('formError').textContent = 'Não foi possível salvar no painel.';
    return;
  }
  if (view==='agenda' && row.date) {
    selectedDay = row.date;
    month = new Date(row.date+'T12:00:00');
    render();
  }
  byId('editor').close();
};

async function deleteVehicle(id) {
  if (!canEdit() || saving || savingTask) return false;
  const vehicle = state.vehicles.find(row => row.id === id);
  if (!vehicle || !confirm('Excluir o veículo “'+vehicle.name+'” ('+vehicle.plate+') e seu histórico de exercícios?')) return false;
  return save({...state,vehicles:state.vehicles.filter(row => row.id !== id)});
}
byId('cancel').onclick = () => byId('editor').close();
byId('add').onclick = () => {
  if (['iptu','iptuCompany'].includes(view)) openIptuEditor(view);
  else openEditor(view==='vehicles'?'vehicles':view==='rentals'?'rentals':'tasks');
};
byId('vehicleAlerts').onclick = async event => {
  if (event.target.id!=='openVehicleAlerts' || (view==='solar'&&!await preserveSolarDraft())) return;
  view='vehicles';
  render();
  byId('title').setAttribute('tabindex','-1');
  byId('title').focus();
};
async function navigateTo(next) {
  if (next && next!==view && (view!=='solar'||await preserveSolarDraft())) {
    if (next === 'admin') {
      if (!isAdmin()) return;
      view = next;
      render();
      await refreshAdministration();
      return;
    }
    if (next === 'reminders' && !saving) {
      const run = isAdmin() ? cloud.loadReminderRun(reminderDay()).catch(() => null) : Promise.resolve(null);
      try {
        const latest = await cloud.load();
        if (!saving && latest.revision > revision) { state = updateLedger(validate(latest.state)); revision = latest.revision; }
      } catch (error) { byId('notice').textContent = error.message; }
      reminderRun = await run;
    }
    view=next;render();
  }
}
document.querySelector('nav').onclick = event => navigateTo(event.target.dataset.view);
byId('mobileView').onchange = async event => {
  await navigateTo(event.target.value);
  event.target.value = view;
};
byId('content').onclick = async event => {
  const button = event.target.closest('[data-action]');
  if (!button) return;
  const {action:kind,id} = button.dataset;
  if (!canEdit() && writeActions.has(kind)) return;
  if (kind === 'reset-reminder-message') {
    if (canEdit()) {
      reminderDrafts.delete(id);
      render();
    }
    return;
  }
  if (kind === 'reload-admin') { if (isAdmin()) await refreshAdministration(); return; }
  if (kind === 'open-reminder' || kind === 'mark-reminder') {
    if (saving) return;
    if (kind === 'open-reminder') {
      const recipient = reminderOptions().find(item => item.key === id && item.ready && !item.sent)?.rental;
      if (!recipient) return;
      const draft = reminderDrafts.get(id)?.trim();
      if (draft === '') { byId('notice').textContent = 'Escreva uma mensagem antes de abrir o WhatsApp.'; return; }
      const tab = window.open('about:blank','_blank');
      if (!tab) { byId('notice').textContent = 'Autorize a abertura de uma nova aba para continuar.'; return; }
      tab.opener = null;
      try {
        const latest = await cloud.load();
        if (saving) throw new Error('Aguarde a gravação atual.');
        if (latest.revision > revision) { state = updateLedger({...validate(latest.state),tasks:state.tasks}); revision = latest.revision; render(); }
        const row = reminderOptions().find(item => item.key === id && item.ready && !item.sent);
        if (!row) throw new Error('O lembrete deixou de estar disponível.');
        if (row.rental.whatsapp !== recipient.whatsapp || row.rental.tenant !== recipient.tenant) {
          reminderDrafts.delete(id);
          render();
          throw new Error('O destinatário mudou. Revise a mensagem e tente novamente.');
        }
        tab.location.replace('https://wa.me/' + row.rental.whatsapp + '?text=' + encodeURIComponent(draft ?? row.text));
      } catch (error) { tab.close(); byId('notice').textContent = error.message; }
      return;
    }
    const row = reminderOptions().find(item => item.key === id && item.ready && !item.sent);
    if (!row) { render(); return; }
    if (confirm('Você já enviou este lembrete pelo WhatsApp?')) await save({...state,reminderLog:{...state.reminderLog,[id]:new Date().toISOString()}});
    return;
  }
  switch(kind) {
    case 'day': selectedDay=id;render();break;
    case 'month': month=new Date(month.getFullYear(),month.getMonth()+Number(id),1);selectedDay=dayKey(month);render();break;
    case 'today': month=new Date();selectedDay=dayKey(month);render();break;
    case 'add-task': openEditor('tasks','',id);break;
    case 'edit-task': openEditor('tasks',id);break;
    case 'edit-vehicle': openEditor('vehicles',id);break;
    case 'delete-vehicle': await deleteVehicle(id);break;
    case 'property-sheet': openPropertySheet(id);break;
    case 'occupy-rental': openEditor('rentals',id,'normal',true);break;
    case 'edit-rental': openEditor('rentals',id);break;
    case 'toggle': {
      const previous = state.tasks.find(task => task.id === id);
      if (previous) await changeTask({...previous,done:!previous.done},previous);
      break;
    }
    case 'rent-section':
      if (rentalSection===id) break;
      rentalSection=id;
      render();
      byId('content').querySelector('[data-action="rent-section"][data-id="'+id+'"]').focus();
      break;
    case 'rent-filter': rentalFilter=id;rentalQuery='';render();byId('rentalQuery').focus();break;
    case 'view-closing-pdf':
      rentalPdfPreview = !rentalPdfPreview;
      render();
      byId('closing').querySelector('[data-action="view-closing-pdf"]').focus();
      break;
    case 'print-rental-section':
      document.body.dataset.rentPrint = id;
      try {window.print();} finally {delete document.body.dataset.rentPrint;}
      break;
    case 'view-iptu': openIptuRecord(findIptuRecord(id));break;
    case 'save-iptu': downloadIptu(findIptuRecord(id));break;
    case 'download-closing': downloadClosingPdf();break;
    case 'download-closing-xlsx': downloadClosingSpreadsheet();break;
    case 'download-receipts-xlsx': downloadReceiptsSpreadsheet();break;
    case 'clear-vehicle-query': vehicleFilters = {...defaultVehicleFilters};render();byId('vehicleQueryForm').elements.uf.focus();break;
    case 'print-solar': await printSolarComparison();break;
    case 'print-solar-client': printSolarClient(id);break;
    case 'print-solar-meter': printSolarMeter(button.closest('form'),id);break;
    case 'switch-solar-mode':
      if (await preserveSolarDraft()) {solarMode=solarMode==='meter'?'monthly':'meter';render();}
      break;
    case 'print': document.body.classList.remove('printing-receipt');window.print();break;
    case 'receipt-current': printReceipt(currentPeriod(),id);break;
    case 'pay': openPayment(currentPeriod(),id);break;
    case 'rent-origin-pay': openPayment(...id.split('/'));break;
    case 'rent-origin-receipt': printReceipt(...id.split('/'));break;
  }
};
function printReceipt(period,id) {
  const row = state.ledger[period]?.find(entry=>entry.id===id);
  if (!receiptReady(row)) return;
  const displayPeriod = period.split('-').reverse().join('/');
  const receipt = byId('receipt');
  receipt.innerHTML = '<div class="receipt-header"><img id="receiptLogo" alt="Logo GM Liber">'+
    '<div><h1>Recibo de aluguel</h1><p>GM Liber Ltda Imobiliária</p>'+(state.companyTaxId?'<p>CNPJ '+escape(state.companyTaxId)+'</p>':'')+'</div></div>'+
    '<dl class="receipt-details"><dt>Imóvel</dt><dd>'+escape(row.name)+'</dd>'+
    (row.tenant?'<dt>Inquilino</dt><dd>'+escape(row.tenant)+'</dd>':'')+
    '<dt>Competência</dt><dd>'+displayPeriod+'</dd>'+
    '<dt>Data do pagamento</dt><dd>'+dateLabel(row.paymentDate)+'</dd>'+
    '<dt>Valor recebido</dt><dd><strong>'+money(row.paymentAmount)+'</strong></dd></dl>'+
    '<p>Recebemos o valor acima referente ao aluguel do imóvel e da competência indicados.</p>'+
    '<p class="receipt-signature">Assinatura do responsável</p>';
  byId('receiptLogo').src = byId('brandLogo').src;
  document.body.classList.add('printing-receipt');
  try {
    window.print();
  } finally {
    document.body.classList.remove('printing-receipt');
  }
}
let paymentTarget = null;
function openPayment(period,id) {
  if (!canEdit()) return;
  const row = updateLedger(state).ledger[period]?.find(entry=>entry.id===id);
  if (!row) return;
  paymentTarget = {period,id};
  const form = byId('paymentForm');
  form.elements.amount.value = row.paymentAmount || (Number(row.amount)>0?row.amount:'');
  form.elements.date.value = row.paymentDate || (row.received?'':dayKey());
  form.elements.date.max = dayKey();
  form.elements.paymentNote.value = row.paymentNote || '';
  byId('paymentTitle').textContent = row.received?'Editar pagamento':'Registrar pagamento';
  byId('paymentContext').textContent = row.name+' · Competência '+period.split('-').reverse().join('/');
  byId('paymentError').textContent = '';
  byId('undoPayment').hidden = !row.received;
  byId('paymentEditor').showModal();
  form.elements.amount.focus();
}
async function savePayment(paymentAmount,paymentDate,received,paymentNote='') {
  const {period,id} = paymentTarget;
  const current = updateLedger(state);
  const entries = current.ledger[period];
  if (!entries?.some(row=>row.id===id)) return false;
  const ledger = {...current.ledger,[period]:entries.map(row=>row.id===id?
    {...row,received,paymentAmount,paymentDate,paymentNote}:row)};
  return await save({...current,ledger});
}
byId('paymentForm').onsubmit = async event => {
  event.preventDefault();
  const {amount,date,paymentNote} = event.currentTarget.elements;
  const value = Number(amount.value).toFixed(2);
  if (!validPaymentAmount(value) || !validPaymentDate(date.value) || date.value>dayKey()) {
    byId('paymentError').textContent = 'Informe um valor válido e a data em que recebeu o pagamento.';
    return;
  }
  if (await savePayment(value,date.value,true,paymentNote.value.trim())) byId('paymentEditor').close();
  else byId('paymentError').textContent = 'Não foi possível salvar a baixa.';
};
byId('cancelPayment').onclick = () => byId('paymentEditor').close();
byId('undoPayment').onclick = async () => {
  if (!confirm('Remover o registro deste pagamento?')) return;
  if (await savePayment('','',false)) byId('paymentEditor').close();
  else byId('paymentError').textContent = 'Não foi possível remover a baixa.';
};
byId('content').oninput = event => {
  const reminder = event.target.dataset.reminderMessage;
  if (reminder && canEdit()) {
    reminderDrafts.set(reminder,event.target.value);
    return;
  }
  const meterForm = event.target.form;
  if (meterForm?.dataset.meterClient) {
    meterForm.querySelector('[data-meter-summary]').innerHTML = meterSummary(readMeterForm(meterForm));
    meterForm.querySelector('[data-meter-feedback]').textContent = '';
    return;
  }
  const solarClientId = event.target.dataset?.solarKwh;
  if (solarClientId) {
    updateSolarEntryTotal(event.target.form,solarClientId);
    return;
  }
  if (event.target.id==='iptuQuery') {
    iptuQueries[view] = event.target.value;
    byId('iptuResults').innerHTML = iptuResults();
    return;
  }
  if (event.target.id==='rentalQuery') {
    rentalQuery=event.target.value;
    const payments = new Map((state.ledger[currentPeriod()]||[]).filter(row=>row.received).map(row=>[row.id,row]));
    byId('rentalDashboardResults').innerHTML = rentalDashboardResults(new Date(),payments);
    return;
  }
};
byId('content').onsubmit = async event => {
  const form = event.target;
  if (form.dataset.adminForm) {
    event.preventDefault();
    if (!isAdmin()) return;
    const button = event.submitter;
    button.disabled = true;
    try {
      const message = await saveAdminForm(cloud,form,button);
      if (!message) return;
      await refreshAdministration();
      byId('notice').textContent = message;
    } catch(error) { byId('notice').textContent = error.message; }
    finally { button.disabled = false; }
    return;
  }
  if (form.id==='vehicleQueryForm') {
    event.preventDefault();
    const filters = Object.fromEntries(new FormData(form));
    if (filters.from&&filters.to&&filters.from>filters.to) {
      byId('vehicleQueryError').textContent = 'A data inicial deve ser anterior ou igual à final.';
      return;
    }
    vehicleFilters = filters;
    render();
    byId('vehicleQueryForm').elements.uf.focus();
    return;
  }
  if (form.dataset?.meterClient) {
    event.preventDefault();
    await saveSolarMeter(form);
    return;
  }
  if (form.id!=='solarEntries' && form.id!=='solarClient') return;
  event.preventDefault();
  const data = new FormData(form);
  const solar = state.solar;
  if (form.id==='solarEntries') {
    await saveSolarEntries(data);
    return;
  }
  const name = data.get('clientName').trim();
  if (!name || solar.clients.some(client=>normalizeSearch(client.name)===normalizeSearch(name))) {
    byId('solarFeedback').textContent = 'Informe um nome de cliente que ainda não esteja cadastrado.';
    return;
  }
  const id = globalThis.crypto?.randomUUID?.() ?? Date.now()+'-'+Math.random().toString(36).slice(2);
  if (await preserveSolarDraft() && await save({...state,solar:{...solar,clients:[...solar.clients,{id,name}]}})) {
    byId('solarFeedback').textContent = 'Cliente cadastrado.';
  }
};
function updateSolarEntryTotal(form,id) {
  const total = [previousSolarPeriod(solarPeriod),solarPeriod].reduce((sum,period)=>{
    const input = form.elements.namedItem('kwh-'+period+'-'+id);
    const kwh = input.validity.valid && validSolarNumber(input.value,3)?input.value:'';
    const entry = {kwh};
    byId('solarCharge-'+period+'-'+id).textContent = solarMonthCharge(entry);
    return sum+solarMilliKwh(entry);
  },0);
  byId('solarTotal-'+id).textContent = solarTotalLabel(total);
}
function readSolarEntry(data,period,id,previous) {
  const suffix = '-'+period+'-'+id;
  const kwh = data.get('kwh'+suffix);
  const amount = previous?.kwh===kwh ? previous.amount :
    kwh && validSolarNumber(kwh,3) ? (solarChargeCents(solarMilliKwh({kwh}))/100).toFixed(2) : '';
  return {id,kwh,amount,startDate:data.get('startDate'+suffix),endDate:data.get('endDate'+suffix)};
}
function validSolarEntry(row,period) {
  return validSolarNumber(row.kwh,3) && validSolarNumber(row.amount,2) && validSolarDates(row,period);
}
function hasSolarEntry(row) {
  return !!(row.kwh || row.amount || row.startDate || row.endDate);
}
async function saveSolarEntries(data) {
  const {solar} = state;
  const months = {...solar.months};
  for (const period of [previousSolarPeriod(solarPeriod),solarPeriod]) {
    const previous = new Map((solar.months[period]||[]).map(row=>[row.id,row]));
    const rows = solar.clients.map(({id})=>readSolarEntry(data,period,id,previous.get(id)));
    const invalid = rows.find(row=>!validSolarEntry(row,period));
    if (invalid) {
      const name = solar.clients.find(client=>client.id===invalid.id).name;
      byId('solarFeedback').textContent = 'Confira os dados de '+name+' em '+monthName(period)+
        '. O fim do uso deve ser no mesmo dia ou depois do início.';
      return false;
    }
    months[period] = rows.filter(hasSolarEntry);
  }
  if (!await save({...state,solar:{...solar,months}})) return false;
  byId('solarFeedback').textContent = 'Lançamentos dos dois meses salvos.';
  return true;
}
function solarDraftChanged(form) {
  return Array.from(form.elements).some(input=>['number','date','text'].includes(input.type) && input.value!==input.defaultValue);
}
async function preserveSolarDraft() {
  if (!canEdit()) return true;
  const forms = solarMode==='monthly'?[byId('solarEntries')]:
    Array.from(byId('content').querySelectorAll('[data-meter-client]'));
  return !forms.some(solarDraftChanged) ||
    confirm('Há lançamentos sem salvar. Deseja continuar e descartar essas alterações?');
}
function printSolarClient(id) {
  const client = state.solar.clients.find(row=>row.id===id);
  if (!client) return;
  const form = byId('solarEntries');
  const periods = [previousSolarPeriod(solarPeriod),solarPeriod];
  const data = new FormData(form);
  const entries = [];
  for (const period of periods) {
    for (const field of ['kwh','startDate','endDate']) {
      if (!form.elements.namedItem(field+'-'+period+'-'+id).reportValidity()) return;
    }
    const entry = readSolarEntry(data,period,id);
    if (!validSolarEntry(entry,period)) {
      byId('solarFeedback').textContent = 'Confira as datas e o consumo de '+client.name+' em '+monthName(period)+'.';
      return;
    }
    entries.push(hasSolarEntry(entry)?entry:undefined);
  }
  byId('solarFeedback').textContent = '';
  printSolarDocument(solarComparisonView(solarPeriod,solarComparisonRow(client,...entries)));
}
function printSolarDocument(html) {
  const target = byId('solarIndividualPrint');
  target.innerHTML = html;
  document.body.classList.add('printing-solar-client');
  try {
    window.print();
  } finally {
    document.body.classList.remove('printing-solar-client');
    target.innerHTML = '';
  }
}
function parseMeterNumber(value,decimals) {
  const text = value.trim();
  const pattern = new RegExp('^(?:[0-9]+|[0-9]{1,3}(?:[.][0-9]{3})+)(?:,[0-9]{1,'+decimals+'})?$');
  return text==='' || pattern.test(text) ? text.replace(/[.]/g,'').replace(',','.') : null;
}
function readMeterForm(form) {
  const {startDate,endDate,startReading,endReading,lighting} = form.elements;
  return {id:form.dataset.meterClient,startDate:startDate.value,endDate:endDate.value,
    startReading:parseMeterNumber(startReading.value,3),endReading:parseMeterNumber(endReading.value,3),
    lighting:parseMeterNumber(lighting.value,2)};
}
function checkSolarMeter(form) {
  if (!form.reportValidity()) return;
  const entry = readMeterForm(form);
  const feedback = form.querySelector('[data-meter-feedback]');
  if (!validMeterEntry(entry,solarPeriod)) {
    feedback.textContent = 'Confira as datas e os números. A leitura atual deve ser igual ou maior que a anterior e a data final deve estar no mês de referência. Use vírgula para decimais.';
    return;
  }
  feedback.textContent = '';
  return entry;
}
async function saveSolarMeter(form) {
  const entry = checkSolarMeter(form);
  if (!entry) return;
  const {solar} = state;
  const rows = (solar.meterPeriods[solarPeriod]||[]).filter(row=>row.id!==entry.id);
  const meterPeriods = {...solar.meterPeriods,[solarPeriod]:[...rows,entry]};
  const feedback = form.querySelector('[data-meter-feedback]');
  if (await save({...state,solar:{...solar,meterPeriods}},false,false)) {
    for (const input of form.querySelectorAll('input')) input.defaultValue = input.value;
    feedback.textContent = 'Leitura salva.';
  } else {
    feedback.textContent = 'Não foi possível salvar a leitura no painel.';
  }
}
function printSolarMeter(form,id) {
  const client = state.solar.clients.find(row=>row.id===id);
  const entry = client && form && checkSolarMeter(form);
  if (!entry) return;
  printSolarDocument('<section class="solar-comparison"><h2>Energia solar</h2><p><strong>'+
    escape(client.name)+'</strong> · '+escape(monthName(solarPeriod))+'</p><p>Tarifa: '+
    money(solarRateCents/100)+' por kWh</p>'+meterTable(entry)+'</section>');
}
async function printSolarComparison() {
  const form = byId('solarEntries');
  if (solarDraftChanged(form) && (!form.reportValidity() || !await saveSolarEntries(new FormData(form)))) return;
  window.print();
}
byId('content').onchange = async event => {
  const checkbox = event.target;
  if (checkbox.dataset?.reportFilter) {
    if (checkbox.name==='rentalFilter') rentalFilter = checkbox.value;
    else receiptFilter = checkbox.value;
    render();
    byId('content').querySelector('[data-report-filter][name="'+checkbox.name+'"]').focus();
    return;
  }
  const vehicleId = checkbox.dataset?.vehiclePaid;
  if (vehicleId) {
    const year = dayKey().slice(0,4);
    const vehicle = state.vehicles.find(row=>row.id===vehicleId);
    if (!vehicle) return;
    const paidYear = checkbox.checked?year:vehicle.paidYear===year?'':vehicle.paidYear;
    const vehicles = state.vehicles.map(row=>row.id===vehicleId?{...row,paidYear}:row);
    if (await save({...state,vehicles})) byId(checkbox.id).focus();
    else checkbox.checked = vehicle.paidYear===year;
    return;
  }
  if (event.target.id==='solarPeriod') {
    if (!validSolarPeriod(event.target.value) || event.target.value<'1900-01' || !await preserveSolarDraft()) {
      event.target.value = solarPeriod;
      return;
    }
    solarPeriod = event.target.value;
    render();
    byId('solarPeriod').focus();
    return;
  }
  if (event.target.id==='reportPeriod') {
    reportPeriod = event.target.value;
    render();
    byId('reportPeriod').focus();
  }
};
byId('export').onclick = async () => {
  if (!isAdmin()) return;
  const snapshot = state;
  let propertyFiles;
  try {
    propertyFiles = await propertyFilesForBackup(snapshot);
  } catch {
    byId('notice').textContent = 'Não foi possível incluir os anexos no backup.';
    return;
  }
  const iptuFiles = {};
  byId('notice').textContent = 'Preparando o backup…';
  try {
    for (const [group,records] of Object.entries(snapshot.iptuDocuments)) {
      iptuFiles[group] = [];
      for (const {path,...record} of records) iptuFiles[group].push({...record,pdf:await encodePropertyFile(await cloud.download(path))});
    }
  } catch { byId('notice').textContent = 'Não foi possível incluir os PDFs de IPTU.'; return; }
  const url = URL.createObjectURL(new Blob([JSON.stringify({...snapshot,propertyAttachments:{},iptuDocuments:{},propertyFiles,iptuFiles},null,2)],{type:'application/json'}));
  byId('notice').textContent = '';
  const link = document.createElement('a');
  link.href=url;
  link.download='Minha_Gestao_Backup_'+dayKey()+'.json';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
};
byId('import').onclick = () => { if (isAdmin()) byId('backup').click(); };
byId('backup').onchange = event => recoverFile(event,'json');
const propertyMime = {
  contract:['application/pdf'],
  photos:['image/jpeg','image/png','image/webp']
};
const propertyKey = () => globalThis.crypto?.randomUUID?.() || Date.now()+'-'+Math.random().toString(36).slice(2);

function readPropertyFiles(key) {
  const records = state.propertyAttachments[key] ?? [];
  return Promise.all(records.map(async record => ({...record, blob:await cloud.download(record.path)})));
}

async function uploadPropertyFiles(key, files) {
  const records = [];
  for (const {id, kind, name, blob} of files) {
    const path = 'imoveis/' + key + '/' + id;
    await cloud.upload(path, blob);
    records.push({id,kind,name,path});
  }
  return records;
}

let displayedProperty = '';
let displayedSection = 'info';
let propertyRenderVersion = 0;
let propertyUrls = [];
function clearPropertyUrls() {
  propertyUrls.forEach(url=>URL.revokeObjectURL(url));
  propertyUrls = [];
}
function openPropertySheet(id) {
  const rental = state.rentals.find(row=>row.id===id);
  if (!rental) return;
  displayedProperty = id;
  displayedSection = 'info';
  byId('propertyTitle').textContent = rental.name;
  byId('propertySheet').showModal();
  showPropertySection();
}
async function showPropertySection() {
  const version = ++propertyRenderVersion;
  clearPropertyUrls();
  const rental = state.rentals.find(row=>row.id===displayedProperty);
  if (!rental) return;
  byId('propertyTabs').querySelectorAll('button').forEach(button=>
    button.setAttribute('aria-pressed',String(button.dataset.section===displayedSection)));
  const panel = byId('propertySheetContent');
  if (displayedSection==='info') {
    const now = new Date();
    const due = rental.due ? dayKey(new Date(now.getFullYear(),now.getMonth(),
      Math.min(Number(rental.due),new Date(now.getFullYear(),now.getMonth()+1,0).getDate()))) : '';
    const line = (key,value) => '<dt>'+key+'</dt><dd>'+escape(value||'A informar')+'</dd>';
    panel.innerHTML = '<dl class="property-data">'+line('Endereço',rental.address)+line('Inquilino',rental.tenant)+
      line('Aluguel mensal',rental.amount===''?'':money(rental.amount))+
      line('Vencimento mensal',rental.due?'Dia '+rental.due:'')+
      line('Vencimento neste mês',due?dateLabel(due):'')+
      line('Ocupação',rental.status==='occupied'?'Alugado':'Disponível')+'</dl>'+
      '<h3>Descrição do imóvel</h3><p class="meta">'+escape(rental.description||'A informar')+'</p>'+
      (rental.notes?'<h3>Observações</h3><p class="meta">'+escape(rental.notes)+'</p>':'')+
      '<button type="button" id="editFromProperty">Editar dados e vencimento</button>';
    return;
  }
  const kind = displayedSection;
  panel.textContent = 'Carregando anexos…';
  try {
    const files = (await readPropertyFiles(state.propertyFileScope+'/'+rental.id)).filter(file=>file.kind===kind);
    if (version!==propertyRenderVersion) return;
    const items = files.map(file=>{
      const url = URL.createObjectURL(file.blob);
      propertyUrls.push(url);
      return '<li>'+(kind==='photos'?'<img src="'+url+'" alt="'+escape(file.name)+'">':'')+
        '<a href="'+url+'" download="'+escape(file.name)+'">'+escape(file.name)+'</a>'+
        '<button type="button" data-remove-property-file="'+file.id+'">Remover</button></li>';
    }).join('');
    panel.innerHTML = '<form id="propertyUpload"><label>'+(kind==='contract'?'Anexar contrato em PDF':'Adicionar fotos da vistoria')+
      '<input type="file" name="files" accept="'+propertyMime[kind].join(',')+'" multiple required></label>'+
      '<button type="submit" class="primary">Salvar anexos</button></form>'+
      (items?'<ul class="property-files">'+items+'</ul>':'<p class="meta">Nenhum anexo nesta seção.</p>')+
      '<p id="propertyFileFeedback" class="meta" role="status"></p>';
  } catch {
    if (version===propertyRenderVersion) panel.textContent = 'Não foi possível carregar os anexos.';
  }
}
byId('propertyTabs').onclick = event => {
  const section = event.target.dataset.section;
  if (section) {displayedSection=section;showPropertySection();}
};
byId('propertyClose').onclick = () => byId('propertySheet').close();
byId('propertySheet').onclose = () => {
  ++propertyRenderVersion;
  clearPropertyUrls();
};
byId('propertySheetContent').onclick = async event => {
  if (event.target.id==='editFromProperty') {
    byId('propertySheet').close();
    openEditor('rentals',displayedProperty);
    return;
  }
  const id = event.target.dataset.removePropertyFile;
  if (!isAdmin() || !id || !confirm('Remover este anexo do imóvel?')) return;
  const version = propertyRenderVersion;
  try {
    const key = state.propertyFileScope+'/'+displayedProperty;
    const files = state.propertyAttachments[key] ?? [];
    const file = files.find(item => item.id === id);
    if (!file || !await save({...state,propertyAttachments:{...state.propertyAttachments,[key]:files.filter(item=>item.id!==id)}},false,false)) return;
    await cloud.remove(file.path).catch(() => {});
    if (version===propertyRenderVersion) showPropertySection();
  } catch {
    if (version===propertyRenderVersion) byId('propertyFileFeedback').textContent = 'Não foi possível remover o anexo.';
  }
};
byId('propertySheetContent').onsubmit = async event => {
  if (event.target.id!=='propertyUpload') return;
  event.preventDefault();
  if (!canEdit()) return;
  const kind = displayedSection;
  const files = [...event.target.elements.files.files];
  const feedback = byId('propertyFileFeedback');
  if (files.some(file=>!propertyMime[kind].includes(file.type)||!file.size)) {
    feedback.textContent = kind==='contract'?'Selecione arquivos PDF.':'Selecione fotos JPG, PNG ou WebP.';
    return;
  }
  const version = propertyRenderVersion;
  const key = state.propertyFileScope+'/'+displayedProperty;
  const button = event.submitter;
  if (button) button.disabled = true;
  try {
    const uploaded = await uploadPropertyFiles(key,files.map(blob=>({id:propertyKey(),kind,name:blob.name,blob})));
    const previous = state.propertyAttachments[key] ?? [];
    if (!await save({...state,propertyHasFiles:true,propertyAttachments:{...state.propertyAttachments,[key]:[...previous,...uploaded]}},false,false)) return;
    if (version===propertyRenderVersion) showPropertySection();
  } catch {
    feedback.textContent = 'Não foi possível guardar os anexos. Confira o tamanho dos arquivos e a conexão.';
  } finally {
    if (button) button.disabled = false;
  }
};
function encodePropertyFile(blob) {
  return new Promise((resolve,reject)=>{
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(',')[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
async function propertyFilesForBackup(snapshot) {
  // Older browsers or restrictive file modes may disable IndexedDB.
  if (!snapshot.propertyHasFiles) return [];
  const result = [];
  for (const rental of snapshot.rentals) {
    const records = snapshot.propertyAttachments[snapshot.propertyFileScope+'/'+rental.id] ?? [];
    const files = await Promise.all(records.map(async record => ({...record,blob:await cloud.download(record.path)})));
    for (const {kind,name,blob} of files) {
      result.push({rentalId:rental.id,kind,name,mime:blob.type,data:await encodePropertyFile(blob)});
    }
  }
  return result;
}

function decodeFile(base64, mime) {
  return new Blob([Uint8Array.from(atob(base64), char => char.charCodeAt(0))], {type:mime});
}

async function preparePropertyFiles(next, files) {
  if (!Array.isArray(files)) throw new Error('Anexos inválidos.');
  const ids = new Set(next.rentals.map(row => row.id));
  const prepared = [];
  const staged = new Set();
  const checksums = new Map();
  for (const file of files) {
    if (!ids.has(file.rentalId) || !Object.hasOwn(propertyMime,file.kind) ||
        !propertyMime[file.kind].includes(file.mime) || typeof file.name !== 'string' ||
        typeof file.data !== 'string') throw new Error('Anexo inválido.');
    const key = next.propertyFileScope + '/' + file.rentalId;
    const blob = decodeFile(file.data,file.mime);
    if (!blob.size || blob.size > 20971520) throw new Error('Anexo vazio ou acima de 20 MB.');
    const digest = await fileDigest(blob);
    const path = 'imoveis/' + key + '/' + digest + '-' + file.kind;
    const existing = next.propertyAttachments[key] ?? [];
    const candidates = existing.filter(item => item.kind === file.kind && item.name === file.name);
    let duplicate = staged.has(path) || existing.some(item => item.path === path);
    for (const candidate of candidates) {
      if (duplicate) break;
      if (!checksums.has(candidate.path)) checksums.set(candidate.path,await fileDigest(await cloud.download(candidate.path)));
      duplicate = checksums.get(candidate.path) === digest;
    }
    if (duplicate) continue;
    staged.add(path);
    prepared.push({key,blob,record:{id:digest+'-'+file.kind,kind:file.kind,name:file.name,path}});
  }
  return prepared;
}

async function fileDigest(blob) {
  const digest = await crypto.subtle.digest('SHA-256',await blob.arrayBuffer());
  return Array.from(new Uint8Array(digest),byte => byte.toString(16).padStart(2,'0')).join('');
}

async function restoreIptu(next, datasets) {
  const prepared = {};
  for (const group of ['iptu','iptuCompany']) {
    if (!Array.isArray(datasets[group])) throw new Error('Cadastro de IPTU inválido.');
    prepared[group] = [];
    const seen = new Set();
    for (const item of datasets[group]) {
      const record = cleanFields({ownershipNote:'',...item},['cif','registration','street','neighborhood','lot','land','assessed','ownershipNote','text','name']);
      if (!/^\d+$/.test(record.cif) || seen.has(record.cif) ||
          typeof item.pdf !== 'string' || !item.pdf.startsWith('JVBER')) throw new Error('PDF de IPTU inválido.');
      seen.add(record.cif);
      prepared[group].push({...record,pdf:item.pdf});
    }
  }
  const total = Object.values(prepared).reduce((count,records) => count + records.length,0);
  let completed = 0;
  for (const [group, records] of Object.entries(prepared)) {
    next.iptuDocuments[group] = [...(next.iptuDocuments[group] ?? [])];
    for (const {pdf,...record} of records) {
      byId('notice').textContent = 'Enviando PDF ' + (completed + 1) + ' de ' + total + '…';
      const blob = decodeFile(pdf,'application/pdf');
      const fingerprint = await fileDigest(blob);
      const path = 'iptu/' + group + '/' + record.cif + '-' + fingerprint + '.pdf';
      await cloud.upload(path,blob,{reuse:true});
      next.iptuDocuments[group].push({...record,path});
      completed++;
    }
  }
}

function legacyHtmlData(html, name) {
  // Interpret the exported constants as JSON. The selected HTML is never executed.
  const prefix = 'const ' + name + ' = ';
  const normalized = html.replaceAll('\r\n','\n');
  const start = normalized.indexOf('\n'+prefix);
  if (start < 0) throw new Error('O HTML não tem os dados esperados.');
  const body = start + prefix.length + 1;
  const end = name === 'importedRentals' ? normalized.indexOf('\n];',body) + 2 : normalized.indexOf('\n',body) - 1;
  if (end <= body || normalized[end] !== ';') throw new Error('O HTML não tem os dados esperados.');
  const value = normalized.slice(body,end);
  return value.startsWith('JSON.parse(') ? JSON.parse(JSON.parse(value.slice(11,-1))) : JSON.parse(value);
}

byId('importLegacy').onclick = () => { if (isAdmin()) byId('legacyFile').click(); };
byId('legacyFile').onchange = event => recoverFile(event,'html');

async function recoverFile(event,origin) {
  const file = event.target.files[0];
  event.target.value='';
  if (!file || saving || savingTask || !isAdmin()) return;
  saving = true;
  const notice = byId('notice');
  notice.textContent = 'Conferindo o histórico…';
  try {
    const contents = await file.text();
    const data = origin === 'html' ? legacyHtmlData(contents,'initialBackup') : JSON.parse(contents);
    let documents = data.iptuFiles ?? {};
    if (origin === 'html') {
      documents = {iptu:legacyHtmlData(contents,'iptuRecords'),iptuCompany:legacyHtmlData(contents,'companyIptuRecords')};
      data.companyTaxId = contents.match(/<p>CNPJ ([\d./-]+)<\/p>/)?.[1] ?? '';
      if (!data.photoAgendaImported) {
        const ids = new Set(data.tasks.map(row => row.id));
        data.tasks.push(...legacyHtmlData(contents,'photoAgendaTasks').filter(row => !ids.has(row.id)));
      }
      if (!data.imported) {
        const key = name => name.normalize('NFKC').trim().replace(/\s+/g,' ').toLocaleLowerCase('pt-BR');
        const names = new Set(data.rentals.map(row => key(row.name)));
        const ids = new Set(data.rentals.map(row => row.id));
        data.rentals.push(...legacyHtmlData(contents,'importedRentals').filter(row => !names.has(key(row.name)) && !ids.has(row.id)));
      }
    }
    const latest = await cloud.load();
    const current = updateLedger(validate(latest.state));
    const knownTasks = await cloud.loadTasks(true);
    const plan = prepareRecovery(current,validate(data),knownTasks,data.propertyFiles ?? [],documents);
    const next = updateLedger(validate(plan.state));
    const files = await preparePropertyFiles(next,plan.files);
    const summary = Object.entries(plan.counts).map(([label,count]) =>
      label + ' — ' + count.new + ' novos, ' + count.existing + ' correspondentes, ' + count.conflicts + ' divergentes');
    summary.push('Anexos de imóveis — ' + files.length + ' novos de ' + plan.files.length + ' conferidos');
    if (!confirm('Prévia da recuperação\n\n' + summary.join('\n') +
        '\n\nOs registros da nuvem têm prioridade nos campos já preenchidos. Aplicar a recuperação?')) {
      notice.textContent = '';
      return;
    }
    for (const {key,blob,record} of files) {
      notice.textContent = 'Enviando anexos ao armazenamento privado…';
      await cloud.upload(record.path,blob,{reuse:true});
      next.propertyAttachments[key] = [...(next.propertyAttachments[key] ?? []),record];
    }
    next.propertyHasFiles ||= files.length > 0;
    await restoreIptu(next,plan.iptu);
    const result = await cloud.recover(latest.revision,{...next,tasks:[]},plan.tasks,origin,
      {...plan.counts,arquivosNovos:files.length});
    revision = result.revision;
    state = {...next,tasks:await cloud.loadTasks()};
    render();
    if (view === 'admin') await refreshAdministration();
    notice.textContent = 'Recuperação concluída. ' + result.insertedTasks + ' tarefa(s) importada(s).';
  } catch (error) {
    notice.textContent = error.message || 'Não foi possível recuperar o histórico.';
  } finally {
    saving = false;
  }
}

const lightsToggle = byId('christmasLightsToggle');
lightsToggle.onclick = () => {
  const paused = lightsToggle.getAttribute('aria-pressed')==='true';
  lightsToggle.setAttribute('aria-pressed',String(!paused));
};
const themeControl = byId('themeChoice');
const themeStorageKey = 'gm-liber-painel-tema';
function applyTheme(value) {
  const theme = value==='natal'?'natal':'imobiliaria';
  document.documentElement.dataset.theme = theme;
  themeControl.value = theme;
}
try {
  applyTheme(localStorage.getItem(themeStorageKey));
} catch {
  applyTheme('imobiliaria');
}
themeControl.onchange = () => {
  applyTheme(themeControl.value);
  try {
    localStorage.setItem(themeStorageKey,themeControl.value);
  } catch {
    byId('notice').textContent = 'O tema foi aplicado nesta sessão.';
  }
};

async function refreshAdministration() {
  if (!isAdmin()) return;
  try {
    const [data, invite] = await Promise.all([cloud.loadAdmin(),cloud.inviteStatus().catch(() => null)]);
    adminData = {...data,invite,selfEmail:cloud.accountEmail()};
    adminError = '';
  } catch(error) {
    adminData = null;
    adminError = error.message;
  }
  if (view === 'admin') render();
}

async function startPanel() {
  const login = byId('login');
  const form = byId('loginForm');
  const feedback = byId('loginFeedback');
  const passwordForms = bindPasswordForms(cloud, () => form.reset());
  bindAccountDialog(cloud);

  async function openPanel() {
    access = await cloud.context();
    const row = await cloud.load();
    const tasks = await cloud.loadTasks();
    state = updateLedger({...validate(row.state),tasks});
    revision = row.revision;
    login.hidden = true;
    byId('app').hidden = false;
    byId('app').dataset.profile = access.perfil;
    byId('profileLabel').textContent = profileLabel(access.perfil);
    render();
  }

  form.onsubmit = async event => {
    event.preventDefault();
    const button = event.submitter;
    button.disabled = true;
    feedback.textContent = 'Conectando…';
    try {
      await cloud.signIn(byId('loginEmail').value.trim(),byId('loginPassword').value);
      await openPanel();
      form.reset();
      feedback.textContent = '';
    } catch (error) {
      feedback.textContent = error.status === 400 ? 'Confira o e-mail e a senha.' :
        error.message || 'Falha ao conectar ao painel.';
    } finally { button.disabled = false; }
  };
  byId('logout').onclick = () => cloud.signOut().catch(() => {});

  let initialized = false;
  try {
    initialized = await cloud.init();
    if (!initialized) {
      feedback.textContent = 'O painel aguarda a configuração do Supabase.';
      return;
    }
    if (cloud.hasPasswordLink()) { passwordForms.showNewPassword(); return; }
    if (cloud.hasSession()) await openPanel();
    passwordForms.showLogin();
    feedback.textContent = '';
  } catch (error) {
    if (initialized) passwordForms.showLogin();
    feedback.textContent = error.message || 'Falha ao conectar ao painel.';
  }
}
startPanel();

