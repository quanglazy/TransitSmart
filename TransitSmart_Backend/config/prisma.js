const { PrismaClient } = require('@prisma/client');
require('dotenv').config(); // Load DATABASE_URL

const prisma = new PrismaClient({
    log: ['warn', 'error'],
});

module.exports = prisma;
