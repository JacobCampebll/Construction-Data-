// Customer / Owner export: read what the report may show and make its PDF. The columns are named
// one by one, so internal notes, hours, rates and costs are never even asked for.
import { db } from './supabase.js';
import { today, addDays } from './dates.js';
import { callFn } from './files.js';
import { loadWeather } from './weather.js';
import { buildOwnerReport, ownerPhotos, ownerFileName } from './ownerReport.js';

export const MAX_PHOTOS = 60;
const PROD_COLS = 'card_id,job_number,work_date,code,description,unit,quantity,inspector_note';

const read = async (q) => { const { data, error } = await q; if (error) throw error; return data || []; };

// Rows for many cards: 100 cards at a time, every page of each batch.
async function byCards(cardIds, make) {
  const out = [];
  for (let i = 0; i < cardIds.length; i += 100) {
    for (let from = 0; ; from += 1000) {
      // eslint-disable-next-line no-await-in-loop
      const rows = await read(make(cardIds.slice(i, i + 100)).range(from, from + 999));
      out.push(...rows);
      if (rows.length < 1000) break;
    }
  }
  return out;
}

async function weatherFor(job, dates) {
  const { data, error } = await db.from('job_location').select('job_number,kind,latitude,longitude').eq('job_number', job);
  if (error) return {};
  const has = (data || []).filter((l) => l.latitude != null && l.longitude != null);
  const loc = has.find((l) => l.kind === 'job') || has[0];
  return loc ? loadWeather(loc.latitude, loc.longitude, dates, { today: today() }) : {};
}

// One week per request: the photo service answers with at most 500 photos.
async function photosFor(job, dates) {
  const last = dates[dates.length - 1];
  const out = [];
  for (let from = dates[0]; from <= last; from = addDays(from, 7)) {
    const end = addDays(from, 6);
    // eslint-disable-next-line no-await-in-loop
    const r = await callFn('photos', 'GET', `?${new URLSearchParams({ job_number: job, from, to: end < last ? end : last })}`);
    out.push(...(r.photos || []));
  }
  return out;
}

/*
 * job: job number; cardIds: the time cards on the report. Returns { report, warnings }.
 * Weather and photos are extras: when one cannot be read the report is still made, and
 * warnings says what is missing.
 */
export async function loadOwnerReport({ job, jobName = '', cardIds, from, to, kind }) {
  const warnings = [];
  const [cards, prod, jobs] = await Promise.all([
    byCards(cardIds, (ids) => db.from('time_card').select('id,job_number,work_date,status,diary').in('id', ids).order('id')),
    byCards(cardIds, (ids) => db.from('v_production').select(PROD_COLS).in('card_id', ids).order('card_id').order('code')),
    db.from('v_jobs').select('job_number,job_name,customer').eq('job_number', job).limit(1).then(({ data }) => data || [], () => []),
  ]);
  const dates = [...new Set(cards.map((c) => c.work_date))].sort();
  const [weather, photos] = await Promise.all([
    dates.length ? weatherFor(job, dates).catch(() => ({})) : {},
    dates.length ? photosFor(job, dates).catch(() => { warnings.push('The photos could not be read, so none are in this PDF.'); return []; }) : [],
  ]);
  const j = jobs.find((x) => x.job_number === job) || {};
  const report = buildOwnerReport({ job: { job_number: job, job_name: j.job_name || jobName, customer: j.customer }, from, to, kind, cards, prod, photos, weather });
  return { report, warnings };
}

// A photo as a JPEG small enough for a PDF (long side 1100 px): { data, w, h }.
async function photoJpeg(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Photo ${res.status}`);
  const bmp = await createImageBitmap(await res.blob());
  const s = Math.min(1, 1100 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bmp.width * s)); c.height = Math.max(1, Math.round(bmp.height * s));
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  return { data: c.toDataURL('image/jpeg', 0.75), w: c.width, h: c.height };
}

// { images: { [id]: {data,w,h} }, warnings }. Four at a time; the first MAX_PHOTOS only.
export async function loadOwnerImages(report, toJpeg = photoJpeg) {
  const all = ownerPhotos(report);
  const list = all.slice(0, MAX_PHOTOS);
  const images = {};
  let failed = 0;
  const queue = [...list];
  await Promise.all([0, 1, 2, 3].map(async () => {
    while (queue.length) {
      const p = queue.shift();
      // eslint-disable-next-line no-await-in-loop
      try { if (!p.url) throw new Error('No address'); images[p.id] = await toJpeg(p.url); } catch { failed += 1; }
    }
  }));
  const warnings = [];
  if (all.length > list.length) warnings.push(`Only the first ${MAX_PHOTOS} of ${all.length} photos are pictured. Pick a shorter date range to picture the rest.`);
  if (failed) warnings.push(`${failed} photo${failed === 1 ? '' : 's'} could not be loaded.`);
  return { images, warnings };
}

export async function makeOwnerPdf(args) {
  const { report, warnings } = await loadOwnerReport(args);
  if (!report.days.length) return { doc: null, warnings };
  const [{ ownerReportPdf }, pics] = await Promise.all([import('./ownerPdf.js'), loadOwnerImages(report)]);
  return { doc: ownerReportPdf(report, pics.images), filename: ownerFileName(report), warnings: [...warnings, ...pics.warnings] };
}
