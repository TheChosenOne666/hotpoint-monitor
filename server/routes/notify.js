const express = require('express');
const router = express.Router();
const notifications = require('../notifications');

// POST /api/notify  { subject, html, to }
router.post('/', async (req, res) => {
  try {
    const { subject, html, to } = req.body;
    if (!subject || !html) return res.status(400).json({ error: 'subject and html required' });
    const info = await notifications.sendEmail(subject, html, to);
    res.json({ ok: true, info });
  } catch (err) {
    console.error('sendEmail error', err);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
