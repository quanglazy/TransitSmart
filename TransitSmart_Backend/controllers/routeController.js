const { haversineDistance } = require('../utils/geo');
const { getRoute } = require('../utils/routeStore');
const { getRouteGeometry } = require('../services/ors.service');

exports.getRouteDetails = (req, res) => {
  const { id } = req.query;
  if (!id) {
    return res.status(400).json({ message: 'Thiếu id lộ trình' });
  }

  const route = getRoute(id);
  if (!route) {
    return res
      .status(404)
      .json({ message: 'Không tìm thấy thông tin lộ trình.' });
  }

  return res.json(route);
};

exports.getNearbyStops = async (req, res) => {
  const { lat, lng } = req.query;
  if (typeof lat === 'undefined' || typeof lng === 'undefined') {
    return res
      .status(400)
      .json({ message: 'Thiếu thông tin vị trí lat & lng.' });
  }

  const coords = { lat: Number(lat), lng: Number(lng) };
  if (Number.isNaN(coords.lat) || Number.isNaN(coords.lng)) {
    return res.status(400).json({ message: 'Toạ độ không hợp lệ.' });
  }

  // Max walking distance: 1.5km (reasonable walking distance ~15-20 minutes)
  const MAX_WALKING_DISTANCE_KM = 1.5;

  try {
    // Load stops from database
    const { loadStops, loadRoutes } = require('../utils/gtfsLoader');
    const allStops = await loadStops();

    const nearby = allStops
      .map((stop) => {
        const distanceKm = haversineDistance(coords, stop.coords);
        return {
          ...stop,
          distanceKm,
          distanceText:
            distanceKm < 1
              ? `${Math.round(distanceKm * 1000)} m`
              : `${distanceKm.toFixed(2)} km`,
          walkingDuration: Math.round((distanceKm * 1000) / 80), // 80 m/min walk
        };
      })
      .filter((stop) => stop.distanceKm <= MAX_WALKING_DISTANCE_KM) // Only walkable stops
      .sort((a, b) => a.distanceKm - b.distanceKm)
      .slice(0, 8);

    // Add sequential numbers for duplicate stop names
    const nameCount = new Map();
    nearby.forEach((stop) => {
      const count = nameCount.get(stop.name) || 0;
      nameCount.set(stop.name, count + 1);
      if (count > 0) {
        stop.displayName = `${stop.name} (${count + 1})`;
        stop.sequenceNumber = count + 1;
      } else {
        stop.displayName = stop.name;
        stop.sequenceNumber = 1;
      }
    });

    // Lấy tuyến xe buýt cho từng điểm dừng; đường đi bộ chỉ tải khi người dùng chọn điểm dừng
    const stopsWithRoutes = await Promise.all(
      nearby.map(async (stop, index) => {
        // Get bus routes passing through this stop with real-time arrivals from stop_times
        const stopsService = require('../services/stops.service');
        let busRoutes = [];

        try {
          // Get routes with actual arrival times from stop_times table
          const routesWithArrivals = await stopsService.getRoutesWithArrivals(stop.id);

          busRoutes = routesWithArrivals.map(route => ({
            id: route.id,
            name: route.name,
            color: '#1f8eed',
            nextArrivals: route.nextArrivals.map(arrival => arrival.minutesUntil),
            nextArrivalTimes: route.nextArrivals.map(arrival => arrival.departureTime)
          })).slice(0, 5); // Limit to 5 routes max
        } catch (error) {
          console.error(`[ERROR] Failed to get routes for stop ${stop.id}:`, error);
          busRoutes = [];
        }

        return {
          ...stop,
          // NO walkingRoute here - will be fetched on-demand when user selects the stop
          busRoutes,
          orderNumber: index + 1,
        };
      })
    );

    return res.json({ origin: coords, stops: stopsWithRoutes });
  } catch (error) {
    console.error('Error in getNearbyStops:', error);
    return res.status(500).json({
      message: 'Lỗi khi tìm trạm gần đây',
      error: error.message
    });
  }
};

/**
 * Get walking route from origin to a specific stop using OpenRouteService
 * Called when user clicks on a stop to see the walking path
 */
exports.getWalkingRoute = async (req, res) => {
  const { stopId } = req.params;
  const { originLat, originLng } = req.query;

  if (!stopId || !originLat || !originLng) {
    return res.status(400).json({
      message: 'Missing required parameters: stopId, originLat, originLng'
    });
  }

  try {
    // Get stop coordinates from database
    const { loadStops } = require('../utils/gtfsLoader');
    const allStops = await loadStops();
    const stop = allStops.find(s => s.id === stopId);

    if (!stop) {
      return res.status(404).json({ message: 'Stop not found' });
    }

    const origin = { lat: parseFloat(originLat), lng: parseFloat(originLng) };
    if (!Number.isFinite(origin.lat) || !Number.isFinite(origin.lng)) {
      return res.status(400).json({ message: 'Invalid originLat/originLng' });
    }

    // Lấy đường đi bộ từ OpenRouteService (có cache Redis); lỗi thì trả về đường nối thẳng ước tính
    try {
      const route = await getRouteGeometry('foot-walking', [
        [origin.lng, origin.lat],
        [stop.coords.lng, stop.coords.lat]
      ]);
      return res.json({
        stopId,
        walkingRoute: {
          type: 'LineString',
          coordinates: route.geometry.map(([lat, lng]) => [lng, lat])
        },
        walkingDistance: route.distance,
        walkingDuration: Math.round(route.duration / 60),
      });
    } catch (orsError) {
      const distanceMeters = Math.round(haversineDistance(origin, stop.coords) * 1000);
      return res.json({
        stopId,
        walkingRoute: {
          type: 'LineString',
          coordinates: [[origin.lng, origin.lat], [stop.coords.lng, stop.coords.lat]]
        },
        walkingDistance: distanceMeters,
        walkingDuration: Math.round(distanceMeters / 80),
        estimated: true
      });
    }
  } catch (error) {
    console.error('Error in getWalkingRoute:', error.message);
    return res.status(500).json({ message: 'Error fetching walking route' });
  }
};
