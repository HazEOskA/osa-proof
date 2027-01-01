import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
const files=new Map([['/',['index.html','text/html']],['/index.html',['index.html','text/html']],['/style.css',['style.css','text/css']],['/app.mjs',['app.mjs','text/javascript']],['/core.mjs',['core.mjs','text/javascript']],['/solana.mjs',['solana.mjs','text/javascript']],['/data/archive.json',['data/archive.json','application/json']]]);
const server=createServer(async(req,res)=>{
 res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self' https://api.devnet.solana.com; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");res.setHeader('Cache-Control','no-store');
 if(req.method!=='GET'&&req.method!=='HEAD'){res.writeHead(405);res.end();return;}
 const entry=files.get(req.url?.split('?')[0]);if(!entry){res.writeHead(404);res.end('Not found');return;}
 try{const b=await readFile(new URL(entry[0],import.meta.url));res.writeHead(200,{'Content-Type':entry[1]+'; charset=utf-8'});res.end(req.method==='HEAD'?undefined:b);}catch{res.writeHead(500);res.end('Asset unavailable');}
});
server.listen(Number(process.env.PORT??4173),'127.0.0.1',()=>console.log('THE YEAR OF PROOF http://127.0.0.1:'+server.address().port));
