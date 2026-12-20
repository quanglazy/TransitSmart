const multer = require('multer');
const path = require('path');
const fs = require('fs');
const prisma = require('../config/prisma');
const { AVATAR_DIR, AVATAR_URL_PREFIX, removeAvatarFile } = require('../utils/avatarStorage');

const EXTENSIONS = { 'image/jpeg': '.jpg', 'image/jpg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };

const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, AVATAR_DIR);
    },
    filename: (req, file, cb) => {
        // Generate unique filename: userId-timestamp.ext
        const userId = req.user.sub;
        const ext = EXTENSIONS[file.mimetype];
        const filename = `${userId}-${Date.now()}${ext}`;
        cb(null, filename);
    }
});

// File filter - only allow images
const fileFilter = (req, file, cb) => {
    if (EXTENSIONS[file.mimetype]) {
        cb(null, true);
    } else {
        cb(new Error('Chỉ chấp nhận file ảnh (JPG, PNG, WebP)'), false);
    }
};

function hasImageSignature(filePath, mimetype) {
    const header = Buffer.alloc(12);
    const fd = fs.openSync(filePath, 'r');
    fs.readSync(fd, header, 0, 12, 0);
    fs.closeSync(fd);
    if (mimetype === 'image/png') {
        return header.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    }
    if (mimetype === 'image/webp') {
        return header.toString('ascii', 0, 4) === 'RIFF' && header.toString('ascii', 8, 12) === 'WEBP';
    }
    return header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff;
}

// Configure multer with 3MB limit
const upload = multer({
    storage,
    fileFilter,
    limits: {
        fileSize: 3 * 1024 * 1024 // 3MB in bytes
    }
});

/**
 * Upload user avatar
 * @route POST /api/upload/avatar
 * @access Protected
 */
function handleUpload(req, res, next) {
    upload.single('avatar')(req, res, (err) => {
        if (!err) return next();
        if (err.code === 'LIMIT_FILE_SIZE') {
            return res.status(400).json({ message: 'File ảnh quá lớn. Kích thước tối đa 3MB.' });
        }
        res.status(400).json({ message: err.message || 'Không thể upload ảnh. Vui lòng thử lại.' });
    });
}

exports.uploadAvatar = [
    handleUpload,
    async (req, res) => {
        try {
            if (!req.file) {
                return res.status(400).json({
                    message: 'Vui lòng chọn file ảnh để upload.'
                });
            }

            if (!hasImageSignature(req.file.path, req.file.mimetype)) {
                fs.unlinkSync(req.file.path);
                return res.status(400).json({
                    message: 'Chỉ chấp nhận file ảnh (JPG, PNG, WebP)'
                });
            }

            const userId = req.user.sub;

            // Sanitize filename to prevent path traversal
            const sanitizedFilename = path.basename(req.file.filename);
            const avatarPath = `${AVATAR_URL_PREFIX}${sanitizedFilename}`;

            // Get old avatar path to delete old file
            const user = await prisma.users.findUnique({
                where: { id: userId },
                select: { path_url: true }
            });

            // Update user avatar path in database
            await prisma.users.update({
                where: { id: userId },
                data: { path_url: avatarPath }
            });

            if (user?.path_url && user.path_url !== avatarPath) {
                removeAvatarFile(user.path_url, userId);
            }

            res.json({
                message: 'Upload ảnh đại diện thành công!',
                avatarUrl: avatarPath
            });

        } catch (error) {
            // Delete uploaded file if database update fails
            if (req.file) {
                // Sanitize filename to prevent path traversal
                const sanitizedFilename = path.basename(req.file.filename);
                const filePath = path.join(AVATAR_DIR, sanitizedFilename);

                // Validate path is within expected directory
                const resolvedPath = path.resolve(filePath);
                const expectedDir = path.resolve(AVATAR_DIR);

                if (resolvedPath.startsWith(expectedDir) && fs.existsSync(filePath)) {
                    fs.unlinkSync(filePath);
                }
            }

            console.error('Avatar upload error:', error);

            if (error.code === 'LIMIT_FILE_SIZE') {
                return res.status(400).json({
                    message: 'File ảnh quá lớn. Kích thước tối đa 3MB.'
                });
            }

            res.status(500).json({
                message: error.message || 'Không thể upload ảnh. Vui lòng thử lại.'
            });
        }
    }
];
