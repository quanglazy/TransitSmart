const routesRepo = require('../repositories/routes.repo');
const tripsRepo = require('../repositories/trips.repo');
const stopTimesRepo = require('../repositories/stopTimes.repo');

function toTimeString(value) {
  return value ? value.toISOString().slice(11, 19) : null;
}

module.exports = {
  async search(query) {
    const routes = await routesRepo.searchByName(query);
    // Gộp theo long_name: mỗi tuyến có 2 bản ghi (chiều đi và chiều về) nhưng chỉ hiển thị 1 lần
    const uniqueRoutes = {};
    routes.forEach(route => {
      if (!uniqueRoutes[route.long_name]) {
        uniqueRoutes[route.long_name] = {
          name: route.long_name,
          description: route.short_name, // short_name trong GTFS có dạng 'n/a-01_1'
          sampleId: route.id,
          short_name: route.short_name,
          type: route.type,
          fare: route.fare,
          forward_direction: route.forward_direction
        };
      }
    });
    return Object.values(uniqueRoutes);
  },

  async getLineDetails(name) {
    const routes = await routesRepo.findByName(name);
    if (!routes || routes.length === 0) return null;

    // Thông thường có 2 bản ghi: chiều đi (forward) và chiều về (backward)
    const directions = await Promise.all(routes.map(async (route) => {
      // Lấy chuyến đầu tiên làm đại diện để có danh sách điểm dừng theo thứ tự
      const trips = await tripsRepo.getByRouteId(route.id);
      if (!trips || trips.length === 0) return null;

      const trip = trips[0];
      const stopTimes = await stopTimesRepo.getFullSchedule(trip.trip_id);

      return {
        route_id: route.id,
        direction: route.forward_direction ? 'forward' : 'backward', // forward_direction: Boolean (GTFS 'TRUE'/'FALSE')
        headsign: route.short_name,
        stops: stopTimes.map(st => st.stops)
      };
    }));

    return {
      name: name,
      directions: directions.filter(d => d !== null)
    };
  },

  async getSchedule(routeId) {
    const trips = await tripsRepo.getByRouteId(routeId);
    // Lịch trình tuyến: mỗi chuyến trả về giờ xuất phát và giờ kết thúc, sắp xếp theo giờ xuất phát.
    // getByRouteId đã kèm stop_times nên không cần truy vấn thêm.
    const formattedTrips = trips.map(trip => {
      const sortedStopTimes = trip.stop_times.sort((a, b) => a.stop_sequence - b.stop_sequence);
      const first = sortedStopTimes[0];
      const last = sortedStopTimes[sortedStopTimes.length - 1];
      return {
        trip_id: trip.trip_id,
        start_time: toTimeString(first?.departure_time || first?.arrival_time),
        end_time: toTimeString(last?.arrival_time || last?.departure_time)
      };
    });

    return formattedTrips.sort((a, b) => (a.start_time || '').localeCompare(b.start_time || ''));
  },

  async createRoute(data) {
    return routesRepo.create(data);
  },

  async updateRoute(id, data) {
    return routesRepo.update(id, data);
  },

  async deleteRoute(id) {
    return routesRepo.delete(id);
  }
};
