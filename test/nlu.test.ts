import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { extractOrder, MAX_TEXT_LENGTH } from '../src/domain/order/extract.ts';
import { matchToMenu } from '../src/domain/order/match.ts';
import { menu } from './fixtures.ts';

describe('field extraction', () => {
  it('reads quantity, item, modifiers and address', () => {
    const e = extractOrder('I want 2 chicken inasal with extra rice and no atchara, deliver to 12 Rizal St, Sta. Ana');
    assert.equal(e.intent, 'order');
    assert.equal(e.address, '12 Rizal St, Sta. Ana');
    assert.deepEqual(e.items, [{
      rawText: '2 chicken inasal with extra rice and no atchara', name: 'chicken inasal', quantity: 2, quantityExplicit: true,
      modifiers: [{ kind: 'extra', text: 'rice' }, { kind: 'remove', text: 'atchara' }],
    }]);
  });

  it('splits multiple items only where a quantity starts', () => {
    const e = extractOrder('3 sisig with egg and onions, 1 halo-halo and 2 adobo');
    assert.deepEqual(e.items.map((i) => [i.name, i.quantity]), [['sisig', 3], ['halo-halo', 1], ['adobo', 2]]);
    assert.deepEqual(e.items[0]!.modifiers, [{ kind: 'add', text: 'egg' }, { kind: 'add', text: 'onions' }]);
  });

  it('handles Taglish: number words, restaurant and address', () => {
    const e = extractOrder('gusto ko ng dalawang sisig at isang halo-halo galing sa Kusina ni Aling Nena ihatid sa Brgy. San Jose po');
    assert.equal(e.restaurantName, 'Kusina ni Aling Nena');
    assert.equal(e.address, 'Brgy. San Jose');
    assert.deepEqual(e.items.map((i) => [i.name, i.quantity]), [['sisig', 2], ['halo-halo', 1]]);
  });

  it('reads "from <restaurant>" and trailing x-quantities', () => {
    const e = extractOrder("I'd like inasal x3 from Aling Nena");
    assert.equal(e.restaurantName, 'Aling Nena');
    assert.deepEqual([e.items[0]!.name, e.items[0]!.quantity], ['inasal', 3]);
  });

  it('assumes 1 but marks the quantity as not explicit', () => {
    const e = extractOrder('order sisig');
    assert.equal(e.items[0]!.quantity, 1);
    assert.equal(e.items[0]!.quantityExplicit, false);
  });

  it('marks chit-chat as unknown intent', () => {
    assert.equal(extractOrder('hello there').intent, 'unknown');
  });

  it('flags allergy mentions', () => {
    const e = extractOrder('1 sisig, I am allergic to peanuts, deliver to 5 Mabini');
    assert.ok(e.mentionsAllergy);
    assert.equal(e.allergyNote, 'I am allergic to peanuts');
    assert.deepEqual(e.items.map((i) => i.name), ['sisig']);
    assert.equal(e.address, '5 Mabini');
    assert.ok(!extractOrder('1 sisig').mentionsAllergy);
  });

  it('rejects over-long input', () => {
    assert.throws(() => extractOrder('a'.repeat(MAX_TEXT_LENGTH + 1)), RangeError);
  });
});

describe('menu matching (no guessing)', () => {
  it('matches exact names/aliases and prices from the approved menu', () => {
    const r = matchToMenu(extractOrder('I want 2 inasal with extra rice'), menu);
    assert.equal(r.status, 'matched');
    if (r.status !== 'matched') return;
    assert.equal(r.lines[0]!.menuItemId, 'i1');
    assert.equal(r.lines[0]!.lineTotal, 2 * (14500 + 2500));
    assert.equal(r.subtotal, 34000);
  });

  it('carries allergens from the approved menu', () => {
    const r = matchToMenu(extractOrder('1 sisig'), menu);
    assert.ok(r.status === 'matched' && r.lines[0]!.allergens[0]!.code === 'EGG');
  });

  it('asks instead of picking when the name is ambiguous', () => {
    const r = matchToMenu(extractOrder('1 chicken'), menu);
    assert.equal(r.status, 'needs_clarification');
    assert.ok(r.status === 'needs_clarification' && r.options?.includes('Chicken Inasal') && r.options.includes('Chicken Adobo'));
  });

  it('asks when the item is not on the menu', () => {
    const r = matchToMenu(extractOrder('2 pizza'), menu);
    assert.ok(r.status === 'needs_clarification' && r.field === 'items');
  });

  it('never matches unavailable items', () => {
    assert.equal(matchToMenu(extractOrder('1 leche flan'), menu).status, 'needs_clarification');
  });

  it('rejects modifiers the item does not offer', () => {
    const r = matchToMenu(extractOrder('1 sisig with cheese'), menu);
    assert.ok(r.status === 'needs_clarification' && r.field === 'modifier');
  });

  it('asks for a sane quantity', () => {
    const r = matchToMenu(extractOrder('500 sisig'), menu);
    assert.ok(r.status === 'needs_clarification' && r.field === 'quantity');
  });
});
