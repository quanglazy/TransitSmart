const busRoutesService = require('../services/busRoutes.service');
const routesRepo = require('../repositories/routes.repo');

exports.searchLines = async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  if (!q) {
    return res.status(400).json({ message: 'Vui lòng nhập từ khoá tìm kiếm.' });
  }

  try {
    const results = (await busRoutesService.search(q)).slice(0, 10);
    if (!results.length) {
      return res
        .status(404)
        .json({ message: 'Không tìm thấy thông tin cho tuyến bạn yêu cầu.' });
    }
    res.json({ query: q, results });
  } catch (err) {
    console.error('Search line error:', err);
    res.status(500).json({ message: 'Lỗi server khi tìm kiếm tuyến buýt.' });
  }
};

exports.getLineDetails = async (req, res) => {
  const { id } = req.query;
  if (!id) {
    return res.status(400).json({ message: 'Thiếu id tuyến cần tra cứu.' });
  }

  try {
    const route = await routesRepo.getById(String(id));
    const details = route ? await busRoutesService.getLineDetails(route.long_name) : null;
    if (!details) {
      return res
        .status(404)
        .json({ message: 'Không tìm thấy thông tin cho tuyến bạn yêu cầu.' });
    }
    res.json(details);
  } catch (err) {
    console.error('Line details error:', err);
    res.status(500).json({ message: 'Lỗi server khi tải thông tin tuyến.' });
  }
};
