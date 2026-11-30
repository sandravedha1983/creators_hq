const express = require('express');
const router = express.Router();
const aiController = require('./controllers');
const { authenticate } = require('../../middleware/auth');
const { requireOnboarded } = require('../../middleware/requireOnboarded');

router.use(authenticate);
router.use(requireOnboarded);

router.get('/usage', aiController.getUsage);
router.get('/history', aiController.getHistory);
router.put('/history/:id', aiController.updateHistory);
router.delete('/history/:id', aiController.deleteHistory);
router.post('/content', aiController.generateContent);
router.post('/chat', aiController.chat);
router.post('/suggestions', aiController.getGrowthSuggestions);

module.exports = router;
