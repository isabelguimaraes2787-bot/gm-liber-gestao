const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const config = require('../api/config');
const publicDir = path.join(__dirname, '../public');
const assets = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/painel.css': ['painel.css', 'text/css; charset=utf-8'],
  '/painel.js': ['painel.js', 'text/javascript; charset=utf-8'],
  '/cloud.js': ['cloud.js', 'text/javascript; charset=utf-8'],
  '/marca.png': ['marca.png', 'image/png']
};

const port = Number(process.env.PORT || 3000);
http.createServer(async (request, response) => {
  const url = new URL(request.url, 'http://localhost');
  if (url.pathname === '/api/config') {
    response.status = status => { response.statusCode = status; return response; };
    response.json = data => {
      response.setHeader('Content-Type', 'application/json');
      response.end(JSON.stringify(data));
    };
    return config(request, response);
  }
  if (request.method !== 'GET' || !Object.hasOwn(assets,url.pathname)) {
    response.writeHead(404).end();
    return;
  }
  try {
    const [file, mime] = assets[url.pathname];
    const contents = await fs.readFile(path.join(publicDir,file));
    response.writeHead(200, {'Content-Type':mime,'Referrer-Policy':'no-referrer'}).end(contents);
  } catch {
    response.writeHead(500).end();
  }
}).listen(port, '127.0.0.1', () => {
  console.log('GM Liber Gestão em http://127.0.0.1:' + port);
});

