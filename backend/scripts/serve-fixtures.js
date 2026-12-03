// Dev helper: serves the fake company sites on a fixed port (default 8099) for manual/batch demos.
import http from 'node:http';
import { startSite } from '../test/fixtures/site.js';
const port = Number(process.env.PORT || 8099);
const site = await startSite();
http.createServer((req, res) => { const r = http.request({ host: '127.0.0.1', port: site.server.address().port, path: req.url, method: req.method, headers: req.headers }, (p) => { res.writeHead(p.statusCode, p.headers); p.pipe(res); }); req.pipe(r); }).listen(port, () => console.log(`fixture sites on http://localhost:${port}/acme/ and /globex/`));
