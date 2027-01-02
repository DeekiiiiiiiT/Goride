/**
 * The test copy's stand-in document reader: it answers like the paid reader, for the few booklets the checks use.
 * Served by testcopy-files.mjs under /reader. It is NOT a reader: it knows Toyota's Tank/Roomy schedule of 1 June 2020
 * (typed here from the booklet's page 5), the C-HR's of the same day, and any check file that carries its own answer (`testcopyBook` below).
 */
const TANK_ROOMY = {
  make: 'Toyota', model: 'Tank/Roomy', model_codes: [], printed_date: '2020-06-01', first_edition_date: null, model_year: 2020,
  country: 'Japan', market: 'JP', engine_codes: [], engine: null, doc_type: 'schedule', title: 'Toyota Tank/Roomy 2020 maintenance schedule',
  page_offset: 0, pages: [{ pdf_page: 5, reason: 'replacement intervals' }], fields: {},
};

const row = (part, applies_to, normal_km, normal_months, severe_km = null, first_km = null, first_months = null) =>
  ({ part, applies_to, normal_km, normal_months, severe_km, severe_months: null, one_figure: severe_km == null, first_km, first_months, confidence: 'high' });
const TANK_ROOMY_ROWS = [
  row('Brake hose', null, 200000, 180),
  row('Brake fluid', null, null, 24, null, null, 36),
  row('Transmission oil and transfer oil', null, 100000, null),
  row('Differential oil', null, 40000, 24, null, null, 36),
  row('Automatic transmission oil', 'CVT, except turbo', 50000, null),
  row('Automatic transmission oil', 'CVT, turbo', null, null, 100000),
  row('Air cleaner element', null, 50000, null, 25000),
  row('Engine oil', 'Except turbo', 15000, 12, 7500),
  row('Engine oil', 'Turbo', 10000, 12, 5000),
  row('Oil cleaner', 'Except turbo', 15000, null, 7500),
  row('Oil cleaner', 'Turbo', 10000, null, 5000),
  row('Coolant (LLC)', null, 80000, 48, null, 160000, 84),
  row('Timing belt', null, 100000, null),
  row('Fuel filter', null, 100000, null),
  row('Spark plug (platinum plug, iridium plug)', null, 200000, null),
];

/** Toyota's C-HR schedule of 1 June 2020 (page 5): one list for the petrol turbo and the hybrid. */
const C_HR = { ...TANK_ROOMY, model: 'C-HR', title: 'Toyota C-HR 2020 service schedule' };
const C_HR_ROWS = [
  row('Brake hose', null, 200000, 180),
  row('Brake fluid', null, null, 24, null, null, 36),
  row('Spark plug (iridium plug)', 'With turbocharger', 100000, null),
  row('Spark plug (iridium plug)', 'Except turbocharger', 200000, null),
  row('Air cleaner element', null, 50000, null, 25000),
  row('Engine oil', null, 15000, 12, 7500),
  row('Oil filter', null, 15000, null, 7500),
  row('Coolant (LLC-filled vehicles)', null, 80000, 48, null, 160000, 84),
  row('Coolant (LLC-filled vehicles)', 'Inverter', 80000, 48, null, 200000, 180),
];

// Honda's Maintenance Guide (Gasoline / Hybrid) names no car. Three rows of its replacement table, typed from the booklet.
const HONDA_GUIDE_ROWS = [
  row('Air cleaner element', null, 50000, null, 25000),
  row('Brake fluid', null, null, 24, null, null, 36),
  row('Coolant', null, 120000, 72, null, 200000, 132),
];
function hondaGuide(flat) {
  const fuel = /MaintenanceGuide(Gasoline|Hybrid)/.exec(flat)?.[1];
  const printed = /MLA-[GH]\d{3}.{0,40}?(20\d\d)\.(\d\d)/.exec(flat);
  if (!fuel || !printed) return null;
  return {
    make: 'Honda', model: fuel, model_codes: [], printed_date: `${printed[1]}-${printed[2]}-01`, first_edition_date: null, model_year: null, country: 'Japan', market: 'JP',
    engine_codes: [], engine: null, doc_type: 'schedule', title: `Honda Maintenance Guide ${fuel} ${printed[1]}`, page_offset: 1,
    pages: [{ pdf_page: fuel === 'Gasoline' ? 27 : 26, reason: 'replacement intervals' }], fields: {},
  };
}

/** The line a made-up check booklet prints so the stand-in knows its answer. */
export const testcopyBook = (answer) => `TCREADER${Buffer.from(JSON.stringify(answer)).toString('hex')}END`;

function answerFor(prompt) {
  const own = /TCREADER([0-9a-f\s]+)END/.exec(prompt)?.[1];
  const book = own ? JSON.parse(Buffer.from(own.replace(/\s+/g, ''), 'hex').toString('utf8')) : null;
  const flat = prompt.normalize('NFKC').replace(/\s+/g, '');
  const tankRoomy = flat.includes('タンク/ルーミー') && flat.includes('2020年6月1日');
  const cHr = flat.includes('C-HR(自家用乗用車)2020年6月1日');
  if (prompt.startsWith('You are looking at')) return book ?? (tankRoomy ? TANK_ROOMY : cHr ? C_HR : hondaGuide(flat));
  if (book) return { rows: book.rows ?? [] };
  if (flat.includes('200,000kmまたは11年')) return { rows: HONDA_GUIDE_ROWS };
  if (!flat.includes('定期交換部品項目')) return { rows: [] };
  return { rows: tankRoomy ? TANK_ROOMY_ROWS : cHr && flat.includes('8NR原動機搭載車') ? C_HR_ROWS : [] };
}

/** [status, answer] for one call. Unknown booklets are an error, never a made-up answer. */
export function standInReader(method, path, body) {
  if (path.endsWith('/files') && method === 'POST') return [200, { id: 'testcopy-page' }];
  if (method === 'DELETE') return [200, { deleted: true }];
  if (!path.endsWith('/chat/completions')) return [404, {}];
  const content = JSON.parse(body).messages[0].content;
  const answer = answerFor(typeof content === 'string' ? content : content.map((part) => part.text ?? '').join('\n'));
  if (!answer) return [422, { error: 'The test copy has no answer for this file. Use the Tank/Roomy booklet.' }];
  return [200, { choices: [{ message: { content: JSON.stringify(answer) } }], usage: { prompt_tokens: 0, completion_tokens: 0 } }];
}
