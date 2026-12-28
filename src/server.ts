import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = process.env.PORT || 3000;

// 静的ファイルの提供
app.use(express.static(path.join(__dirname, '../prototype')));
app.use(express.json());

// API: データディレクトリの一覧
app.get('/api/data/dates', (req, res) => {
  const dataDir = path.join(__dirname, '../data/env');
  try {
    const files = fs.readdirSync(dataDir)
      .filter(f => f.endsWith('.json'))
      .sort()
      .reverse();
    res.json({ dates: files.map(f => f.replace('.json', '')) });
  } catch (err) {
    res.status(500).json({ error: 'Failed to read data' });
  }
});

// API: 特定日付のデータを取得
app.get('/api/data/:date', (req, res) => {
  const dataPath = path.join(__dirname, '../data/env', `${req.params.date}.json`);
  try {
    const data = fs.readFileSync(dataPath, 'utf-8');
    res.json(JSON.parse(data));
  } catch (err) {
    res.status(404).json({ error: 'Data not found' });
  }
});

// ホームページ
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, '../prototype/dist/standalone/index.html'));
});

app.listen(Number(PORT), '127.0.0.1', () => {
  console.log(`Server running at http://localhost:${PORT}`);
});
