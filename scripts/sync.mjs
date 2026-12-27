// Reads the public store pages and writes data.json (product -> WhatsApp number).
import { writeFile, readFile } from 'node:fs/promises';
const STORE = 'https://www.alburaqhub.com';
const UA = { 'user-agent': 'catalog-sync/1.0' };
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function get(url, tries = 4) {
  for (let i = 1; i <= tries; i++) {
    const r = await fetch(url, { headers: UA });
    if (r.ok) return r;
    if (i === tries) throw new Error(r.status + ' ' + url);
    await sleep(5000 * i);
  }
}

const products = [];
for (let page = 1; ; page++) {
  const { products: list } = await (await get(`${STORE}/products.json?limit=250&page=${page}`)).json();
  if (!list.length) break;
  products.push(...list);
}

// Only the product's own "order via WhatsApp" link, not the floating chat button.
function numberFrom(html) {
  const links = html.match(/https:\/\/wa\.me\/\+?\d+\?text=[^"']*/g) || [];
  const own = links.find(l => l.includes('interested'));
  return own ? own.match(/wa\.me\/\+?(\d+)/)[1] : '';
}

// Collections of each product, from the public store.
const inCollections = new Map();
for (let page = 1; ; page++) {
  const { collections } = await (await get(`${STORE}/collections.json?limit=250&page=${page}`)).json();
  if (!collections.length) break;
  for (const c of collections) {
    for (let n = 1; ; n++) {
      const { products: list } = await (await get(`${STORE}/collections/${c.handle}/products.json?limit=250&page=${n}`)).json();
      for (const p of list) inCollections.set(p.id, [...(inCollections.get(p.id) || []), c.title]);
      await sleep(600);
      if (list.length < 250) break;
    }
  }
}

const out = [];
let failed = 0;
for (const p of products) {
  const row = { id: p.id, title: p.title, handle: p.handle, image: p.images[0]?.src || '', collections: inCollections.get(p.id) || [], number: '' };
  try {
    row.number = numberFrom(await (await get(`${STORE}/products/${p.handle}`)).text());
  } catch {
    row.error = true; failed++;
  }
  out.push(row);
  await sleep(600);
}

// Keep the old file if the run clearly went wrong.
if (!out.length || failed > out.length * 0.05) throw new Error(`Sync failed: ${failed} of ${out.length}`);
let old = [];
try { old = JSON.parse(await readFile('data.json', 'utf8')).products; } catch {}
const before = new Map(old.map(p => [p.id, p.number]));
for (const p of out) if (p.error) p.number = before.get(p.id) || '';
if (old.some(p => p.number) && !out.some(p => p.number)) throw new Error('No numbers found, page layout may have changed');

await writeFile('data.json', JSON.stringify({ updatedAt: new Date().toISOString(), products: out }));
console.log(`${out.length} products, ${out.filter(p => p.number).length} with a number, ${failed} failed`);
