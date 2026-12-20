require('dotenv').config();
const bcrypt = require('bcryptjs');
const { randomUUID } = require('crypto');
const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();

async function main() {
    const email = process.env.ADMIN_EMAIL;
    const password = process.env.ADMIN_PASSWORD;
    const name = process.env.ADMIN_NAME || 'Quản trị viên';

    if (!email || !password) {
        console.error('Cần đặt biến môi trường ADMIN_EMAIL và ADMIN_PASSWORD.');
        process.exit(1);
    }
    if (password.length < 8) {
        console.error('Mật khẩu admin cần ít nhất 8 ký tự.');
        process.exit(1);
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    const user = await prisma.users.upsert({
        where: { email },
        update: { password: hashedPassword, role: 'admin', name },
        create: { id: randomUUID(), email, name, password: hashedPassword, role: 'admin' },
    });

    console.log(`Đã tạo/cập nhật tài khoản admin: ${user.email}`);
}

main()
    .catch((err) => {
        console.error(err);
        process.exit(1);
    })
    .finally(() => prisma.$disconnect());
