const fs = require('fs');
const path = require('path');

const AVATAR_URL_PREFIX = '/assets/avatar/';
const AVATAR_DIR = path.resolve(process.env.AVATAR_DIR || path.join(__dirname, '../uploads/avatar'));

fs.mkdirSync(AVATAR_DIR, { recursive: true });

function resolveOwnedAvatar(pathUrl, ownerId) {
    if (typeof pathUrl !== 'string' || !ownerId || !pathUrl.startsWith(AVATAR_URL_PREFIX)) {
        return null;
    }
    const filename = path.basename(pathUrl);
    if (filename !== pathUrl.slice(AVATAR_URL_PREFIX.length) || !filename.startsWith(`${ownerId}-`)) {
        return null;
    }
    const filePath = path.resolve(AVATAR_DIR, filename);
    return path.dirname(filePath) === AVATAR_DIR ? filePath : null;
}

function removeAvatarFile(pathUrl, ownerId) {
    const filePath = resolveOwnedAvatar(pathUrl, ownerId);
    if (!filePath) return false;
    try {
        fs.unlinkSync(filePath);
        return true;
    } catch (err) {
        if (err.code !== 'ENOENT') console.error('Failed to delete avatar:', err.message);
        return false;
    }
}

module.exports = { AVATAR_DIR, AVATAR_URL_PREFIX, removeAvatarFile };
