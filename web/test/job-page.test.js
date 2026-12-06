import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeLogTracker } from '../src/log-stream.js';
import { fitRows } from '../src/autosize.js';

test('the live log never draws a line the page already showed', () => {
  // The page drew job.log (2 lines: ids 0 and 1), then the stream replays from id 0.
  const t = makeLogTracker(2);
  const drawn = ['0', '1', '2', '2', '3'].filter((id) => t.fresh(id));
  assert.deepEqual(drawn, ['2', '3'], 'replayed and repeated ids are skipped');
  assert.equal(t.fresh(''), true, 'a line with no id is still drawn');
  const fromEmpty = makeLogTracker(0);
  assert.deepEqual(['0', '1', '1'].filter((id) => fromEmpty.fresh(id)), ['0', '1']);
});

test('the bio textarea fits its text between 3 and 8 rows', () => {
  const style = () => ({ fontSize: '16px', lineHeight: '24px', paddingTop: '12px', paddingBottom: '12px', borderTopWidth: '1px', borderBottomWidth: '1px' });
  const el = (scrollHeight) => ({ scrollHeight, style: {} });
  const short = el(48); // one line of text plus padding
  fitRows(short, { style });
  assert.equal(short.style.height, `${24 * 3 + 26}px`, 'at least three rows');
  const bio = el(24 * 4 + 24); // a two-sentence bio wrapping onto four lines
  fitRows(bio, { style });
  assert.equal(bio.style.height, `${24 * 4 + 26}px`);
  assert.equal(bio.style.overflowY, 'hidden');
  const long = el(24 * 12 + 24);
  fitRows(long, { style });
  assert.equal(long.style.height, `${24 * 8 + 26}px`, 'at most eight rows, then it scrolls');
  assert.equal(long.style.overflowY, 'auto');
});
