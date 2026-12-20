const axios = require('axios');
const config = require('../config/env.config');
const { reloadGtfs } = require('../utils/gtfsLoader');

async function reloadRoutingData() {
    reloadGtfs();
    try {
        await axios.post(config.getRoutingApiUrl('/reload'), null, {
            timeout: config.externalApis.routingService.timeout,
        });
        return true;
    } catch (error) {
        console.error('Routing service reload failed:', error.code || error.message);
        return false;
    }
}

module.exports = { reloadRoutingData };
