const { Pool } = require('pg');

const useSSL = process.env.DATABASE_SSL === 'true';

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: useSSL ? { rejectUnauthorized: false } : false,
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
});

pool.on('error', err => console.error('PostgreSQL pool error:', err.message));

async function init() {
  const statements = [
    `CREATE TABLE IF NOT EXISTS users (
      id            SERIAL PRIMARY KEY,
      email         VARCHAR(255) UNIQUE NOT NULL,
      password_hash VARCHAR(255) NOT NULL,
      name          VARCHAR(120) NOT NULL,
      phone         VARCHAR(30)  NOT NULL DEFAULT '',
      role          VARCHAR(20)  NOT NULL DEFAULT 'client' CHECK (role IN ('client', 'trainer')),
      created_at    BIGINT NOT NULL
    );`,

        `CREATE TABLE IF NOT EXISTS posts (
      id         SERIAL PRIMARY KEY,
      title      VARCHAR(255) NOT NULL,
      meta       VARCHAR(255) NOT NULL DEFAULT '',
      content    TEXT NOT NULL,
      cover_url  VARCHAR(500) NOT NULL DEFAULT '',
      media      JSONB NOT NULL DEFAULT '[]'::jsonb,
      author_id  INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at BIGINT NOT NULL
    );`,
    `ALTER TABLE posts ADD COLUMN IF NOT EXISTS media JSONB DEFAULT '[]'::jsonb;`,

    `CREATE TABLE IF NOT EXISTS comments (
      id         SERIAL PRIMARY KEY,
      post_id    INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      text       TEXT NOT NULL,
      created_at BIGINT NOT NULL
    );`,

    `CREATE TABLE IF NOT EXISTS likes (
      post_id    INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at BIGINT NOT NULL,
      PRIMARY KEY (post_id, user_id)
    );`,

    `CREATE TABLE IF NOT EXISTS bookings (
      id             SERIAL PRIMARY KEY,
      name           VARCHAR(120) NOT NULL,
      phone          VARCHAR(30)  NOT NULL,
      email          VARCHAR(255) NOT NULL DEFAULT '',
      goal           VARCHAR(120) NOT NULL DEFAULT '',
      price          VARCHAR(50)  DEFAULT '',
      preferred_time VARCHAR(120) NOT NULL DEFAULT '',
      message        TEXT         NOT NULL DEFAULT '',
      user_id        INTEGER REFERENCES users(id) ON DELETE SET NULL,
      status         VARCHAR(20)  NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'called', 'done', 'cancelled')),
      created_at     BIGINT NOT NULL
    );`,
    `ALTER TABLE bookings ADD COLUMN IF NOT EXISTS price VARCHAR(50) DEFAULT '';`,

    `CREATE TABLE IF NOT EXISTS progress_entries (
      id         SERIAL PRIMARY KEY,
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      weight     NUMERIC(5,2),
      chest      NUMERIC(5,2),
      waist      NUMERIC(5,2),
      hips       NUMERIC(5,2),
      notes      TEXT NOT NULL DEFAULT '',
      created_at BIGINT NOT NULL
    );`,

    `CREATE TABLE IF NOT EXISTS transformations (
      id           SERIAL PRIMARY KEY,
      client_name  VARCHAR(120) NOT NULL,
      photo_before VARCHAR(500) NOT NULL DEFAULT '',
      photo_after  VARCHAR(500) NOT NULL DEFAULT '',
      review_text  TEXT NOT NULL DEFAULT '',
      description  TEXT NOT NULL DEFAULT '',
      media        JSONB NOT NULL DEFAULT '[]'::jsonb,
      review_media VARCHAR(500) DEFAULT '',
      review_media_type VARCHAR(50) DEFAULT '',
      user_id      INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at   BIGINT NOT NULL
    );`,
    `ALTER TABLE transformations ADD COLUMN IF NOT EXISTS description TEXT DEFAULT '';`,
    `ALTER TABLE transformations ADD COLUMN IF NOT EXISTS media JSONB DEFAULT '[]'::jsonb;`,
    `ALTER TABLE transformations ADD COLUMN IF NOT EXISTS review_media VARCHAR(500) DEFAULT '';`,
    `ALTER TABLE transformations ADD COLUMN IF NOT EXISTS review_media_type VARCHAR(50) DEFAULT '';`,

    `CREATE TABLE IF NOT EXISTS certificates (
      id         SERIAL PRIMARY KEY,
      title      VARCHAR(255) NOT NULL DEFAULT '',
      image_url  VARCHAR(500) NOT NULL,
      created_at BIGINT NOT NULL
    );`
  ];

  for (const sql of statements) {
    await pool.query(sql);
  }
  console.log('✅ Схема БД готова');
}

async function withTransaction(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

module.exports = { pool, init, withTransaction };