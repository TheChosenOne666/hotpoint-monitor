const express = require('express');
const router = express.Router();
const db = require('../db');

router.get('/', async (req, res) => {
  try {
    const rows = await db.all('SELECT * FROM keywords ORDER BY created_at DESC');
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/', async (req, res) => {
  try {
    const { keyword } = req.body;
    if (!keyword) return res.status(400).json({ error: 'keyword required' });
    await db.run('INSERT OR IGNORE INTO keywords (keyword) VALUES (?)', [keyword]);
    const row = await db.get('SELECT * FROM keywords WHERE keyword = ?', [keyword]);
    res.json(row);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// delete keyword by id
router.delete('/:id', async (req, res) => {
  try {
    const id = req.params.id;
    if (!id) return res.status(400).json({ error: 'id required' });
    // remove keyword and related items
    await db.run('DELETE FROM keywords WHERE id = ?', [id]);
    await db.run('DELETE FROM items WHERE keyword_id = ?', [id]);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
