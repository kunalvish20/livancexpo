import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
const server=createServer((req,res)=>{
 if(req.url==='/api/health'){res.writeHead(200,{'Content-Type':'application/json'});res.end('{"ok":true}')}
 else{res.writeHead(404);res.end()}
});
server.listen(0,'127.0.0.1');await once(server,'listening');
const port=server.address().port;
const child=spawn(process.execPath,['scripts/wait-for-api.mjs'],{env:{...process.env,PORT:String(port),LIVANCE_DEV_API_WAIT_MS:'2000'},stdio:['ignore','pipe','pipe']});
let out='';child.stdout.on('data',d=>out+=d.toString());child.stderr.on('data',d=>out+=d.toString());
const [code]=await once(child,'close');server.close();
assert.equal(code,0,out);
assert.match(out,/API on port .* is reachable/);
console.log('PASS: dev startup waits for actual API health before launching frontend. Local HTTP mock only.');
