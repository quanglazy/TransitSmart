const prisma = require('../config/prisma');

// Cache for loaded data
let cachedStops = null;
let cachedRoutes = null;

/**
 * Load stops from database using Prisma
 * Converts to app format: { id, name, coords: {lat, lng}, type }
 */
async function loadStops() {
  if (cachedStops) return cachedStops;

  try {
    const dbStops = await prisma.stops.findMany();

    cachedStops = dbStops.map(stop => ({
      id: stop.id,
      name: stop.name,
      coords: {
        lat: parseFloat(stop.lat),
        lng: parseFloat(stop.lng)
      },
      type: stop.type || 'bus'
    }));

    console.log(`✅ Loaded ${cachedStops.length} stops from DATABASE`);
    return cachedStops;
  } catch (error) {
    console.error('❌ Error loading stops from database:', error.message);
    return [];
  }
}

/**
 * Load routes from database using Prisma
 * Converts to app format: { id, name, type, color, stops[], serviceHours, frequencyMinutes, fare }
 */
async function loadRoutes() {
  if (cachedRoutes) return cachedRoutes;

  try {
    const dbRoutes = await prisma.routes.findMany({
      include: {
        trips: {
          include: {
            stop_times: {
              orderBy: {
                stop_sequence: 'asc'
              }
            }
          }
        }
      }
    });

    // Build routes with stop sequences
    cachedRoutes = dbRoutes.map(route => {
      // Get unique stops from all trips of this route
      const stopIds = new Set();

      // Use the first trip to get the stop sequence
      if (route.trips.length > 0) {
        const firstTrip = route.trips[0];
        firstTrip.stop_times.forEach(st => {
          if (st.stop_id) {
            stopIds.add(st.stop_id);
          }
        });
      }

      return {
        id: route.id,
        name: route.long_name || route.short_name || route.id,
        shortName: route.short_name,
        type: route.type || 'bus',
        color: '#1f8eed', // Default color, can be extended in schema
        stops: Array.from(stopIds),
        stopIds: Array.from(stopIds), // For compatibility
        serviceHours: '05:00 - 23:00',
        frequencyMinutes: 15,
        fare: route.fare || 7000
      };
    });

    console.log(`✅ Loaded ${cachedRoutes.length} routes from DATABASE`);
    return cachedRoutes;
  } catch (error) {
    console.error('❌ Error loading routes from database:', error.message);
    return [];
  }
}

/**
 * Reload all data (clear cache)
 */
function reloadGtfs() {
  cachedStops = null;
  cachedRoutes = null;

  console.log('🔄 Clearing cache, will reload from DATABASE on next request');
}

module.exports = {
  loadStops,
  loadRoutes,
  reloadGtfs
};

