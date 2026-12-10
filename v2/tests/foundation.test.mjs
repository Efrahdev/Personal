import {test} from 'node:test';
import assert from 'node:assert/strict';
import {paise,parseINR,addPaise} from '../dist/domain/money.js';
import {calendarDate,effectiveOn} from '../dist/domain/date.js';
test('exact integer paise',()=>{assert.equal(parseINR('0.10')+parseINR('0.20'),30);assert.equal(parseINR('-12.05'),-1205);assert.equal(parseINR('1.2'),120);assert.equal(parseINR('-0.00'),0);});
test('maximum exact paise and overflow',()=>{assert.equal(parseINR('90071992547409.91'),Number.MAX_SAFE_INTEGER);assert.throws(()=>parseINR('90071992547409.92'));assert.throws(()=>addPaise(paise(Number.MAX_SAFE_INTEGER),paise(1)));});
test('reject ambiguous or invalid monetary input',()=>{for(const value of ['1.001','1e3','1,000','NaN','Infinity','','+2','.5','2.'])assert.throws(()=>parseINR(value),RangeError);for(const value of [1.1,NaN,Infinity])assert.throws(()=>paise(value),RangeError);});
test('strict Gregorian calendar dates',()=>{for(const value of ['2024-02-29','2000-02-29','2026-12-31','0001-01-01'])assert.equal(calendarDate(value),value);for(const value of ['1900-02-29','2026-02-29','2026-04-31','2026-00-10','2026-13-01','0000-01-01','2026-1-01','2026-01-00'])assert.throws(()=>calendarDate(value),RangeError);});
test('as-of date excludes future movement',()=>{const today=calendarDate('2026-12-09');assert.equal(effectiveOn(calendarDate('2026-12-10'),today),false);assert.equal(effectiveOn(today,today),true);assert.equal(effectiveOn(calendarDate('2026-11-30'),today),true);});
