import assert from 'node:assert/strict'
import { escapeText, passage, validCitations } from '../src/lib/evidence.ts'
import { initialSM2State, sm2Review } from '../src/lib/sm2.ts'
assert.equal(new RegExp(escapeText('C++ [1]')).test('C++ [1]'), true)
const text = 'river '.repeat(250) + 'a unique quote about winter'
assert.match(passage(text, 'unique quote').excerpt, /unique quote/)
assert.equal(validCitations('Claim [1]\nOther claim [2]',2),true)
for (const bad of ['','No source','Wrong [0]','Wrong [3]','Claim [1]\nNo reference']) assert.equal(validCitations(bad,2),false)
const once = sm2Review(initialSM2State(),4)
assert.equal(sm2Review(once,4).interval,6)
assert.equal(sm2Review(once,1).repetitions,0)
console.log('Passage, citation and scheduling checks passed')
