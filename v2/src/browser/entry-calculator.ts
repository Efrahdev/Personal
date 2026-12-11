// Amount calculator never executes input and never uses binary floating-point for money.
// Operator precedence; a single final rounding to nearest paise (half away from zero).
export function calculateAmount(input:string):string{
 const s=input.replace(/\s/g,'').replace(/[×]/g,'*').replace(/[÷]/g,'/').replace(/[−]/g,'-');
 if(s.length>100||!s||!/^[\d.+*/-]+$/.test(s))throw Error('Enter a number or a short arithmetic expression.');
 const tokens=s.match(/\d+(?:\.\d{1,2})?|[+*/-]/g);
 if(!tokens||tokens.join('')!==s)throw Error('Use up to two decimal places per amount.');
 type Q=[bigint,bigint];let i=0;
 const n=():Q=>{const t=tokens[i++];if(!t||!/^\d/.test(t))throw Error('An amount is missing.');const [a,b='']=t.split('.');return [BigInt(a!)*100n+BigInt(b.padEnd(2,'0')),100n];};
 const term=():Q=>{let [x,y]=n();while(tokens[i]==='*'||tokens[i]==='/'){const op=tokens[i++],[a,b]=n();if(op==='*'){x*=a;y*=b;}else {if(a===0n)throw Error('Cannot divide by zero.');x*=b;y*=a;}}return [x,y];};
 let [x,y]=term();while(i<tokens.length){const op=tokens[i++];if(op!=='+'&&op!=='-')throw Error('Unknown operator.');const [a,b]=term();x=x*b+(op==='+'?1n:-1n)*a*y;y*=b;}
 if(x<=0n)throw Error('Amount must be positive.');const cents=(x*200n+y)/(2n*y);if(cents<=0n||cents>BigInt(Number.MAX_SAFE_INTEGER))throw Error('Amount is outside the supported range.');
 return String(cents/100n)+'.'+String(cents%100n).padStart(2,'0');
}
