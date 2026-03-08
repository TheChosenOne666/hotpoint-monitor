const express = require('express');
const router = express.Router();
const db = require('../db');

module.exports = (io, notifications) => {
  // list pending items (score = 0)
  router.get('/', async (req, res) => {
    try {
      const rows = await db.all('SELECT * FROM items WHERE score = 0 ORDER BY created_at DESC LIMIT 100');
      res.json(rows);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // verify an item: body { is_hot, score, summary }
  router.post('/:id/verify', async (req, res) => {
    try {
      const id = req.params.id;
      const { is_hot, score, summary } = req.body;
      if (!id) return res.status(400).json({ error: 'id required' });
      await db.run('UPDATE items SET score = ?, summary = ? WHERE id = ?', [score || 0, summary || '', id]);
      const item = await db.get('SELECT * FROM items WHERE id = ?', [id]);
      if (is_hot) {
        // emit websocket notify
        io.emit('hotspot', { keyword: null, title: item.title, url: item.url, summary: summary || item.summary, score: score || 0, source: item.source });
        // send email if configured
        await notifications.sendEmail(`Hotspot (manual): ${item.title}`, `<p>${summary || item.summary}</p><p><a href="${item.url}">${item.url}</a></p>`);
      }
      res.json({ ok: true, item });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  return router;
};
