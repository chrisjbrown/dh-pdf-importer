import { test } from 'node:test';
import assert from 'node:assert/strict';
import { headingLevel } from '../../scripts/parsers/journal.mjs';

const line = (text, size, bold = false, extra = {}) => ({
    text, runs: [{ text, bold, italic: false }], size, bold, italic: false, page: 5, x: 72, y: 100, right: 72 + text.length * 6, block: 1, box: null, color: null, font: 'Courier', ...extra
});
const body = line('This adventure starts in your', 10);

test('heading levels follow Vaultbreakers p.5', () => {
    assert.equal(headingLevel(line('THE PLAN', 20), 10, body), 'page');
    assert.equal(headingLevel(line('ACT I', 14, true), 10, body), 2);
    assert.equal(headingLevel(line('The Beginning', 13, true), 10, body), 3);
    assert.equal(headingLevel(line('Planning Phase', 12, true), 10, body), 3);
    assert.equal(headingLevel(line('HEIST EQUIPMENT', 10, true), 10, body), 4);
});

test('body-size bold lines that are labels, sentences or bold runs are not headings', () => {
    assert.equal(headingLevel(line('Players: 3-5', 10, true), 10, body), null);
    assert.equal(headingLevel(line('See the Carnival Layout in the appendix.', 10, true), 10, body), null);
    assert.equal(headingLevel(line('Minor Health Potion', 10, true), 10, line('Minor Stamina Potion', 10, true)), null);
    assert.equal(headingLevel(body, 10, body), null);
});

test('large numbers are not headings', () => {
    assert.equal(headingLevel(line('14', 18), 10, body), null);
});

test('a bold word that ends the sentence above is not a heading', () => {
    // Vaultbreakers: "Once they deal with Curio they are" / "HOMEFREE!"
    const prev = line('Once they deal with Curio they are', 10);
    assert.equal(headingLevel(line('HOMEFREE!', 10, true), 10, body, prev), null);
    assert.equal(headingLevel(line('HEIST EQUIPMENT', 10, true, { block: 2 }), 10, body, line('See the appendix.', 10, true)), 4);
});

test('bullets and bold lines that run on are not headings', () => {
    assert.equal(headingLevel(line('• The Elder Trees are the oldest and tallest trees', 10, true), 10, line('in the Sablewood, planted ages ago', 10)), null);
    assert.equal(headingLevel(line('● Curio the Genie', 10, true), 10, body), null);
    assert.equal(headingLevel(line('Vaya can keep the Elder Tree alive by channeling', 10, true), 10, line('her magic into its roots.', 10)), null);
});
