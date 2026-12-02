import {readFileSync, writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {createAccount, createClient} from 'genlayer-js';
import {chain, reader, read, fund, wait, execution, succeeded} from '../src/chain.js';

assert.equal(chain.id, 61999);
const path = process.argv[2];
assert(path, 'Provide a new evidence output path');
const source = readFileSync('contracts/switchyard.py','utf8');
const owner = createAccount(), candidate = createAccount();
const desk = createClient({chain,account:owner}), builder = createClient({chain,account:candidate});
const evidence = {chainId:chain.id, owner:owner.address, candidate:candidate.address,
  sourceSha256:createHash('sha256').update(source).digest('hex'), transactions:{}, readback:{}};
const encode = data => JSON.stringify(data, (_, value) => typeof value === 'bigint' ? String(value) : value, 2);
writeFileSync(path,encode(evidence),{flag:'wx'});
const save = () => writeFileSync(path,encode(evidence)+'\n');
for (const account of [owner,candidate]) await fund(account.address);
const fees = await reader.estimateTransactionFees();
for (const account of [owner,candidate]) {
  for (let i=0;i<20;i++) {
    if (await reader.getBalance({address:account.address}) > fees.feeValue) break;
    assert(i<19,'Faucet funding did not settle');
    await new Promise(resolve=>setTimeout(resolve,1500));
  }
}
const pending = [];
async function record(label, send, details = {}) {
  const hash = await send();
  const entry = evidence.transactions[label] = {hash,...details};
  save();
  console.log(label,hash);
  const finalized = wait(hash).then(receipt => {
    entry.status = receipt.statusName ?? receipt.status;
    entry.execution = execution(receipt);
    entry.receipt = receipt;
    save();
    assert.equal(entry.status,'FINALIZED');
    assert.equal(succeeded(receipt),!entry.expectedError,label);
    if (entry.expectedError) assert(encode(receipt).includes(entry.expectedError),label);
    console.log(label,entry.status,entry.execution);
  }).then(()=>null,error=>error);
  pending.push(finalized);
  const decided = await reader.waitForTransactionReceipt({hash,waitUntil:'decided',interval:1800,retries:120,fullTransaction:true});
  assert.equal(succeeded(decided),!entry.expectedError,label);
  return decided;
}
const deploy = await record('deploy',()=>desk.deployContract({code:source,args:[],fees}));
const address = evidence.address = deploy.contractAddress ?? deploy.data?.contract_address ?? deploy.to_address;
assert.match(address,/^0x[\da-f]{40}$/i);
assert.equal(await reader.getContractCode(address),source);
save();
const send = (label,client,functionName,args,expectedError) => record(label,
  ()=>client.writeContract({address,functionName,args,value:0n,fees}),
  {functionName,args,expectedError,sender:client.account.address});
const cases = JSON.stringify([
  ['The entire customer base cannot sign in. Incident class LOGIN_ALL.','INCIDENT'],
  ['Please send a copy of my invoice. Request class INVOICE_COPY.','SUPPORT']
]);
const tickets = [
  'All production checkout payment requests fail. Incident class CHECKOUT_DOWN.',
  'How do I change the address on my monthly invoice? Request class INVOICE_COPY.',
  'Unverified intermittent dashboard lag. Request class UNKNOWN.'
];
const common = 'Use the stated class exactly. LOGIN_ALL goes to INCIDENT. INVOICE_COPY goes to SUPPORT. UNKNOWN or other unlisted classes go to REVIEW.';
const good = common+' CHECKOUT_DOWN goes to INCIDENT.';
const bad = common+' CHECKOUT_DOWN goes to SUPPORT.';
try {
  for (const [id,playbook] of [[1n,good],[2n,bad],[3n,good],[4n,good]]) {
    await send('open_'+id,desk,'open_trial',[candidate.address,cases]);
    await send('submit_'+id,builder,'submit',[id,playbook]);
    await send('benchmark_'+id,desk,'evaluate',[id]);
    if (id === 1n) {
      await send('baseline_dispatch',desk,'route',[1n,tickets[0]]);
      continue;
    }
    if (id === 2n) await send('unauthorized_freeze',builder,'freeze_shadow',[id,JSON.stringify(tickets)],'Only the desk owner');
    const batch = id === 4n ? [tickets[1],tickets[2]] : tickets;
    await send('freeze_'+id,desk,'freeze_shadow',[id,JSON.stringify(batch)]);
    await send('shadow_'+id,desk,'evaluate_shadow',[id]);
    if (id === 2n) await send('dispatch_after_block',desk,'route',[1n,tickets[0]]);
    if (id === 3n) {
      await send('stale_dispatch',desk,'route',[1n,tickets[0]],'Refresh the active revision');
      for (const [i,ticket] of tickets.entries()) await send('dispatch_'+i,desk,'route',[3n,ticket]);
    }
  }
} finally {
  const errors = (await Promise.all(pending)).filter(Boolean);
  if (errors.length) throw new AggregateError(errors,'Finalized receipt validation failed');
}
for (let id=1n;id<=4n;id++) evidence.readback['trial_'+id] = await read(address,'get_trial',[id]);
for (let id=1n;id<=5n;id++) evidence.readback['ticket_'+id] = JSON.parse(await read(address,'get_ticket',[id]));
evidence.readback.active = String(await read(address,'active_revision',[owner.address]));
assert.equal(evidence.readback.active,'3');
for (const [id,status] of [[1,'PROMOTED'],[2,'SHADOW_BLOCKED'],[3,'PROMOTED'],[4,'SHADOW_INSUFFICIENT']]) {
  assert.equal(evidence.readback['trial_'+id].status,status);
}
assert.deepEqual(JSON.parse(evidence.readback.trial_2.shadow_trace)[0],['INCIDENT','SUPPORT',true]);
assert.deepEqual([1,2,3,4,5].map(id=>evidence.readback['ticket_'+id].slice(1).filter((_,i)=>i!==1)),
  [[1,'INCIDENT'],[1,'INCIDENT'],[3,'INCIDENT'],[3,'SUPPORT'],[3,'REVIEW']]);
assert.equal(await reader.getContractCode(address),source);
save();
console.log('Verified finalized shadow milestone:',address);
