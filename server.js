require('dotenv').config();
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const { pool, init } = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'anopriev-fit-secret-change-me';

// Безопасная инициализация Telegram-бота (не роняет сервер при ошибке библиотеки)
let bot = null;
try {
  const TelegramBot = require('node-telegram-bot-api');
  if (process.env.TELEGRAM_BOT_TOKEN) {
    bot = new TelegramBot(process.env.TELEGRAM_BOT_TOKEN, { polling: false });
    console.log('🤖 Telegram-бот подключен');
  }
} catch (e) {
  console.log('⚠️ Telegram-бот отключен:', e.message);
}

app.use(express.json({ limit: '2mb' }));
app.use(express.static(__dirname));
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'index.html')));

/* ============ UPLOAD CONFIG ============ */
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
  limits: { fileSize: 50 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (!/^(image|audio|video)\//.test(file.mimetype)) {
      return cb(new Error('Разрешены только изображения, аудио и видео'));
    }
    cb(null, true);
  }
});

/* ============ SEED ============ */
async function seed() {
  try {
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

    // Стартовая статья
    const { rows: existingPosts } = await pool.query('SELECT COUNT(*)::int AS n FROM posts');
    if (existingPosts[0].n === 0) {
      await pool.query(
        `INSERT INTO posts (title, meta, content, cover_url, author_id, created_at)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        ['Немного фактов обо мне', 'Пост-знакомство', 'Я — фитнес-наставник, который помогает прийти к результату через осознанный подход.', '', trainerId, Date.now()]
      );
      console.log('📝 Добавлена стартовая статья');
    }

    // Сертификаты (5 шт.)
    const { rows: existingCerts } = await pool.query('SELECT COUNT(*)::int AS n FROM certificates');
    if (existingCerts[0].n === 0) {
      const certs = [
        { title: 'Сертификат FPA', url: '/photos/cert-1.jpg' },
        { title: 'Сертификат NSCA', url: '/photos/cert-2.jpg' },
        { title: 'Диплом о профессиональной переподготовке', url: '/photos/cert-3.jpg' },
        { title: 'Сертификат по функциональному тренингу', url: '/photos/cert-4.jpg' },
        { title: 'Сертификат по нутрициологии', url: '/photos/cert-5.jpg' }
      ];
      for (const c of certs) {
        await pool.query(
          'INSERT INTO certificates (title, image_url, created_at) VALUES ($1, $2, $3)',
          [c.title, c.url, Date.now()]
        );
      }
      console.log('🏅 Добавлены 5 сертификатов');
    }

        // Кейсы «До/После»
    const { rows: existingTrans } = await pool.query('SELECT COUNT(*)::int AS n FROM transformations');
    if (existingTrans[0].n === 0) {
      // Кейс 1: Влад
      const vladDesc = `Пришёл набрать массу. Ушёл мастером спорта.

Влад. 10 месяцев работы.

Составили программу под него, подкрутили питание, начали работать.

А потом в процессе он загорелся идеей - выступить по строгому подъёму на бицепс.
Не просто попробовать, а взять разряд.

Перестроили тренировки. Поменяли акценты. Работали под конкретный результат.

Итог - мастер спорта. С первой попытки.

Вот что мне нравится в работе с людьми. Человек приходит с одной целью, а уходит с результатом, о котором даже не мечтал.

Растёт не только тело - растут амбиции.`;

      const vladMedia = [
        { url: '/photos/vlad-1.jpg', type: 'image' },
        { url: '/photos/vlad-2.jpg', type: 'image' },
        { url: '/photos/vlad-3.jpg', type: 'image' }
      ];

      await pool.query(
        `INSERT INTO transformations (client_name, photo_before, photo_after, review_text, description, media, user_id, created_at)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8)`,
        [
          'Влад — мастер спорта',
          '/photos/vlad-1.jpg',
          '/photos/vlad-2.jpg',
          '',
          vladDesc,
          JSON.stringify(vladMedia),
          trainerId,
          Date.now() - 1000
        ]
      );

      // Кейс 2: Платье
      const dressDesc = `ПЛАТЬЕ ПРИШЛОСЬ УШИВАТЬ. ПЛАН БЫЛ ПРОСТО «ВЛЕЗТЬ» 😏

девушка приходит ко мне за 3 месяца до свадьбы
запрос максимально жизненный: - «хочу влезть в платье»

———

что по факту?

платье в талии НЕ сходится
срок - 3 месяца
рядом муж (тоже тренируется, но тут больше как группа поддержки 😄)

главный герой - она

———

что делали:

— силовые 2–3 раза в неделю
— питание (да, не идеально, да, местами косячили - как все живые люди)
— регулярность (самое скучное и самое важное)

без магии
без «секретных методик из Тибета»

———

результат?

план ВЫПОЛНИЛИ
…и даже перевыполнили 🤯

— в талии ушло столько, что платье пришлось УШИВАТЬ
— тело в целом подтянулось
— визуально - другой человек

———

и вот здесь самый интересный момент:

она не делала ничего сверхъестественного

она:

— ходила на тренировки
— старалась держать питание
— не сливалась на второй неделе

ВСЁ

———

это я к чему?

90% людей думают, что результат - это что-то сложное
какой-то особый план, особая диета, особая программа

а по факту:

Результат = нормальный план + контроль + доведение до конца

———

свадьбу сыграли
она довольна,
муж доволен
я тоже 😄

———

если есть конкретный результат, который ты хочешь - вопрос не в том, возможно или нет

вопрос в том:

доведёшь ли до конца?`;

      const dressMedia = [
        { url: '/photos/wedding-1.jpg', type: 'image' },
        { url: '/photos/wedding-video.mp4', type: 'video' },
        { url: '/photos/wedding-audio-1.ogg', type: 'audio' },
        { url: '/photos/wedding-audio-2.ogg', type: 'audio' }
      ];

      await pool.query(
        `INSERT INTO transformations (client_name, photo_before, photo_after, review_text, description, media, user_id, created_at)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8)`,
        [
          'Платье пришлось ушивать',
          '/photos/wedding-1.jpg',
          '',
          '',
          dressDesc,
          JSON.stringify(dressMedia),
          trainerId,
          Date.now()
        ]
      );
    }
  } catch (err) {
  }
}

/* ============ AUTH MIDDLEWARE ============ */
function authOptional(req, res, next) {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!token) return next();
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    pool.query('SELECT id, email, name, phone, role, created_at FROM users WHERE id = $1', [payload.id])
      .then(({ rows }) => { req.user = rows[0] || null; next(); })
      .catch(next);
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

/* ============ AUTH ROUTES ============ */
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
    const { rows } = await pool.query('SELECT * FROM users WHERE LOWER(email) = LOWER($1)', [(email || '').trim()]);
    const user = rows[0];
    if (!user || !bcrypt.compareSync(password, user.password_hash)) {
      return res.status(401).json({ error: 'Неверный email или пароль' });
    }
    res.json({ token: signToken(user), user: publicUser(user) });
  } catch (e) { next(e); }
});

app.get('/api/auth/me', authRequired, (req, res) => res.json({ user: publicUser(req.user) }));

/* ============ POSTS ============ */
const POSTS_SELECT = `
  SELECT p.id, p.title, p.meta, p.content, p.cover_url, p.media, p.created_at, u.name AS author_name,
         COALESCE(l.cnt, 0)::int AS likes_count, COALESCE(c.cnt, 0)::int AS comments_count,
         EXISTS(SELECT 1 FROM likes WHERE post_id = p.id AND user_id = $1) AS liked_by_me
  FROM posts p LEFT JOIN users u ON u.id = p.author_id
  LEFT JOIN (SELECT post_id, COUNT(*) AS cnt FROM likes GROUP BY post_id) l ON l.post_id = p.id
  LEFT JOIN (SELECT post_id, COUNT(*) AS cnt FROM comments GROUP BY post_id) c ON c.post_id = p.id
`;

function mapPost(row) {
  return {
    id: row.id, title: row.title, meta: row.meta, content: row.content,
    coverUrl: row.cover_url, media: Array.isArray(row.media) ? row.media : [],
    authorName: row.author_name, createdAt: Number(row.created_at),
    likesCount: row.likes_count, commentsCount: row.comments_count, likedByMe: row.liked_by_me
  };
}

app.get('/api/posts', authOptional, async (req, res, next) => {
  try {
    const uid = req.user ? req.user.id : null;
    const { rows } = await pool.query(POSTS_SELECT + ' ORDER BY p.created_at DESC', [uid]);
    res.json({ posts: rows.map(mapPost) });
  } catch (e) { next(e); }
});

app.post('/api/posts', authRequired, trainerOnly, upload.array('files', 10), async (req, res, next) => {
  try {
    const { title, meta, content, coverUrl } = req.body || {};
    if (!title || !content) return res.status(400).json({ error: 'Заполните заголовок и текст' });

    const files = req.files || [];
    const media = files.map(f => ({
      url: '/uploads/' + f.filename,
      type: f.mimetype.startsWith('image') ? 'image' : (f.mimetype.startsWith('video') ? 'video' : 'audio')
    }));

    let finalCover = (coverUrl || '').trim();
    if (!finalCover && media.length) {
      const firstImg = media.find(m => m.type === 'image');
      if (firstImg) finalCover = firstImg.url;
    }

    const { rows } = await pool.query(
      `INSERT INTO posts (title, meta, content, cover_url, media, author_id, created_at)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7) RETURNING id`,
      [title.trim(), (meta || '').trim(), content.trim(), finalCover, JSON.stringify(media), req.user.id, Date.now()]
    );
    const { rows: full } = await pool.query(POSTS_SELECT + ' WHERE p.id = $2', [req.user.id, rows[0].id]);
    res.json({ post: mapPost(full[0]) });
  } catch (e) { next(e); }
});

app.post('/api/posts/:id/like', authRequired, async (req, res, next) => {
  try {
    const postId = +req.params.id;
    const { rowCount } = await pool.query('DELETE FROM likes WHERE post_id = $1 AND user_id = $2', [postId, req.user.id]);
    let liked;
    if (rowCount > 0) { liked = false; }
    else { await pool.query('INSERT INTO likes (post_id, user_id, created_at) VALUES ($1, $2, $3)', [postId, req.user.id, Date.now()]); liked = true; }
    const { rows: cnt } = await pool.query('SELECT COUNT(*)::int AS n FROM likes WHERE post_id = $1', [postId]);
    res.json({ liked, likesCount: cnt[0].n });
  } catch (e) { next(e); }
});

app.get('/api/posts/:id/comments', async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT c.id, c.text, c.created_at, u.name AS user_name, u.role AS user_role
       FROM comments c JOIN users u ON u.id = c.user_id
       WHERE c.post_id = $1 ORDER BY c.created_at ASC`, [+req.params.id]
    );
    res.json({ comments: rows.map(c => ({ id: c.id, userName: c.user_name, userRole: c.user_role, text: c.text, createdAt: Number(c.created_at) })) });
  } catch (e) { next(e); }
});

app.post('/api/posts/:id/comments', authRequired, async (req, res, next) => {
  try {
    const { text } = req.body || {};
    if (!text || !text.trim()) return res.status(400).json({ error: 'Пустой комментарий' });
    const { rows } = await pool.query(
      `INSERT INTO comments (post_id, user_id, text, created_at) VALUES ($1, $2, $3, $4) RETURNING id, text, created_at`,
      [+req.params.id, req.user.id, text.trim(), Date.now()]
    );
    res.json({ comment: { id: rows[0].id, userName: req.user.name, userRole: req.user.role, text: rows[0].text, createdAt: Number(rows[0].created_at) } });
  } catch (e) { next(e); }
});

/* ============ BOOKINGS ============ */
app.post('/api/bookings', authOptional, async (req, res, next) => {
  try {
    const { name, phone, email, goal, price, preferredTime, message } = req.body || {};
    if (!name || !phone) return res.status(400).json({ error: 'Укажите имя и телефон' });
    const digits = String(phone).replace(/\D/g, '');
    if (digits.length < 10) return res.status(400).json({ error: 'Проверьте номер телефона' });

    await pool.query(
      `INSERT INTO bookings (name, phone, email, goal, price, preferred_time, message, user_id, status, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'new', $9)`,
      [name.trim(), phone.trim(), (email || '').trim(), (goal || '').trim(), (price || '').trim(), (preferredTime || '').trim(), (message || '').trim(), req.user ? req.user.id : null, Date.now()]
    );

    if (bot && process.env.TELEGRAM_CHAT_ID) {
      const text = `🔥 *Новая заявка!*\n👤 ${name}\n📞 ${phone}\n🎯 ${goal}\n💰 ${price}\n⏰ ${preferredTime || '—'}\n💬 ${message || '—'}`;
      bot.sendMessage(process.env.TELEGRAM_CHAT_ID, text, { parse_mode: 'Markdown' }).catch(() => {});
    }

    res.json({ ok: true });
  } catch (e) { next(e); }
});

app.get('/api/bookings', authRequired, trainerOnly, async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT b.*, u.name AS user_name FROM bookings b LEFT JOIN users u ON u.id = b.user_id ORDER BY b.created_at DESC`
    );
    res.json({
      bookings: rows.map(b => ({
        id: b.id, name: b.name, phone: b.phone, email: b.email, goal: b.goal, price: b.price,
        preferredTime: b.preferred_time, message: b.message, status: b.status, userId: b.user_id, createdAt: Number(b.created_at)
      }))
    });
  } catch (e) { next(e); }
});

app.get('/api/my-bookings', authRequired, async (req, res, next) => {
  try {
    const { rows } = await pool.query(`SELECT * FROM bookings WHERE user_id = $1 ORDER BY created_at DESC`, [req.user.id]);
    res.json({
      bookings: rows.map(b => ({
        id: b.id, name: b.name, phone: b.phone, goal: b.goal, price: b.price,
        preferredTime: b.preferred_time, message: b.message, status: b.status, createdAt: Number(b.created_at)
      }))
    });
  } catch (e) { next(e); }
});

app.patch('/api/bookings/:id', authRequired, trainerOnly, async (req, res, next) => {
  try {
    const { status } = req.body || {};
    if (!['new', 'called', 'done', 'cancelled'].includes(status)) return res.status(400).json({ error: 'Неверный статус' });
    await pool.query('UPDATE bookings SET status = $1 WHERE id = $2', [status, +req.params.id]);
    res.json({ ok: true });
  } catch (e) { next(e); }
});

app.delete('/api/bookings/:id', authRequired, trainerOnly, async (req, res, next) => {
  try {
    await pool.query('DELETE FROM bookings WHERE id = $1', [+req.params.id]);
    res.json({ ok: true });
  } catch (e) { next(e); }
});

/* ============ PROGRESS ============ */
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
    res.json({
      entries: rows.map(e => ({
        id: e.id, userId: e.user_id, userName: e.user_name, weight: e.weight,
        chest: e.chest, waist: e.waist, hips: e.hips, notes: e.notes, createdAt: Number(e.created_at)
      }))
    });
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

/* ============ TRANSFORMATIONS (До/После с несколькими файлами) ============ */
app.get('/api/transformations', async (req, res, next) => {
  try {
    const { rows } = await pool.query('SELECT * FROM transformations ORDER BY created_at DESC');
    res.json({
      transformations: rows.map(t => {
        let media = Array.isArray(t.media) ? t.media : [];
        if (!media.length) {
          if (t.photo_before) media.push({ url: t.photo_before, type: 'image' });
          if (t.photo_after) media.push({ url: t.photo_after, type: 'image' });
          if (t.review_media) media.push({ url: t.review_media, type: t.review_media_type || 'audio' });
        }
        return {
          id: t.id,
          clientName: t.client_name,
          photoBefore: t.photo_before,
          photoAfter: t.photo_after,
          reviewText: t.review_text,
          description: t.description || '',
          media,
          createdAt: Number(t.created_at)
        };
      })
    });
  } catch (e) { next(e); }
});

app.post('/api/transformations', authRequired, upload.array('files', 10), async (req, res, next) => {
  try {
    const { clientName, reviewText, description } = req.body || {};
    const files = req.files || [];
    if (!files.length) return res.status(400).json({ error: 'Загрузите хотя бы один файл (фото, аудио или видео)' });

    const media = files.map(f => ({
      url: '/uploads/' + f.filename,
      type: f.mimetype.startsWith('image') ? 'image' : (f.mimetype.startsWith('video') ? 'video' : 'audio')
    }));
    const images = media.filter(m => m.type === 'image');
    const beforeUrl = images[0] ? images[0].url : '';
    const afterUrl = images[1] ? images[1].url : '';

    await pool.query(
      `INSERT INTO transformations (client_name, photo_before, photo_after, review_text, description, media, user_id, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [clientName || req.user.name, beforeUrl, afterUrl, reviewText || '', description || '', JSON.stringify(media), req.user.id, Date.now()]
    );
    res.json({ ok: true });
  } catch (e) { next(e); }
});

/* ============ CERTIFICATES (Сертификаты) ============ */
app.get('/api/certificates', async (req, res, next) => {
  try {
    const { rows } = await pool.query('SELECT * FROM certificates ORDER BY created_at DESC');
    res.json({
      certificates: rows.map(c => ({ id: c.id, title: c.title, imageUrl: c.image_url, createdAt: Number(c.created_at) }))
    });
  } catch (e) { next(e); }
});

app.post('/api/certificates', authRequired, trainerOnly, upload.single('image'), async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Загрузите изображение сертификата' });
    const title = (req.body.title || '').trim();
    const url = '/uploads/' + req.file.filename;
    await pool.query(
      `INSERT INTO certificates (title, image_url, created_at) VALUES ($1, $2, $3)`,
      [title, url, Date.now()]
    );
    res.json({ ok: true });
  } catch (e) { next(e); }
});

app.delete('/api/certificates/:id', authRequired, trainerOnly, async (req, res, next) => {
  try {
    await pool.query('DELETE FROM certificates WHERE id = $1', [+req.params.id]);
    res.json({ ok: true });
  } catch (e) { next(e); }
});

/* ============ UPLOAD (для обложек статей) ============ */
app.post('/api/upload', authRequired, (req, res) => {
  upload.single('image')(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.message });
    if (!req.file) return res.status(400).json({ error: 'Файл не получен' });
    res.json({ url: '/uploads/' + req.file.filename });
  });
});

/* ============ 404 & ERROR HANDLER ============ */
app.use('/api', (req, res) => {
  res.status(404).json({ error: `Маршрут API не найден: ${req.method} ${req.originalUrl}` });
});

app.use((err, req, res, next) => {
  console.error('Global Server Error:', err);
  res.status(500).json({ error: 'Внутренняя ошибка сервера' });
});

/* ============ START ============ */
(async () => {
  try {
    await init();
    await seed();
    app.listen(PORT, () => {
      console.log(`\n✅ Сервер: http://localhost:${PORT}\n`);
    });
  } catch (e) {
    console.error('❌ Не удалось запустить сервер:', e);
    process.exit(1);
  }
})();