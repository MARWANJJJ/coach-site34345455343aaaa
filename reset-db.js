// reset-db.js - لإعادة تعيين قاعدة البيانات

const { Pool } = require('pg');
const bcrypt = require('bcrypt');
require('dotenv').config();

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: {
    rejectUnauthorized: false
  }
});

async function resetDB() {
  let client;
  
  try {
    client = await pool.connect();
    console.log('✅ متصل بقاعدة البيانات');
    
    // حذف الجداول القديمة
    console.log('🗑️ حذف الجداول القديمة...');
    await client.query('DROP TABLE IF EXISTS admin CASCADE');
    await client.query('DROP TABLE IF EXISTS orders CASCADE');
    console.log('✅ تم حذف الجداول');
    
    // إنشاء جدول admin
    console.log('🔧 إنشاء جدول admin...');
    await client.query(`
      CREATE TABLE admin (
        id SERIAL PRIMARY KEY,
        password_hash VARCHAR(255) NOT NULL,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);
    console.log('✅ تم إنشاء جدول admin');
    
    // إدراج كلمة المرور الافتراضية
    const defaultPassword = process.env.ADMIN_PASSWORD || 'Disha_2025';
    const hashedPassword = await bcrypt.hash(defaultPassword, 10);
    
    console.log('🔐 حفظ كلمة المرور...');
    await client.query(
      'INSERT INTO admin (password_hash) VALUES ($1)',
      [hashedPassword]
    );
    console.log('✅ تم حفظ كلمة المرور: ' + defaultPassword);
    
    // إنشاء جدول orders
    console.log('🔧 إنشاء جدول orders...');
    await client.query(`
      CREATE TABLE orders (
        id SERIAL PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        phone VARCHAR(20) NOT NULL,
        email VARCHAR(255),
        package VARCHAR(255) NOT NULL,
        price NUMERIC(10, 2) NOT NULL,
        goal VARCHAR(255) NOT NULL,
        job_type VARCHAR(255) NOT NULL,
        job_description TEXT,
        training_days INTEGER NOT NULL,
        diseases TEXT,
        weight NUMERIC(5, 2),
        height INTEGER,
        status VARCHAR(50) DEFAULT 'pending',
        image_body_base64 TEXT,
        image_payment_base64 TEXT,
        image_inbody_base64 TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);
    console.log('✅ تم إنشاء جدول orders');
    
    // التحقق من البيانات
    const adminCheck = await client.query('SELECT * FROM admin');
    console.log('📊 عدد سجلات admin:', adminCheck.rows.length);
    console.log('🔒 كلمة المرور مشفرة بنجاح');
    
    console.log('\n✅ ✅ ✅ تم إعادة تعيين قاعدة البيانات بنجاح! ✅ ✅ ✅\n');
    
  } catch (error) {
    console.error('❌ خطأ:', error.message);
  } finally {
    if (client) {
      client.release();
    }
    await pool.end();
    process.exit(0);
  }
}

resetDB();