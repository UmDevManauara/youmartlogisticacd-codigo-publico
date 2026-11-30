import {test} from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
const data=JSON.parse(readFileSync(new URL('../docs/teste-api-efeito-6002293.json',import.meta.url),'utf8'));
test('efeito real capturado: edição altera quantidade e reserva mas não finaliza separação',()=>{
 const before=data.before.find((r:{id:number})=>r.id===1479).snapshot;const after=data.after.find((r:{id:number})=>r.id===1486).snapshot;
 assert.equal(before.items[0].quantity,3);assert.equal(after.items[0].quantity,2);
 const stockBefore=data.before.find((r:{id:number})=>r.id===1480).snapshot.inventories[0];const stockAfter=data.after.find((r:{id:number})=>r.id===1487).snapshot.inventories[0];assert.equal(stockAfter.committed_quantity-stockBefore.committed_quantity,-1);assert.equal(stockAfter.total_quantity,stockBefore.total_quantity);
 assert.equal(data.statusResponse[0].status_code,200);assert.equal(after.separate_status,'pending');assert.equal(after.status,'confirmed');assert.equal(after.pending,true);assert.equal(data.after.find((r:{id:number})=>r.id===1488).snapshot.product[0].current_balance,8);
});
