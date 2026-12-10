import {requireValid} from '../domain/validation.js';
/** Read the existing three-column Vault tab without writing, copying or resetting records. */
export function vaultRowsToCsv(rows:readonly (readonly string[])[]):string{
 requireValid(rows.length>0&&rows[0]?.length===3&&rows[0]?.[0]==='ID'&&rows[0]?.[1]==='Encrypted data'&&rows[0]?.[2]==='Saved at','invalid-vault-headers');
 requireValid(rows.every(row=>row.length===3&&row.every(v=>typeof v==='string')),'invalid-vault-rows');
 return rows.map(row=>row.map(value=>'"'+value.replace(/"/g,'""')+'"').join(',')).join('\r\n');
}
