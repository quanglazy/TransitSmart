const express = require('express');
const router = express.Router();
const busRoutesController = require('../controllers/busRoutes.controller');
const authMiddleware = require('../middleware/authMiddleware');
const adminMiddleware = require('../middleware/adminMiddleware');


router.get('/search', busRoutesController.searchBusRoutes);
router.get('/details', busRoutesController.getBusLineDetails);
router.get('/schedule', busRoutesController.getRouteSchedule);

router.post('/', authMiddleware, adminMiddleware, busRoutesController.createBusRoute);
router.put('/:id', authMiddleware, adminMiddleware, busRoutesController.updateBusRoute);
router.delete('/:id', authMiddleware, adminMiddleware, busRoutesController.deleteBusRoute);

module.exports = router;
