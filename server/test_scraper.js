const db = require('./db');
const scraper = require('./scraper');

async function run() {
  await db.init();
  // ensure a test keyword exists
  await db.run('INSERT OR IGNORE INTO keywords (keyword) VALUES (?)', ['AI']);
  console.log('Starting scan for keywords...');
  await scraper.scanAllKeywords(db, { emit: () => {} }, { sendEmail: async () => {} });
  console.log('Scan complete');
}

run().catch(e => { console.error(e); process.exit(1); });
