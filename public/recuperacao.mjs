const normalized = value => String(value ?? '').normalize('NFKC').trim().replace(/\s+/g,' ').toLocaleLowerCase('pt-BR');
const propertyKey = row => row.address ? normalized(row.name) + '|' + normalized(row.address) : '';

export function prepareRecovery(current, incoming, knownTasks, propertyFiles, documents) {
  const counts = {};
  const count = (label,key) => {
    counts[label] ??= {new:0,existing:0,conflicts:0};
    counts[label][key]++;
  };
  const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);
  const merge = (label,cached,source,key,alternate = () => '',fill = []) => {
    const rows = [...cached];
    const ids = new Map(rows.map((row,index) => [key(row),index]));
    const aliases = new Map();
    for (const [index,row] of rows.entries()) {
      const id = alternate(row);
      if (id) aliases.set(id,aliases.has(id) ? null : index);
    }
    const references = new Map();
    for (const row of source) {
      const alias = alternate(row);
      const index = ids.get(key(row)) ?? aliases.get(alias);
      if (index == null) {
        count(label,'new');
        ids.set(key(row),rows.length);
        if (alias) aliases.set(alias,rows.length);
        references.set(key(row),key(row));
        rows.push(row);
        continue;
      }
      const old = rows[index];
      references.set(key(row),key(old));
      const merged = {...old};
      for (const field of fill) if ((old[field] == null || old[field] === '') && row[field]) merged[field] = row[field];
      rows[index] = merged;
      const conflict = Object.entries(row).some(([field,value]) => field !== 'id' && value !== '' && value != null &&
        !same(merged[field],value));
      count(label,conflict ? 'conflicts' : 'existing');
    }
    return {rows,references};
  };
  const id = row => row.id;
  const known = new Map(knownTasks.map(task => [task.id,task]));
  const taskKey = task => JSON.stringify([normalized(task.name),task.date,task.time]);
  const knownTitles = new Set(knownTasks.map(taskKey));
  const tasks = incoming.tasks.filter(task => {
    const existing = known.get(task.id);
    if (!existing && knownTitles.has(taskKey(task))) { count('Tarefas','conflicts'); return false; }
    if (!existing) { count('Tarefas','new'); return true; }
    count('Tarefas',existing.archived || Object.keys(task).some(key => task[key] !== existing[key]) ? 'conflicts' : 'existing');
    return false;
  });
  const properties = merge('Imóveis',current.rentals,incoming.rentals,id,propertyKey,
    ['name','address','description','tenant','amount','due','notes']);
  const vehicles = merge('Veículos',current.vehicles,incoming.vehicles,id,row => normalized(row.plate),
    ['owner','uf','renavam','due','notes','paidYear','licensedYear']).rows;
  const ledger = {...current.ledger};
  for (const [period,items] of Object.entries(incoming.ledger)) {
    const before = new Map((ledger[period] ?? []).map(row => [row.id,row]));
    const mappedRows = items.map(row => {
      const mapped = {...row,id:properties.references.get(row.id) ?? row.id};
      const stored = before.get(mapped.id);
      if (stored && !stored.received && !stored.paymentDate && !stored.paymentAmount && !stored.paymentNote &&
          (!stored.tenant || normalized(stored.tenant) === normalized(mapped.tenant)) && mapped.received) {
        before.set(mapped.id,{...stored,received:true,paymentDate:mapped.paymentDate,paymentAmount:mapped.paymentAmount,paymentNote:mapped.paymentNote});
        count('Baixas recuperadas em lançamentos existentes','new');
      }
      return mapped;
    });
    ledger[period] = merge('Lançamentos',[...before.values()],mappedRows,id,undefined,['tenant','amount','due']).rows;
  }
  const clients = merge('Clientes solares',current.solar.clients,incoming.solar.clients,id,row => normalized(row.name));
  const solar = {...current.solar,clients:clients.rows};
  for (const field of ['months','meterPeriods']) {
    solar[field] = {...current.solar[field]};
    for (const [period,entries] of Object.entries(incoming.solar[field] ?? {})) {
      const mapped = entries.map(row => ({...row,id:clients.references.get(row.id) ?? row.id}));
      const label = field === 'months' ? 'Lançamentos solares' : 'Leituras solares';
      solar[field][period] = merge(label,solar[field][period] ?? [],mapped,id).rows;
    }
  }
  const iptu = {};
  for (const group of ['iptu','iptuCompany']) {
    const present = new Set((current.iptuDocuments[group] ?? []).map(row => row.cif));
    iptu[group] = (documents[group] ?? []).filter(row => {
      count('PDFs de IPTU',present.has(row.cif) ? 'existing' : 'new');
      return !present.has(row.cif);
    });
  }
  return {tasks,counts,iptu,files:propertyFiles.map(file => ({
    ...file,rentalId:properties.references.get(file.rentalId) ?? file.rentalId
  })),state:{...current,rentals:properties.rows,ledger,vehicles,solar,
    companyTaxId:current.companyTaxId || incoming.companyTaxId,
    iptuAliases:{...incoming.iptuAliases,...current.iptuAliases},
    iptuMatriculas:{...incoming.iptuMatriculas,...current.iptuMatriculas},
    iptuDocuments:{...current.iptuDocuments},propertyAttachments:{...current.propertyAttachments}}};
}
