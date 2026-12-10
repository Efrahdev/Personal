import {test} from 'node:test';
import assert from 'node:assert/strict';
import {resolveVaultService,vaultServiceUrl} from '../dist/domain/vault-service.js';
const financial='https://script.google.com/macros/s/financial-synthetic/exec';
const vault='https://script.google.com/macros/s/private-vault-synthetic/exec';
test('Vault service URL is discovered from the existing authenticated Budget connection',()=>{
 assert.equal(resolveVaultService({vaultServiceUrl:vault},null,financial),vault);
 assert.equal(resolveVaultService({vaultServiceUrl:vault},financial,financial),vault);
});
test('old server compatibility uses only a previously configured valid service, never a new prompt',()=>{
 assert.equal(resolveVaultService({},vault,financial),vault);
 assert.equal(resolveVaultService({},null,financial),null);
 assert.equal(resolveVaultService({vaultServiceUrl:null},vault,financial),null);
});
test('reject unsafe, malformed or financial endpoint links',()=>{
 for(const value of [null,undefined,{},'https://example.invalid/exec','javascript:alert(1)',vault+'?x=1',vault+'#x',vault.replace('/exec','/dev')]){
  assert.equal(vaultServiceUrl(value),null);
  assert.equal(resolveVaultService({vaultServiceUrl:value},null,financial),null);
 }
 assert.equal(resolveVaultService({vaultServiceUrl:financial},vault,financial),null);
});
