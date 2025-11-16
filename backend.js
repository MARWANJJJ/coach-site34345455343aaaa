// backend.js - النسخة المحدثة مع حماية البيانات

const express = require('express');
const { Pool } = require('pg');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const bcrypt = require('bcrypt');
require('dotenv').config();

const app = express();

app.use(express.json({ limit: '5mb' }));
app.use(express.urlencoded({ limit: '5mb', extended: true }));

app.use(cors({
  origin: '*',
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  credentials: true
}));

app.options('*', cors());

console.log('📊 DATABASE_URL موجود:', process.env.DATABASE_URL ? 'نعم' : 'لا');
console.log('🌍 البيئة:', process.env.VERCEL ? 'Vercel ☁️' : 'Local 💻');

// ========== DATABASE ==========

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: {
    rejectUnauthorized: false
  },
  max: 5,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
  statement_timeout: 30000,
});

pool.on('error', (err) => {
  console.error('❌ Database pool error:', err.message);
});

let dbInitialized = false;

async function initializeDB() {
  if (dbInitialized) {
    console.log('⏭️ قاعدة البيانات جاهزة بالفعل');
    return;
  }

  try {
    console.log('🔧 تهيئة قاعدة البيانات...');

    let client;
    try {
      client = await pool.connect();
      console.log('✅ اتصال تم بنجاح');
    } catch (connError) {
      console.error('❌ فشل الاتصال:', connError.message);
      throw connError;
    }

    try {
      // ✅ التحقق من وجود الجداول
      const tablesCheck = await client.query(`
        SELECT table_name 
        FROM information_schema.tables 
        WHERE table_schema = 'public' 
        AND table_name IN ('admin', 'orders', 'messages')
      `);

      const existingTables = tablesCheck.rows.map(r => r.table_name);
      console.log('📊 الجداول الموجودة:', existingTables);

      // إنشاء جدول admin إذا لم يكن موجوداً
      if (!existingTables.includes('admin')) {
        await client.query(`
          CREATE TABLE admin (
            id SERIAL PRIMARY KEY,
            password_hash VARCHAR(255) NOT NULL,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
          )
        `);

        const defaultPassword = process.env.ADMIN_PASSWORD || 'Disha_2025';
        const hashedPassword = await bcrypt.hash(defaultPassword, 10);
        
        await client.query(
          'INSERT INTO admin (password_hash) VALUES ($1)',
          [hashedPassword]
        );

        console.log('✅ تم إنشاء جدول admin مع كلمة المرور الافتراضية');
      } else {
        console.log('⏭️ جدول admin موجود بالفعل');
      }

      // إنشاء جدول orders إذا لم يكن موجوداً
      if (!existingTables.includes('orders')) {
        await client.query(`
          CREATE TABLE orders (
            id SERIAL PRIMARY KEY,
            name VARCHAR(255) NOT NULL,
            phone VARCHAR(20) NOT NULL,
            email VARCHAR(255),
            package VARCHAR(255) NOT NULL,
            price NUMERIC(10, 2) NOT NULL,
            goal VARCHAR(255) NOT NULL,
            goal_description TEXT,
            job_type VARCHAR(255) NOT NULL,
            job_description TEXT,
            training_days INTEGER NOT NULL,
            previous_coaching VARCHAR(50),
            coaching_impression TEXT,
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
      } else {
        console.log('⏭️ جدول orders موجود بالفعل - التحقق من الأعمدة الجديدة');
        
        try {
          await client.query(`
            ALTER TABLE orders 
            ADD COLUMN IF NOT EXISTS goal_description TEXT,
            ADD COLUMN IF NOT EXISTS previous_coaching VARCHAR(50),
            ADD COLUMN IF NOT EXISTS coaching_impression TEXT
          `);
          console.log('✅ تم إضافة الأعمدة الجديدة للجدول الموجود');
        } catch (alterError) {
          console.log('ℹ️ الأعمدة موجودة بالفعل أو حدث خطأ:', alterError.message);
        }
      }

      // إنشاء جدول messages إذا لم يكن موجوداً
      if (!existingTables.includes('messages')) {
        await client.query(`
          CREATE TABLE messages (
            id SERIAL PRIMARY KEY,
            order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
            phone VARCHAR(20) NOT NULL,
            message_text TEXT NOT NULL,
            message_type VARCHAR(50) DEFAULT 'status_update',
            sent_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            status VARCHAR(50) DEFAULT 'pending'
          )
        `);
        console.log('✅ تم إنشاء جدول messages');
      } else {
        console.log('⏭️ جدول messages موجود بالفعل');
      }

      console.log('✅ قاعدة البيانات جاهزة تماماً');
      dbInitialized = true;

    } catch (tableError) {
      console.error('❌ خطأ في إنشاء الجدول:', tableError.message);
      console.error('   Stack:', tableError.stack);
      throw tableError;
    } finally {
      if (client) {
        client.release();
      }
    }
  } catch (error) {
    console.error('❌ خطأ في تهيئة قاعدة البيانات:', error.message);
    console.error('   Stack:', error.stack);
    dbInitialized = false;
    throw error;
  }
}

async function ensureDBInitialized() {
  if (!dbInitialized) {
    await initializeDB();
  }
}

// ========== 🗑️ حذف الطلبات القديمة (أكثر من شهر) ==========

async function deleteOldOrders() {
  let client;
  
  try {
    client = await pool.connect();
    
    // حذف الطلبات التي عمرها أكثر من 30 يوم
    const result = await client.query(`
      DELETE FROM orders 
      WHERE created_at < NOW() - INTERVAL '30 days'
      RETURNING id
    `);
    
    if (result.rows.length > 0) {
      console.log(`🗑️ تم حذف ${result.rows.length} طلب قديم (أكثر من 30 يوم)`);
    } else {
      console.log('✅ لا توجد طلبات قديمة للحذف');
    }
    
    return result.rows.length;
  } catch (error) {
    console.error('❌ خطأ في حذف الطلبات القديمة:', error.message);
    return 0;
  } finally {
    if (client) {
      client.release();
    }
  }
}

// تشغيل حذف الطلبات القديمة كل 24 ساعة
setInterval(async () => {
  console.log('🔄 فحص الطلبات القديمة...');
  await deleteOldOrders();
}, 24 * 60 * 60 * 1000); // كل 24 ساعة

// ========== WHATSAPP MESSAGE HANDLER ==========

async function saveWhatsAppMessage(orderId, phone, message, messageType = 'status_update') {
  let client;
  
  try {
    client = await pool.connect();
    
    await client.query(
      `INSERT INTO messages (order_id, phone, message_text, message_type, status)
       VALUES ($1, $2, $3, $4, 'sent')`,
      [orderId, phone, message, messageType]
    );

    console.log('💬 تم حفظ الرسالة:', orderId);
    return true;
  } catch (error) {
    console.error('❌ خطأ في حفظ الرسالة:', error.message);
    return false;
  } finally {
    if (client) {
      client.release();
    }
  }
}

// ========== HEALTH CHECK ==========

app.get('/api/health', async (req, res) => {
  try {
    await ensureDBInitialized();
    
    // فحص عدد الطلبات في قاعدة البيانات
    let client = await pool.connect();
    const countResult = await client.query('SELECT COUNT(*) as total FROM orders');
    const ordersCount = parseInt(countResult.rows[0].total);
    client.release();
    
    res.json({
      status: 'OK',
      message: 'الخادم يعمل بشكل صحيح ✅',
      timestamp: new Date().toISOString(),
      env: process.env.VERCEL ? 'Vercel' : 'Local',
      dbInitialized: dbInitialized,
      ordersInDB: ordersCount
    });
  } catch (error) {
    res.status(500).json({
      status: 'ERROR',
      message: 'خطأ في الخادم',
      error: error.message
    });
  }
});

// ========== AUTH ==========

app.post('/api/auth/verify', async (req, res) => {
  await ensureDBInitialized();
  
  let client;
  
  try {
    const { password } = req.body;

    if (!password) {
      return res.status(400).json({ error: 'كلمة المرور مطلوبة' });
    }

    client = await pool.connect();
    const result = await client.query('SELECT password_hash FROM admin LIMIT 1');
    
    if (result.rows.length === 0) {
      return res.status(500).json({ error: 'خطأ في النظام' });
    }

    const passwordHash = result.rows[0].password_hash;
    const isValid = await bcrypt.compare(password, passwordHash);

    if (isValid) {
      console.log('✅ تسجيل دخول ناجح');
      res.json({ valid: true, message: 'كلمة المرور صحيحة' });
    } else {
      console.log('❌ محاولة تسجيل دخول فاشلة');
      res.status(401).json({ valid: false, message: 'كلمة المرور غير صحيحة' });
    }
  } catch (error) {
    console.error('❌ خطأ التحقق:', error.message);
    res.status(500).json({ error: 'خطأ في الخادم' });
  } finally {
    if (client) {
      client.release();
    }
  }
});

app.post('/api/auth/change-password', async (req, res) => {
  await ensureDBInitialized();
  
  let client;
  
  try {
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword || !newPassword) {
      return res.status(400).json({ error: 'جميع الحقول مطلوبة' });
    }

    if (newPassword.length < 6) {
      return res.status(400).json({ error: 'كلمة المرور يجب أن تكون 6 أحرف على الأقل' });
    }

    client = await pool.connect();
    const result = await client.query('SELECT password_hash FROM admin LIMIT 1');
    
    if (result.rows.length === 0) {
      return res.status(500).json({ error: 'خطأ في النظام' });
    }

    const passwordHash = result.rows[0].password_hash;
    const isValid = await bcrypt.compare(currentPassword, passwordHash);

    if (!isValid) {
      return res.status(401).json({ error: 'كلمة المرور الحالية غير صحيحة' });
    }

    const newPasswordHash = await bcrypt.hash(newPassword, 10);
    
    await client.query(
      'UPDATE admin SET password_hash = $1, updated_at = CURRENT_TIMESTAMP',
      [newPasswordHash]
    );

    console.log('✅ تم تغيير كلمة المرور وحفظها في قاعدة البيانات');
    
    res.json({ success: true, message: 'تم تغيير كلمة المرور بنجاح' });
  } catch (error) {
    console.error('❌ خطأ في تغيير كلمة المرور:', error.message);
    res.status(500).json({ error: 'فشل تغيير كلمة المرور' });
  } finally {
    if (client) {
      client.release();
    }
  }
});

// ========== BASE64 ==========

function cleanBase64(base64String) {
  if (!base64String) return null;
  
  try {
    let cleaned = String(base64String).trim();
    
    if (cleaned.startsWith('data:image')) {
      cleaned = cleaned.replace(/^data:image\/[^;]+;base64,/, '');
    }
    
    if (cleaned.length < 50) {
      return null;
    }
    
    return cleaned;
  } catch (e) {
    console.warn('⚠️ خطأ في تنظيف Base64');
    return null;
  }
}

// ========== ORDERS API ==========

app.post('/api/orders', async (req, res) => {
  await ensureDBInitialized();
  
  let client;
  
  try {
    client = await pool.connect();
    
    const body = req.body;
    
    console.log('📨 طلب جديد:', {
      الاسم: body.name,
      الهاتف: body.phone,
      الهدف: body.goal,
      'وصف الهدف': body.goal_description ? 'موجود' : 'غير موجود',
      'تدريب سابق': body.previous_coaching
    });

    const { name, phone, package: pkg, price, goal, job_type, training_days } = body;
    
    if (!name || !phone || !pkg || price === undefined || !goal || !job_type || !training_days) {
      console.error('❌ بيانات مفقودة:', { name: !!name, phone: !!phone, pkg: !!pkg, price: !!price, goal: !!goal, job_type: !!job_type, training_days: !!training_days });
      return res.status(400).json({ 
        error: 'البيانات الإلزامية مفقودة'
      });
    }

    const cleanName = String(name).trim();
    const cleanPhone = String(phone).trim();
    const cleanEmail = body.email ? String(body.email).trim() : null;
    const cleanPackage = String(pkg).trim();
    const cleanPrice = parseFloat(price);
    const cleanGoal = String(goal).trim();
    const cleanGoalDescription = body.goal_description ? String(body.goal_description).trim() : null;
    const cleanJobType = String(job_type).trim();
    const cleanJobDescription = body.job_description ? String(body.job_description).trim() : null;
    const cleanTrainingDays = parseInt(training_days);
    const cleanPreviousCoaching = body.previous_coaching ? String(body.previous_coaching).trim() : null;
    const cleanCoachingImpression = body.coaching_impression ? String(body.coaching_impression).trim() : null;
    const cleanDiseases = body.diseases ? String(body.diseases).trim() : null;
    const cleanWeight = body.weight ? parseFloat(body.weight) : null;
    const cleanHeight = body.height ? parseInt(body.height) : null;

    let imageBody = null;
    let imagePayment = null;
    let imageInbody = null;

    if (body.image_body) {
      imageBody = cleanBase64(body.image_body);
      if (imageBody && imageBody.length > 400000) {
        console.warn('⚠️ صورة الجسم كبيرة جداً:', imageBody.length);
        imageBody = null;
      } else if (imageBody) {
        console.log('✅ صورة الجسم:', imageBody.length, 'bytes');
      }
    }

    if (body.image_payment) {
      imagePayment = cleanBase64(body.image_payment);
      if (imagePayment && imagePayment.length > 400000) {
        console.warn('⚠️ صورة التحويل كبيرة جداً:', imagePayment.length);
        imagePayment = null;
      } else if (imagePayment) {
        console.log('✅ صورة التحويل:', imagePayment.length, 'bytes');
      }
    }

    if (body.image_inbody) {
      imageInbody = cleanBase64(body.image_inbody);
      if (imageInbody && imageInbody.length > 400000) {
        console.warn('⚠️ صورة InBody كبيرة جداً:', imageInbody.length);
        imageInbody = null;
      } else if (imageInbody) {
        console.log('✅ صورة InBody:', imageInbody.length, 'bytes');
      }
    }

    console.log('💾 محاولة حفظ البيانات في قاعدة البيانات...');

    const result = await client.query(
      `INSERT INTO orders 
       (name, phone, email, package, price, goal, goal_description, job_type, job_description, 
        training_days, previous_coaching, coaching_impression, diseases, weight, height, 
        image_body_base64, image_payment_base64, image_inbody_base64)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)
       RETURNING id, name, phone, email, package, price, created_at`,
      [
        cleanName,
        cleanPhone,
        cleanEmail,
        cleanPackage,
        cleanPrice,
        cleanGoal,
        cleanGoalDescription,
        cleanJobType,
        cleanJobDescription,
        cleanTrainingDays,
        cleanPreviousCoaching,
        cleanCoachingImpression,
        cleanDiseases,
        cleanWeight,
        cleanHeight,
        imageBody,
        imagePayment,
        imageInbody
      ]
    );

    console.log('✅ تم إنشاء الطلب:', result.rows[0].id);
    
    res.status(201).json({
      success: true,
      message: 'تم حفظ الطلب بنجاح ✅',
      id: result.rows[0].id,
      order: result.rows[0]
    });

  } catch (error) {
    console.error('❌ خطأ تفصيلي في إنشاء الطلب:');
    console.error('   - Message:', error.message);
    console.error('   - Code:', error.code);
    console.error('   - Detail:', error.detail);
    console.error('   - Stack:', error.stack);
    
    res.status(500).json({ 
      error: 'فشل في حفظ الطلب',
      details: error.message
    });
  } finally {
    if (client) {
      client.release();
    }
  }
});

app.get('/api/orders', async (req, res) => {
  await ensureDBInitialized();
  
  let client;
  
  try {
    client = await pool.connect();
    
    const result = await client.query(
      `SELECT 
        id, name, phone, email, package, price, goal, goal_description, job_type, job_description,
        training_days, previous_coaching, coaching_impression, diseases, weight, height, status,
        image_body_base64, image_payment_base64, image_inbody_base64, created_at
       FROM orders 
       ORDER BY created_at DESC 
       LIMIT 500`
    );
    
    console.log('✅ تم جلب', result.rows.length, 'طلب');
    res.json(result.rows);
  } catch (error) {
    console.error('❌ خطأ في جلب الطلبات:', error.message);
    res.status(500).json({ error: 'فشل في جلب الطلبات' });
  } finally {
    if (client) {
      client.release();
    }
  }
});

app.get('/api/orders/:id', async (req, res) => {
  await ensureDBInitialized();
  
  let client;
  
  try {
    client = await pool.connect();
    
    const result = await client.query(
      `SELECT * FROM orders WHERE id = $1`,
      [req.params.id]
    );
    
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'الطلب غير موجود' });
    }
    
    res.json(result.rows[0]);
  } catch (error) {
    console.error('❌ خطأ:', error.message);
    res.status(500).json({ error: 'فشل في جلب الطلب' });
  } finally {
    if (client) {
      client.release();
    }
  }
});

app.patch('/api/orders/:id/status', async (req, res) => {
  await ensureDBInitialized();
  
  let client;
  
  try {
    client = await pool.connect();
    
    const { status, message, phone } = req.body;

    if (!status) {
      return res.status(400).json({ error: 'يجب تحديد الحالة' });
    }

    const result = await client.query(
      `UPDATE orders
       SET status = $1, updated_at = CURRENT_TIMESTAMP
       WHERE id = $2
       RETURNING *`,
      [status, req.params.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'الطلب غير موجود' });
    }

    if (message && phone) {
      await saveWhatsAppMessage(req.params.id, phone, message, 'status_update');
    }

    console.log('✅ تم تحديث الحالة:', req.params.id, '->', status);
    res.json(result.rows[0]);
  } catch (error) {
    console.error('❌ خطأ:', error.message);
    res.status(500).json({ error: 'فشل التحديث' });
  } finally {
    if (client) {
      client.release();
    }
  }
});

app.delete('/api/orders/:id', async (req, res) => {
  await ensureDBInitialized();
  
  let client;
  
  try {
    client = await pool.connect();
    
    const result = await client.query(
      'DELETE FROM orders WHERE id = $1 RETURNING id',
      [req.params.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'الطلب غير موجود' });
    }

    console.log('✅ تم حذف الطلب:', req.params.id);
    res.json({ message: 'تم حذف الطلب بنجاح' });
  } catch (error) {
    console.error('❌ خطأ:', error.message);
    res.status(500).json({ error: 'فشل الحذف' });
  } finally {
    if (client) {
      client.release();
    }
  }
});

// ========== MESSAGES API ==========

app.get('/api/messages/order/:orderId', async (req, res) => {
  await ensureDBInitialized();
  
  let client;
  
  try {
    client = await pool.connect();
    
    const result = await client.query(
      `SELECT * FROM messages 
       WHERE order_id = $1 
       ORDER BY sent_at DESC`,
      [req.params.orderId]
    );
    
    res.json(result.rows);
  } catch (error) {
    console.error('❌ خطأ:', error.message);
    res.status(500).json({ error: 'فشل في جلب الرسائل' });
  } finally {
    if (client) {
      client.release();
    }
  }
});

app.get('/api/stats', async (req, res) => {
  await ensureDBInitialized();
  
  let client;
  
  try {
    client = await pool.connect();
    
    const result = await client.query(`
      SELECT
        COUNT(*)::int as total,
        COUNT(CASE WHEN status = 'pending' THEN 1 END)::int as pending,
        COUNT(CASE WHEN status = 'processing' THEN 1 END)::int as processing,
        COUNT(CASE WHEN status = 'cancelled' THEN 1 END)::int as cancelled,
        COALESCE(SUM(CASE WHEN status = 'processing' THEN price ELSE 0 END), 0)::float as revenue
      FROM orders
    `);
    
    res.json(result.rows[0]);
  } catch (error) {
    console.error('❌ خطأ:', error.message);
    res.status(500).json({ error: 'فشل في جلب الإحصائيات' });
  } finally {
    if (client) {
      client.release();
    }
  }
});

// ========== 🗑️ API لحذف الطلبات القديمة يدوياً ==========

app.post('/api/cleanup/old-orders', async (req, res) => {
  await ensureDBInitialized();
  
  try {
    const deletedCount = await deleteOldOrders();
    
    res.json({
      success: true,
      message: `تم حذف ${deletedCount} طلب قديم`,
      deletedCount
    });
  } catch (error) {
    console.error('❌ خطأ:', error.message);
    res.status(500).json({ error: 'فشل في حذف الطلبات القديمة' });
  }
});

// ========== STATIC FILES ==========

app.use(express.static(path.join(__dirname), {
  index: ['index.html']
}));

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.get('/admin', (req, res) => {
  res.sendFile(path.join(__dirname, 'admin.html'));
});

app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api/')) {
    return next();
  }
  
  const filePath = path.join(__dirname, 'index.html');
  if (fs.existsSync(filePath)) {
    return res.sendFile(filePath);
  }
  
  next();
});

// ========== ERROR HANDLING ==========

app.use((err, req, res, next) => {
  console.error('🚨 خطأ:', err.message);
  res.status(500).json({ error: 'خطأ في الخادم' });
});

app.use((req, res) => {
  res.status(404).json({ error: 'المسار غير موجود' });
});

// ========== STARTUP ==========

async function startServer() {
  try {
    // تهيئة قاعدة البيانات عند بدء التشغيل
    await initializeDB();
    
    // حذف الطلبات القديمة عند بدء التشغيل
    console.log('🔄 فحص الطلبات القديمة عند بدء التشغيل...');
    await deleteOldOrders();
    
    console.log('✅ الخادم جاهز للعمل');
  } catch (error) {
    console.error('❌ خطأ في بدء التشغيل:', error.message);
  }
}

// ========== EXPORT ==========

if (process.env.VERCEL) {
  console.log('🚀 تشغيل على Vercel');
  // تشغيل التهيئة في الخلفية
  startServer().catch(console.error);
} else {
  const PORT = process.env.PORT || 5000;
  app.listen(PORT, async () => {
    console.log(`🚀 الخادم يعمل: http://localhost:${PORT}`);
    await startServer();
  });
}

module.exports = app;