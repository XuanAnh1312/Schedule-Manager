import assert from 'node:assert/strict';
import {test} from 'node:test';
import {attendanceWindow} from './attendance-window.mjs';
for(const [instant,expectedDate,expectedStart] of [
 ['2026-11-14T17:00:00Z','2026-11-15','00:00'],
 ['2026-11-14T17:30:00Z','2026-11-15','00:00'],
 ['2026-11-14T18:01:00Z','2026-11-15','00:01'],
 ['2026-11-15T16:59:00Z','2026-11-15','22:59']]) {
 test(`attendance fixture at ${instant} stays within today's effective rules`,()=>{
  const {from,to}=attendanceWindow(Date.parse(instant));
  assert.equal(from.slice(0,10),expectedDate);assert.equal(from.slice(11,16),expectedStart);
  assert.ok(Date.parse(from)<=Date.parse(instant)+7*3600000);assert.ok(Date.parse(to)>Date.parse(from));
 });
}
