const path = require('path');
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const dotenv = require('dotenv');
const bodyParser = require('body-parser');
const cors = require('cors');
const cron = require('node-cron');

dotenv.config();

const PORT = process.env.PORT || 3000;

const db = require('./db');
const scraper = require('./scraper');
const notifications = require('./notifications');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

app.use(bodyParser.json());
app.use(cors());

// Dashboard counts
app.get('/api/dashboard', async (req, res) => {
  try {
    const total = await db.get('SELECT COUNT(*) as c FROM items WHERE score > 0', []);
    const today = await db.get("SELECT COUNT(*) as c FROM items WHERE score > 0 AND date(created_at) = date('now','localtime')", []);
    const urgent = await db.get('SELECT COUNT(*) as c FROM items WHERE score >= 0.9', []);
    const keywords = await db.get('SELECT COUNT(*) as c FROM keywords', []);
    res.json({ total: total.c || 0, today: today.c || 0, urgent: urgent.c || 0, keywords: keywords.c || 0 });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Manual trigger for scanning
app.post('/api/scan', async (req, res) => {
  try {
    // run scan and wait for completion so frontend can reflect loading state
    await scraper.scanAllKeywords(db, io, notifications);
    console.log('Manual scan finished');
    res.json({ ok: true, message: 'Scan finished' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// API: keywords
const keywordsRouter = require('./routes/keywords');
app.use('/api/keywords', keywordsRouter);

// Note: pending/manual verification routes removed per realtime-only workflow
// allow sending email via API (uses server/notifications.js)
const notifyRouter = require('./routes/notify');
app.use('/api/notify', notifyRouter);

// Serve static frontend in production if exists
const frontendPath = path.join(__dirname, '..', 'frontend', 'dist');
app.use(express.static(frontendPath));

io.on('connection', (socket) => {
  console.log('socket connected', socket.id);
});

// periodic job: every 30 minutes (adjustable)
// runs at minute 0 and 30 each hour
cron.schedule('*/30 * * * *', async () => {
  console.log('Running scheduled scan for keywords...');
  try {
    await scraper.scanAllKeywords(db, io, notifications);
  } catch (err) {
    console.error('Scheduled scan error:', err);
  }
});

// start server
server.listen(PORT, async () => {
  console.log(`Server listening on port ${PORT}`);
  await db.init();
});

module.exports = { app, server, io };
