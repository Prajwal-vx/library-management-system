import { Router } from 'express';
import * as controller from '../controllers/donation.controller.js';
import { protect } from '../middleware/auth.js';
import { requireMemberOrFaculty, requireStaff } from '../middleware/roles.js';
import { validate } from '../middleware/validate.js';
import {
  addInventoryRules,
  decisionRules,
  donationListRules,
  exchangeRules,
  idParam,
  inspectionRules,
  offerRules
} from '../middleware/donation.validators.js';

const router = Router();

router.get('/offers', protect, validate(donationListRules), controller.listOffers);
router.post('/offers', protect, requireMemberOrFaculty, validate(offerRules), controller.createOffer);

router.get('/inspections', protect, requireStaff, validate(donationListRules), controller.listInspections);
router.post('/offers/:id/inspect', protect, requireStaff, validate([...idParam, ...inspectionRules]), controller.inspect);
router.post('/offers/:id/decide', protect, requireStaff, validate([...idParam, ...decisionRules]), controller.decide);
router.post('/offers/:id/add-inventory', protect, requireStaff, validate([...idParam, ...addInventoryRules]), controller.addInventory);

router.post('/exchange', protect, requireStaff, validate(exchangeRules), controller.exchange);
router.get('/inventory', protect, validate(donationListRules), controller.inventory);

export default router;
