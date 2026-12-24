const path = require('path');
const express = require('express');
const app = express();

const PORT = 3000;

app.get('/Generator/index.html', (req, res) => {
  res.sendFile(path.join(__dirname, 'dist', 'editor.html'));
});
app.use(express.static(path.join(__dirname, 'dist')));
app.use('/assets', express.static(path.join(__dirname, 'assets')));

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'dist', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`Frontend server is running on http://localhost:${PORT}`);
});
