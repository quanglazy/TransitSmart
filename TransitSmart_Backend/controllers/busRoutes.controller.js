const busRoutesService = require('../services/busRoutes.service');
const { reloadRoutingData } = require('../services/routingData.service');

function readRouteInput(body = {}) {
  const longName = typeof body.long_name === 'string' ? body.long_name.trim() : '';
  const fare = Number(body.fare ?? 7000);
  const type = body.type || 'bus';
  if (!longName) return { error: 'Tên tuyến không được để trống.' };
  if (!['bus', 'train'].includes(type)) return { error: 'Loại tuyến không hợp lệ.' };
  if (!Number.isInteger(fare) || fare < 0) return { error: 'Giá vé phải là số nguyên không âm.' };
  return {
    data: {
      long_name: longName,
      short_name: typeof body.short_name === 'string' ? body.short_name.trim() : null,
      type,
      fare,
      forward_direction: body.forward_direction !== false && body.forward_direction !== 'false',
    },
  };
}

module.exports = {
  async searchBusRoutes(req, res) {
    try {
      const { q } = req.query;
      if (!q) {
        return res.status(400).json({ message: 'Vui lòng cung cấp từ khoá tìm kiếm (q).' });
      }

      const results = await busRoutesService.search(q);
      res.json(results);
    } catch (err) {
      console.error('Search error:', err);
      res.status(500).json({ message: 'Lỗi server khi tìm kiếm tuyến buýt.' });
    }
  },

  async getBusLineDetails(req, res) {
    try {
      const { name } = req.query;
      if (!name) {
        return res.status(400).json({ message: 'Vui lòng cung cấp tên tuyến (name).' });
      }

      const details = await busRoutesService.getLineDetails(name);
      if (!details) {
        return res.status(404).json({ message: 'Không tìm thấy thông tin tuyến buýt.' });
      }

      res.json(details);
    } catch (err) {
      console.error('Details error:', err);
      res.status(500).json({ message: 'Lỗi server khi lấy chi tiết tuyến buýt.' });
    }
  },

  async getRouteSchedule(req, res) {
    try {
      const { routeId } = req.query;
      if (!routeId) {
        return res.status(400).json({ message: 'Vui lòng cung cấp mã lộ trình (routeId).' });
      }

      const schedule = await busRoutesService.getSchedule(routeId);
      res.json(schedule);
    } catch (err) {
      console.error('Schedule error:', err);
      res.status(500).json({ message: 'Lỗi server khi xem lịch trình.' });
    }
  },

  async createBusRoute(req, res) {
    try {
      const id = typeof req.body?.id === 'string' ? req.body.id.trim() : '';
      const { data, error } = readRouteInput(req.body);
      if (!id || id.length > 50) {
        return res.status(400).json({ message: 'Mã tuyến không hợp lệ.' });
      }
      if (error) {
        return res.status(400).json({ message: error });
      }
      const newRoute = await busRoutesService.createRoute({ id, ...data });
      reloadRoutingData();
      res.status(201).json(newRoute);
    } catch (err) {
      if (err.code === 'P2002') {
        return res.status(409).json({ message: 'Mã tuyến đã tồn tại.' });
      }
      console.error('Create error:', err);
      res.status(500).json({ message: 'Lỗi server khi tạo tuyến buýt.' });
    }
  },

  async updateBusRoute(req, res) {
    try {
      const { id } = req.params;
      const { data, error } = readRouteInput(req.body);
      if (error) {
        return res.status(400).json({ message: error });
      }
      const updatedRoute = await busRoutesService.updateRoute(id, data);
      reloadRoutingData();
      res.json(updatedRoute);
    } catch (err) {
      if (err.code === 'P2025') {
        return res.status(404).json({ message: 'Không tìm thấy tuyến buýt.' });
      }
      console.error('Update error:', err);
      res.status(500).json({ message: 'Lỗi server khi cập nhật tuyến buýt.' });
    }
  },

  async deleteBusRoute(req, res) {
    try {
      const { id } = req.params;
      await busRoutesService.deleteRoute(id);
      reloadRoutingData();
      res.json({ message: 'Xoá tuyến buýt thành công.' });
    } catch (err) {
      if (err.code === 'P2025') {
        return res.status(404).json({ message: 'Không tìm thấy tuyến buýt.' });
      }
      console.error('Delete error:', err);
      res.status(500).json({ message: 'Lỗi server khi xoá tuyến buýt.' });
    }
  }
};
