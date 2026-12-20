const express = require("express");
const router = express.Router();
const stopsController = require("../controllers/stops.controller");
const authMiddleware = require("../middleware/authMiddleware");
const adminMiddleware = require("../middleware/adminMiddleware");

// GET /stops
router.get("/", stopsController.getAllStops);

// GET /stops/:id
router.get("/:id", stopsController.getStopById);

// POST /stops
router.post("/", authMiddleware, adminMiddleware, stopsController.createStop);

// PUT /stops/:id
router.put("/:id", authMiddleware, adminMiddleware, stopsController.updateStop);

// DELETE /stops/:id
router.delete("/:id", authMiddleware, adminMiddleware, stopsController.deleteStop);

// GET /stops/:id/times
router.get("/:id/times", stopsController.getStopWithTimes);

// GET /stops/:id/arrivals - Get upcoming arrivals for a stop
router.get("/:id/arrivals", stopsController.getStopArrivals);

module.exports = router;
