import test from 'node:test'; import a from 'node:assert/strict';
import { add, setQty, count, subtotal, total, clean, describe, PRICE, DELIVERY, MOST } from '../src/tray.js';
test('the same blend twice is one line of two', () => { const l = add(add([], [6, 5, 4]), [6, 5, 4]); a.equal(l.length, 1); a.equal(count(l), 2); a.equal(subtotal(l), 2 * PRICE.blend); });
test('an empty bottle cannot be added', () => a.deepEqual(add([], [0, 0, 0]), []));
test('signature editions are recognised and priced', () => { const s = describe([9, 2, 1]); a.equal(s.name, 'First Frost'); a.equal(s.price, PRICE.signature); });
test('quantity stops at the limit and zero removes the line', () => { let l = add([], [1, 1, 1]); a.equal(setQty(l, '1-1-1', 50)[0].qty, MOST); a.deepEqual(setQty(l, '1-1-1', 0), []); });
test('delivery is added once, and an empty tray costs nothing', () => { const l = add(add([], [1, 1, 1]), [9, 2, 1]); a.equal(total(l, 'next'), PRICE.blend + PRICE.signature + DELIVERY.next.price); a.equal(total([], 'next'), 0); });
test('damaged saved data is dropped, not shown', () => { a.deepEqual(clean('x'), []); a.deepEqual(clean([null, { dials: [1] }, { dials: ['<b>', 0, 0] }]), []); a.deepEqual(clean([{ dials: [40, 1, 1], qty: -2 }]), [{ id: '10-1-1', dials: [10, 1, 1], qty: 1 }]); });
