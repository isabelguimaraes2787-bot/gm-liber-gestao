const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');

const publicDir = path.join(__dirname,'../public');
const assets = {
  '/':['index.html','text/html; charset=utf-8'],
  '/index.html':['index.html','text/html; charset=utf-8'],
  '/painel.css':['painel.css','text/css; charset=utf-8'],
  '/painel.js':['painel.js','text/javascript; charset=utf-8'],
  '/cloud.js':['cloud.js','text/javascript; charset=utf-8'],
  '/lembretes.mjs':['lembretes.mjs','text/javascript; charset=utf-8'],
  '/admin.mjs':['admin.mjs','text/javascript; charset=utf-8'],
  '/conta.mjs':['conta.mjs','text/javascript; charset=utf-8'],
  '/recuperacao.mjs':['recuperacao.mjs','text/javascript; charset=utf-8'],
  '/marca.png':['marca.png','image/png']
};
const routes = {
  '/api/config':require('../api/config'),
  '/api/equipe':require('../api/equipe'),
  '/api/rotina-lembretes':require('../api/rotina-lembretes')
};

async function readBody(request) {
  const parts = [];
  let bytes = 0;
  for await (const part of request) {
    bytes += part.length;
    if (bytes > 8192) throw new Error('Requisição muito grande.');
    parts.push(part);
  }
  return JSON.parse(Buffer.concat(parts).toString() || '{}');
}

const port = Number(process.env.PORT || 3000);
process.env.APP_ORIGIN ||= 'http://127.0.0.1:' + port;
http.createServer(async (request,response) => {
  const url = new URL(request.url,'http://localhost');
  if (Object.hasOwn(routes,url.pathname)) {
    response.status = status => { response.statusCode = status; return response; };
    response.json = data => {
      response.setHeader('Content-Type','application/json');
      response.end(JSON.stringify(data));
    };
    if (request.method === 'POST') {
      try { request.body = await readBody(request); }
      catch { return response.status(400).json({error:'Requisição inválida.'}); }
    }
    try { return await routes[url.pathname](request,response); }
    catch { return response.status(500).json({error:'Falha no servidor local.'}); }
  }
  if (request.method !== 'GET' || !Object.hasOwn(assets,url.pathname)) {
    response.writeHead(404).end();
    return;
  }
  try {
    const [file,mime] = assets[url.pathname];
    const contents = await fs.readFile(path.join(publicDir,file));
    response.writeHead(200,{'Content-Type':mime,'Referrer-Policy':'no-referrer'}).end(contents);
  } catch { response.writeHead(500).end(); }
}).listen(port,'127.0.0.1',() => {
  console.log('GM Liber Gestão em http://127.0.0.1:' + port);
});
