require('dotenv').config();
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const path = require('path');
const fs = require('fs');
const multer = require('multer');

// Безопасная инициализация бота
let bot = null;
try {
  const TelegramBot = require('node-telegram-bot-api');
  if (process.env.TELEGRAM_BOT_TOKEN) {
    bot = new TelegramBot(process.env.TELEGRAM_BOT_TOKEN, { polling: false });
    console.log('🤖 Telegram-бот успешно подключен');
  }
} catch (e) {
  console.log('⚠️ Telegram-бот отключен (ошибка библиотеки):', e.message);
}

const { pool, init } = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'anopriev-fit-secret-change-me';

app.use(express.json({ limit: '2mb' }));
app.use(express.static(__dirname));
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'index.html')));

/* ================================================================
   UPLOAD CONFIG
================================================================ */
const UPLOAD_DIR = path.join(__dirname, 'uploads');
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR);
app.use('/uploads', express.static(UPLOAD_DIR));

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_DIR),
  filename: (req, file, cb) => {
    const ext = (path.extname(file.originalname) || '.jpg').toLowerCase();
    const name = Date.now() + '-' + Math.random().toString(36).slice(2, 9) + ext;
    cb(null, name);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 50 * 1024 * 1024 }, // Увеличили до 50 МБ для видео
  fileFilter: (req, file, cb) => {
    if (!/^(image|audio|video)\//.test(file.mimetype)) {
      return cb(new Error('Разрешены только изображения, аудио и видео'));
    }
    cb(null, true);
  }
});

/* ================================================================
   SEED
================================================================ */
async function seed() {
  const { rows: trainers } = await pool.query("SELECT id FROM users WHERE role = 'trainer' LIMIT 1");
  let trainerId;

  if (trainers.length === 0) {
    const hash = bcrypt.hashSync('trainer123', 10);
    const { rows } = await pool.query(
      `INSERT INTO users (email, password_hash, name, phone, role, created_at)
       VALUES ($1, $2, $3, $4, 'trainer', $5) RETURNING id`,
      ['sergey@anopriev.fit', hash, 'Сергей Аноприев', '+7 (999) 123-45-67', Date.now()]
    );
    trainerId = rows[0].id;
    console.log('👤 Создан аккаунт тренера: sergey@anopriev.fit / trainer123');
  } else {
    trainerId = trainers[0].id;
  }

  const { rows: existing } = await pool.query('SELECT COUNT(*)::int AS n FROM posts');
  if (existing[0].n === 0) {
    await pool.query(
      `INSERT INTO posts (title, meta, content, cover_url, author_id, created_at)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      ['Немного фактов обо мне', '14 марта 2026 · Пост-знакомство', 'Я - фитнес-наставник, который помогает прийти к результату через осознанный подход...', '', trainerId, Date.now()]
    );
  }
}

/* ================================================================
   AUTH MIDDLEWARE
================================================================ */
function authOptional(req, res, next) {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!token) return next();
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    pool.query('SELECT id, email, name, phone, role, created_at FROM users WHERE id = $1', [payload.id])
      .then(({ rows }) => {
        req.user = rows[0] || null;
        next();
      }).catch(next);
  } catch (e) { next(); }
}

function authRequired(req, res, next) {
  authOptional(req, res, () => {
    if (!req.user) return res.status(401).json({ error: 'Требуется авторизация' });
    next();
  });
}

function trainerOnly(req, res, next) {
  if (!req.user || req.user.role !== 'trainer') {
    return res.status(403).json({ error: 'Доступно только тренеру' });
  }
  next();
}

function signToken(user) {
  return jwt.sign({ id: user.id, role: user.role }, JWT_SECRET, { expiresIn: '30d' });
}
function publicUser(u) {
  return { id: u.id, name: u.name, email: u.email, phone: u.phone, role: u.role, createdAt: u.created_at };
}

/* ================================================================
   AUTH
================================================================ */
app.post('/api/auth/register', async (req, res, next) => {
  try {
    const { email, password, name, phone } = req.body || {};
    if (!email || !password || !name) return res.status(400).json({ error: 'Заполните имя, email и пароль' });
    const { rows: existing } = await pool.query('SELECT id FROM users WHERE LOWER(email) = LOWER($1)', [email.trim()]);
    if (existing.length) return res.status(409).json({ error: 'Пользователь уже существует' });

    const hash = bcrypt.hashSync(password, 10);
    const { rows } = await pool.query(
      `INSERT INTO users (email, password_hash, name, phone, role, created_at)
       VALUES ($1, $2, $3, $4, 'client', $5) RETURNING *`,
      [email.trim(), hash, name.trim(), (phone || '').trim(), Date.now()]
    );
    res.json({ token: signToken(rows[0]), user: publicUser(rows[0]) });
  } catch (e) { next(e); }
});

app.post('/api/auth/login', async (req, res, next) => {
  try {
    const { email, password } = req.body || {};
    const { rows } = await pool.query('SELECT * FROM users WHERE LOWER(email) = LOWER($1)', [email.trim()]);
    const user = rows[0];
    if (!user || !bcrypt.compareSync(password, user.password_hash)) {
      return res.status(401).json({ error: 'Неверный email или пароль' });
    }
    res.json({ token: signToken(user), user: publicUser(user) });
  } catch (e) { next(e); }
});

app.get('/api/auth/me', authRequired, (req, res) => res.json({ user: publicUser(req.user) }));

/* ================================================================
   POSTS
================================================================ */
const POSTS_SELECT = `
  SELECT p.id, p.title, p.meta, p.content, p.cover_url, p.created_at, u.name AS author_name,
         COALESCE(l.cnt, 0)::int AS likes_count, COALESCE(c.cnt, 0)::int AS comments_count,
         EXISTS(SELECT 1 FROM likes WHERE post_id = p.id AND user_id = $1) AS liked_by_me
  FROM posts p LEFT JOIN users u ON u.id = p.author_id
  LEFT JOIN (SELECT post_id, COUNT(*) AS cnt FROM likes GROUP BY post_id) l ON l.post_id = p.id
  LEFT JOIN (SELECT post_id, COUNT(*) AS cnt FROM comments GROUP BY post_id) c ON c.post_id = p.id
`;
function mapPost(row) {
  return { id: row.id, title: row.title, meta: row.meta, content: row.content, coverUrl: row.cover_url, authorName: row.author_name, createdAt: Number(row.created_at), likesCount: row.likes_count, commentsCount: row.comments_count, likedByMe: row.liked_by_me };
}

app.get('/api/posts', authOptional, async (req, res, next) => {
  try {
    const uid = req.user ? req.user.id : null;
    const { rows } = await pool.query(POSTS_SELECT + ' ORDER BY p.created_at DESC', [uid]);
    res.json({ posts: rows.map(mapPost) });
  } catch (e) { next(e); }
});

app.post('/api/posts', authRequired, trainerOnly, async (req, res, next) => {
  try {
    const { title, meta, content, coverUrl } = req.body || {};
    const { rows } = await pool.query(`INSERT INTO posts (title, meta, content, cover_url, author_id, created_at) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`, [title.trim(), (meta || '').trim(), content.trim(), (coverUrl || '').trim(), req.user.id, Date.now()]);
    const { rows: full } = await pool.query(POSTS_SELECT + ' WHERE p.id = $2', [req.user.id, rows[0].id]);
    res.json({ post: mapPost(full[0]) });
  } catch (e) { next(e); }
});

app.post('/api/posts/:id/like', authRequired, async (req, res, next) => {
  try {
    const postId = +req.params.id;
    const { rowCount } = await pool.query('DELETE FROM likes WHERE post_id = $1 AND user_id = $2', [postId, req.user.id]);
    let liked;
    if (rowCount > 0) { liked = false; } else { await pool.query('INSERT INTO likes (post_id, user_id, created_at) VALUES ($1, $2, $3)', [postId, req.user.id, Date.now()]); liked = true; }
    const { rows: cnt } = await pool.query('SELECT COUNT(*)::int AS n FROM likes WHERE post_id = $1', [postId]);
    res.json({ liked, likesCount: cnt[0].n });
  } catch (e) { next(e); }
});

app.get('/api/posts/:id/comments', async (req, res, next) => {
  try {
    const { rows } = await pool.query(`SELECT c.id, c.text, c.created_at, u.name AS user_name, u.role AS user_role FROM comments c JOIN users u ON u.id = c.user_id WHERE c.post_id = $1 ORDER BY c.created_at ASC`, [+req.params.id]);
    res.json({ comments: rows.map(c => ({ id: c.id, userName: c.user_name, userRole: c.user_role, text: c.text, createdAt: Number(c.created_at) })) });
  } catch (e) { next(e); }
});

app.post('/api/posts/:id/comments', authRequired, async (req, res, next) => {
  try {
    const { text } = req.body || {};
    const { rows } = await pool.query(`INSERT INTO comments (post_id, user_id, text, created_at) VALUES ($1, $2, $3, $4) RETURNING id, text, created_at`, [+req.params.id, req.user.id, text.trim(), Date.now()]);
    res.json({ comment: { id: rows[0].id, userName: req.user.name, userRole: req.user.role, text: rows[0].text, createdAt: Number(rows[0].created_at) } });
  } catch (e) { next(e); }
});



/* ================================================================
   PROGRESS DIARY
================================================================ */
app.get('/api/progress', authRequired, async (req, res, next) => {
  try {
    let query = 'SELECT p.*, u.name AS user_name FROM progress_entries p JOIN users u ON u.id = p.user_id';
    let params = [];
    if (req.user.role !== 'trainer') {
      query += ' WHERE p.user_id = $1';
      params.push(req.user.id);
    }
    query += ' ORDER BY p.created_at DESC';
    const { rows } = await pool.query(query, params);
    res.json({ entries: rows.map(e => ({ id: e.id, userId: e.user_id, userName: e.user_name, weight: e.weight, chest: e.chest, waist: e.waist, hips: e.hips, notes: e.notes, createdAt: Number(e.created_at) })) });
  } catch (e) { next(e); }
});

app.post('/api/progress', authRequired, async (req, res, next) => {
  try {
    const { weight, chest, waist, hips, notes, targetUserId } = req.body || {};
    const userId = (req.user.role === 'trainer' && targetUserId) ? targetUserId : req.user.id;
    await pool.query(
      `INSERT INTO progress_entries (user_id, weight, chest, waist, hips, notes, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [userId, weight || null, chest || null, waist || null, hips || null, (notes || '').trim(), Date.now()]
    );
    res.json({ ok: true });
  } catch (e) { next(e); }
});

/* ================================================================
   TRANSFORMATIONS
================================================================ */
app.get('/api/transformations', async (req, res, next) => {
  try {
    const { rows } = await pool.query('SELECT * FROM transformations ORDER BY created_at DESC');
    res.json({ transformations: rows.map(t => ({
      id: t.id, clientName: t.client_name, photoBefore: t.photo_before, photoAfter: t.photo_after,
      reviewText: t.review_text, reviewMedia: t.review_media, reviewMediaType: t.review_media_type,
      createdAt: Number(t.created_at)
    })) });
  } catch (e) { next(e); }
});

app.post('/api/transformations', authRequired, upload.fields([
  { name: 'before', maxCount: 1 }, 
  { name: 'after', maxCount: 1 },
  { name: 'reviewMedia', maxCount: 1 }
]), async (req, res, next) => {
  try {
    const { clientName, reviewText } = req.body;
    if (!req.files['before'] || !req.files['after']) {
      return res.status(400).json({ error: 'Загрузите оба фото (до и после)' });
    }
    const beforeUrl = '/uploads/' + req.files['before'][0].filename;
    const afterUrl = '/uploads/' + req.files['after'][0].filename;

    let mediaUrl = '', mediaType = '';
    if (req.files['reviewMedia']) {
      mediaUrl = '/uploads/' + req.files['reviewMedia'][0].filename;
      mediaType = req.files['reviewMedia'][0].mimetype.startsWith('video') ? 'video' : 'audio';
    }

    await pool.query(
      `INSERT INTO transformations (client_name, photo_before, photo_after, review_text, review_media, review_media_type, user_id, created_at) 
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [clientName || req.user.name, beforeUrl, afterUrl, reviewText || '', mediaUrl, mediaType, req.user.id, Date.now()]
    );
    res.json({ ok: true });
  } catch (e) { next(e); }
});

/* ================================================================
   UPLOAD (для статей)
================================================================ */
app.post('/api/upload', authRequired, (req, res, next) => {
  upload.single('image')(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.message });
    if (!req.file) return res.status(400).json({ error: 'Файл не получен' });
    res.json({ url: '/uploads/' + req.file.filename });
  });
});

/* ================================================================
   BOOKINGS
================================================================ */
app.post('/api/bookings', authOptional, async (req, res, next) => {
  try {
    const { name, phone, email, goal, preferredTime, message, price } = req.body || {};
    if (!name || !phone) return res.status(400).json({ error: 'Укажите имя и телефон' });
    
    await pool.query(
      `INSERT INTO bookings (name, phone, email, goal, preferred_time, message, price, user_id, status, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'new', $9)`,
      [name.trim(), phone.trim(), (email || '').trim(), (goal || '').trim(), (preferredTime || '').trim(), (message || '').trim(), (price || '').trim(), req.user ? req.user.id : null, Date.now()]
    );

    // Отправка в Telegram
    if (bot && process.env.TELEGRAM_CHAT_ID) {
      const text = `🔥 *Новая заявка на сайте!*\n\n👤 Имя: ${name}\n📞 Телефон: ${phone}\n🎯 Услуга: ${goal}\n💰 Цена: ${price}\n⏰ Время: ${preferredTime || 'не указано'}\n💬 Коммент: ${message || 'нет'}`;
      bot.sendMessage(process.env.TELEGRAM_CHAT_ID, text, { parse_mode: 'Markdown' }).catch(err => console.error('Ошибка Telegram:', err.message));
    }

    res.json({ ok: true });
  } catch (e) { next(e); }
});

// Геттеры 

app.get('/api/my-bookings', authRequired, async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT * FROM bookings WHERE user_id = $1 ORDER BY created_at DESC`,
      [req.user.id]
    );
    res.json({ bookings: rows.map(b => ({ 
      id: b.id, name: b.name, phone: b.phone, goal: b.goal, price: b.price, 
      preferredTime: b.preferred_time, message: b.message, status: b.status, createdAt: Number(b.created_at) 
    })) });
  } catch (e) { next(e); }
});

app.get('/api/bookings', authRequired, trainerOnly, async (req, res, next) => {
  try {
    const { rows } = await pool.query(`SELECT b.*, u.name AS user_name FROM bookings b LEFT JOIN users u ON u.id = b.user_id ORDER BY b.created_at DESC`);
    res.json({ bookings: rows.map(b => ({ id: b.id, name: b.name, phone: b.phone, email: b.email, goal: b.goal, preferredTime: b.preferred_time, message: b.message, status: b.status, userId: b.user_id, createdAt: Number(b.created_at) })) });
  } catch (e) { next(e); }
});

app.patch('/api/bookings/:id', authRequired, trainerOnly, async (req, res, next) => {
  try {
    await pool.query('UPDATE bookings SET status = $1 WHERE id = $2', [req.body.status, +req.params.id]);
    res.json({ ok: true });
  } catch (e) { next(e); }
});

app.delete('/api/bookings/:id', authRequired, trainerOnly, async (req, res, next) => {
  try {
    await pool.query('DELETE FROM bookings WHERE id = $1', [+req.params.id]);
    res.json({ ok: true });
  } catch (e) { next(e); }
});


//-------------------------------------------------------------------
// Если запрос начинается с /api, но маршрут не найден — отдаем понятную ошибку
app.use('/api/*', (req, res) => {
  res.status(404).json({ error: `Маршрут API не найден: ${req.method} ${req.originalUrl}` });
});

app.use((err, req, res, next) => {
  console.error('Global Server Error:', err);
  res.status(500).json({ error: 'Внутренняя ошибка сервера' });
});

(async () => {
  try {
    await init();
    await seed();
    app.listen(PORT, () => console.log(`\n✅ Сервер: http://localhost:${PORT}\n`));
  } catch (e) {
    console.error('❌ Не удалось запустить сервер:', e);
    process.exit(1);
  }
})();