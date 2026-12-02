import {readFileSync, writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {abi} from 'genlayer-js';
import {chain, reader, read} from '../src/chain.js';

const evidence = JSON.parse(readFileSync('evidence/shadow-studionet.json','utf8'));
const {address,owner,sourceSha256,transactions,readback} = evidence;
const source = readFileSync('contracts/switchyard.py','utf8');
assert.equal(chain.id,61999);
assert.equal(evidence.chainId,chain.id);
assert.equal(createHash('sha256').update(source).digest('hex'),sourceSha256);
assert.equal(await reader.getContractCode(address),source);
const entries = Object.entries(transactions);
assert.equal(entries.length,26);
const hashes = entries.map(([, {hash}]) => {
  assert.match(hash,/^0x[0-9a-f]{64}$/i);
  return hash.toLowerCase();
});
assert.equal(new Set(hashes).size,26,'Transaction hashes must be unique');
const expectedRejections = {
  unauthorized_freeze:'Only the desk owner',
  stale_dispatch:'Refresh the active revision'
};
const normalize = value => JSON.parse(JSON.stringify(value,(_, v)=>typeof v === 'bigint' ? String(v) : v));
const audit = {address,chainId:chain.id,sourceSha256,transactions:{},readback:{}};
for (let offset = 0; offset < entries.length; offset += 4) {
  const batch = entries.slice(offset,offset+4);
  const receipts = await Promise.all(batch.map(([, item]) => reader.getTransaction({hash:item.hash})));
  for (const [i,[label,item]] of batch.entries()) verifyReceipt(label,item,receipts[i]);
}
function verifyReceipt(label,item,receipt) {
  assert.equal(receipt.statusName ?? receipt.status,'FINALIZED',label);
  assert.equal(receipt.hash.toLowerCase(),item.hash.toLowerCase(),label);
  const consensus = receipt.result_name ?? receipt.resultName;
  assert.equal(consensus,'MAJORITY_AGREE',label);
  const history = receipt.consensus_history;
  assert.equal(history?.latestDecision?.status,'ACCEPTED',label);
  const round = history.consensus_results?.at(-1);
  assert(round?.status_changes?.includes('ACCEPTED'),label);
  const votes = {AGREE:0,DISAGREE:0,IDLE:0};
  const ballots = Object.entries(receipt.consensus_data?.votes ?? {});
  assert(ballots.length > 0,label);
  assert.equal(new Set(ballots.map(([validator])=>validator.toLowerCase())).size,ballots.length,label);
  for (const [validator, ballot] of ballots) {
    assert.match(validator,/^0x[0-9a-f]{40}$/i,label);
    const vote = String(ballot).toUpperCase();
    assert(Object.hasOwn(votes,vote),`${label}: unknown vote ${vote}`);
    votes[vote]++;
  }
  assert(votes.AGREE > ballots.length / 2,`${label}: no validator majority`);
  const expectedError = Object.hasOwn(expectedRejections,label) ? expectedRejections[label] : undefined;
  assert.equal(item.expectedError,expectedError,label);
  const execution = receipt.txExecutionResultName;
  assert.equal(execution,expectedError ? 'FINISHED_WITH_ERROR' : 'FINISHED_WITH_RETURN',label);
  if (expectedError) {
    const leaders = receipt.consensus_data?.leader_receipt;
    const leader = Array.isArray(leaders) ? leaders.find(entry=>entry.mode === 'leader') : leaders;
    assert(leader && JSON.stringify(normalize(leader)).includes(expectedError),label);
  }
  assert.equal(receipt.from_address.toLowerCase(),(item.sender ?? owner).toLowerCase(),label);
  if (label === 'deploy') {
    assert.equal((receipt.contractAddress ?? receipt.data?.contract_address ?? receipt.to_address).toLowerCase(),address.toLowerCase());
  } else {
    assert.equal(receipt.to_address.toLowerCase(),address.toLowerCase(),label);
    const calldata = receipt.data.calldata;
    const decoded = abi.calldata.decode(calldata.raw ? Uint8Array.from(calldata.raw) : Uint8Array.from(Buffer.from(calldata.base64,'base64')));
    const call = decoded instanceof Map ? Object.fromEntries(decoded) : decoded;
    assert.equal(call.method ?? call[''],item.functionName,label);
    assert.deepEqual(normalize(call.args),item.args,label);
  }
  audit.transactions[label] = {hash:item.hash,status:'FINALIZED',execution,consensus,decision:history.latestDecision.status,votes,expectedError};
}
const results = Object.values(audit.transactions);
const successful = results.filter(tx=>tx.execution === 'FINISHED_WITH_RETURN').length;
const rejected = results.filter(tx=>tx.execution === 'FINISHED_WITH_ERROR').length;
assert.equal(successful,24);
assert.equal(rejected,2);
audit.summary = {uniqueHashes:hashes.length,finalized:results.length,successful,rejected,
  majorityAgree:results.filter(tx=>tx.consensus === 'MAJORITY_AGREE').length,
  accepted:results.filter(tx=>tx.decision === 'ACCEPTED').length,
  votes:results.reduce((total,{votes})=>({
    AGREE:total.AGREE+votes.AGREE,DISAGREE:total.DISAGREE+votes.DISAGREE,IDLE:total.IDLE+votes.IDLE
  }),{AGREE:0,DISAGREE:0,IDLE:0})};
const [trials,tickets] = (await read(address,'totals')).map(BigInt);
assert(trials >= 4n && tickets >= 5n);
for (const [id,status] of [[1,'PROMOTED'],[2,'SHADOW_BLOCKED'],[3,'PROMOTED'],[4,'SHADOW_INSUFFICIENT']]) {
  const key = 'trial_'+id;
  audit.readback[key] = normalize(await read(address,'get_trial',[BigInt(id)]));
  assert.deepEqual(audit.readback[key],readback[key]);
  assert.equal(audit.readback[key].status,status);
}
for (const [i,[revision,queue]] of [[1,'INCIDENT'],[1,'INCIDENT'],[3,'INCIDENT'],[3,'SUPPORT'],[3,'REVIEW']].entries()) {
  const key = 'ticket_'+(i+1);
  const record = JSON.parse(await read(address,'get_ticket',[BigInt(i+1)]));
  assert.deepEqual(record,readback[key]);
  assert.equal(record[0].toLowerCase(),owner.toLowerCase());
  assert.equal(record[1],revision);
  assert.equal(record[3],queue);
  audit.readback[key] = record;
}
for (const [id,expected] of [
  [2,[['INCIDENT','SUPPORT',true],['SUPPORT','SUPPORT',false],['REVIEW','REVIEW',false]]],
  [3,[['INCIDENT','INCIDENT',false],['SUPPORT','SUPPORT',false],['REVIEW','REVIEW',false]]],
  [4,[['SUPPORT','SUPPORT',false],['REVIEW','REVIEW',false]]],
]) {
  const trial = audit.readback['trial_'+id];
  assert.deepEqual(JSON.parse(trial.trace),['INCIDENT','SUPPORT']);
  assert.deepEqual(JSON.parse(trial.shadow_trace),expected);
  assert.equal(String(trial.base_revision),id === 4 ? '3' : '1');
}
assert.equal(String(await read(address,'active_revision',[owner])), '3');
audit.readback.active = '3';
audit.readback.totals = {trials:String(trials),dispatches:String(tickets)};
writeFileSync('evidence/readback-audit.json',JSON.stringify(audit,null,2)+'\n');
console.log('Verified deployed source bytes, 4 trials, 8 shadow comparisons and 5 dispatches:',audit.summary);
