const express = require('express');
const adminController = require('./controllers');
const { authenticate, authorize } = require('../../middleware/auth');
const router = express.Router();

router.get('/users', authenticate, authorize('admin'), adminController.getAllUsers);
router.delete('/user/:id', authenticate, authorize('admin'), adminController.deleteUser);
router.patch('/user/:id/block', authenticate, authorize('admin'), adminController.blockUser);
router.get('/campaigns', authenticate, authorize('admin'), adminController.getCampaigns);
router.patch('/campaign/:id/review', authenticate, authorize('admin'), adminController.reviewCampaign);
router.get('/affiliate-opportunities', authenticate, authorize('admin'), adminController.getAffiliateOpportunities);
router.patch('/affiliate-opportunity/:id/review', authenticate, authorize('admin'), adminController.reviewAffiliateOpportunity);
router.get('/digital-products', authenticate, authorize('admin'), adminController.getDigitalProducts);
router.patch('/digital-product/:id/review', authenticate, authorize('admin'), adminController.reviewDigitalProduct);
router.get('/product-orders', authenticate, authorize('admin'), adminController.getProductOrders);
router.get('/payments', authenticate, authorize('admin'), adminController.getPaymentRecords);
router.get('/leads', authenticate, authorize('admin'), adminController.getLeads);

module.exports = router;
