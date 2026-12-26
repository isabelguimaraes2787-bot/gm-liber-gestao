const formatter = new Intl.DateTimeFormat('en-CA',{
  timeZone:'America/Belem',year:'numeric',month:'2-digit',day:'2-digit'
});

export function reminderDay(date = new Date()) {
  return formatter.format(date);
}

export function validPhone(value) {
  return /^[1-9]\d{9,14}$/.test(value);
}

export function calculateReminders(state, today = reminderDay()) {
  const after = new Date(today + 'T12:00:00Z');
  after.setUTCDate(after.getUTCDate() + 3);
  const rows = [];
  for (const date of [today, after.toISOString().slice(0,10)]) {
    const period = date.slice(0,7);
    const [year, month] = period.split('-').map(Number);
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const charges = new Map((state.ledger?.[period] ?? []).map(row => [row.id,row]));
    for (const rental of state.rentals ?? []) {
      if (rental.status !== 'occupied' || !rental.due) continue;
      const charge = charges.get(rental.id) ?? rental;
      if (!charge.due) continue;
      const due = period + '-' + String(Math.min(Number(charge.due),lastDay)).padStart(2,'0');
      if (date !== due || rental.paid === period && !charges.has(rental.id)) continue;
      const cents = Math.round(Number(charge.amount) * 100);
      const paidCents = Math.round(Number(charge.paymentAmount || 0) * 100);
      if (charge.received && (!charge.paymentAmount || paidCents >= cents)) continue;
      const balance = (cents - paidCents) / 100;
      const key = period + ':' + rental.id + ':' + (date === today ? 'hoje' : 'antes');
      const sent = Boolean(state.reminderLog?.[key]);
      const ready = Boolean(rental.tenant?.trim() && charge.tenant === rental.tenant &&
        validPhone(rental.whatsapp) && rental.reminderAllowed === true && balance > 0);
      rows.push({rental,charge,period,due,balance,key,sent,ready});
    }
  }
  return rows;
}
