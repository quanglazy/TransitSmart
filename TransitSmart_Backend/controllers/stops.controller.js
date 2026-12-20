const stopsService = require("../services/stops.service");
const { reloadRoutingData } = require('../services/routingData.service');
const { getVietnamISOString } = require('../utils/vietnamTime');

function readStopInput(body = {}) {
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const lat = Number(body.lat);
    const lng = Number(body.lng);
    const type = body.type || 'bus';

    if (!name) return { error: 'Tên điểm dừng không được để trống.' };
    if (!['bus', 'train'].includes(type)) return { error: 'Loại điểm dừng không hợp lệ.' };
    if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
        return { error: 'Toạ độ điểm dừng không hợp lệ.' };
    }
    return { data: { name, lat, lng, type } };
}

module.exports = {
    // GET /stops?page=1&limit=100&search=query
    async getAllStops(req, res) {
        try {
            const page = parseInt(req.query.page) || 1;
            const limit = parseInt(req.query.limit) || 100;
            const skip = (page - 1) * limit;
            const search = req.query.search || '';

            const result = await stopsService.getAllStops(skip, limit, search);
            res.json(result);
        } catch (err) {
            console.error("Error fetching stops:", err.message);
            res.status(500).json({ error: "Failed to fetch stops" });
        }
    },

    // GET /stops/:id
    async getStopById(req, res) {
        const { id } = req.params;

        try {
            const stop = await stopsService.getStopById(id);
            if (!stop) {
                return res.status(404).json({ error: "Stop not found" });
            }
            res.json(stop);
        } catch (err) {
            console.error("Error fetching stop:", err.message);
            res.status(500).json({ error: "Failed to fetch stop" });
        }
    },

    // POST /stops
    async createStop(req, res) {
        const id = typeof req.body?.id === 'string' ? req.body.id.trim() : '';
        const { data, error } = readStopInput(req.body);
        if (!id || id.length > 50) {
            return res.status(400).json({ error: "Mã điểm dừng không hợp lệ." });
        }
        if (error) {
            return res.status(400).json({ error });
        }

        try {
            const newStop = await stopsService.createStop({ id, ...data });
            reloadRoutingData();
            res.status(201).json(newStop);
        } catch (err) {
            if (err.code === 'P2002') {
                return res.status(409).json({ error: "Mã điểm dừng đã tồn tại." });
            }
            console.error("Error creating stop:", err.message);
            res.status(500).json({ error: "Failed to create stop" });
        }
    },

    // PUT /stops/:id
    async updateStop(req, res) {
        const { id } = req.params;
        const { data, error } = readStopInput(req.body);
        if (error) {
            return res.status(400).json({ error });
        }

        try {
            const updatedStop = await stopsService.updateStop(id, data);

            if (!updatedStop) {
                return res.status(404).json({ error: "Stop not found" });
            }

            reloadRoutingData();
            res.json(updatedStop);
        } catch (err) {
            console.error("Error updating stop:", err.message);
            res.status(500).json({ error: "Failed to update stop" });
        }
    },

    // DELETE /stops/:id
    async deleteStop(req, res) {
        const { id } = req.params;

        try {
            const deleted = await stopsService.deleteStop(id);

            if (!deleted) {
                return res.status(404).json({ error: "Stop not found" });
            }

            reloadRoutingData();
            res.json({ success: true, message: "Stop deleted successfully" });
        } catch (err) {
            console.error("Error deleting stop:", err.message);
            res.status(500).json({ error: "Failed to delete stop" });
        }
    },

    // GET /stops/:id/times
    async getStopWithTimes(req, res) {
        const { id } = req.params;

        try {
            const stop = await stopsService.getStopWithTimes(id);
            if (!stop) {
                return res.status(404).json({ error: "Stop not found" });
            }

            res.json(stop);
        } catch (err) {
            console.error("Error fetching stop times:", err.message);
            res.status(500).json({ error: "Failed to fetch stop times" });
        }
    },

    // GET /stops/:id/arrivals
    async getStopArrivals(req, res) {
        const { id } = req.params;

        try {
            const routes = await stopsService.getRoutesWithArrivals(id);
            res.json({
                stopId: id,
                routes,
                timestamp: getVietnamISOString()
            });
        } catch (err) {
            console.error("Error fetching stop arrivals:", err.message);
            res.status(500).json({ error: "Failed to fetch stop arrivals" });
        }
    }
};
