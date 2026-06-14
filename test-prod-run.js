const { spawn } = require('child_process');
const fetch = require('node-fetch');

const serverProcess = spawn('node', ['dist/server.cjs'], {
  env: { ...process.env, process: 'production', PORT: '3000' }
});

let serverOutput = '';
serverProcess.stdout.on('data', (data) => { serverOutput += data.toString(); });
serverProcess.stderr.on('data', (data) => { serverOutput += data.toString(); });

setTimeout(async () => {
  try {
    const res = await fetch('http://localhost:3000/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'test@example.com', password: 'password', name: 'Tester' })
    });
    console.log('Status:', res.status);
    const text = await res.text();
    console.log('Body:', text);
  } catch(e) {
    console.error("Test fetch failed:", e.message);
  }
  serverProcess.kill();
  console.log('Server Output:', serverOutput);
}, 2000);
