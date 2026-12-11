/** Private service discovery only. The financial API must never return Vault records. */
export function vaultServiceUrl(value:unknown):string|null{
 if(typeof value!=='string')return null;
 const url=value.trim();
 return /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(url)?url:null;
}
export function resolveVaultService(health:unknown,legacyUrl:unknown,financialEndpoint:string):string|null{
 const advertised=health!==null&&typeof health==='object'?(health as Record<string,unknown>).vaultServiceUrl:undefined;
 const resolved=vaultServiceUrl(advertised===undefined?legacyUrl:advertised);
 return resolved!==null&&resolved!==financialEndpoint.trim()?resolved:null;
}
