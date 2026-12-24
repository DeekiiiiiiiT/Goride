import { describe, expect, it } from 'vitest';
import { confidenceLabel, confidenceTone, pricedGrades, pumpCaption, quoteAge, readPumpQuote } from './pumpPrice';

describe('published pump prices', () => {
  it('reads a plain number and an engine card', () => {
    expect(readPumpQuote({ e10_87: 229.2 }, 'e10_87').price).toBe(229.2);
    const withCard = readPumpQuote({
      e10_87: 229.2,
      e10_87_card: { confidence: 'high', reports: 3, outdated: false },
    }, 'e10_87');
    expect(withCard.price).toBe(229.2);
    expect(withCard.confidence).toBe('high');
    const card = readPumpQuote({
      e10_87: { price: 229.2, confidence: 'medium', reports: 1, outdated: true },
    }, 'e10_87');
    expect(card.price).toBe(229.2);
    expect(card.confidence).toBe('medium');
    expect(pumpCaption(card)).toBe('medium · 1 report · May be outdated');
  });

  it('uses a JAA price whenever the server sends one', () => {
    const jaa = { e10_87: { price: 218.6, price_date: '2026-12-18' } };
    const filled = readPumpQuote(undefined, 'e10_87', jaa);
    expect(filled.price).toBe(218.6);
    expect(confidenceLabel(filled)).toBe('JAA · 18 Dec');
    expect(confidenceTone(filled)).toBe('jaa');
    expect(quoteAge(filled, new Date().toISOString())).toBe('');
    expect(readPumpQuote({ e10_87: { price: 230, outdated: true } }, 'e10_87', jaa).price).toBe(218.6);
    expect(readPumpQuote({ e10_87: { price: 230, outdated: false } }, 'e10_87', jaa).price).toBe(218.6); // ran out today, not marked yet
    expect(readPumpQuote({ e10_87: { price: 230, outdated: false } }, 'e10_87', {}).price).toBe(230);
    expect(readPumpQuote({ e10_87: 230 }, 'e10_90', jaa).price).toBeNull();
    expect(pricedGrades({ diesel: 200 }, jaa)).toEqual(['e10_87', 'diesel']);
  });

  it('ignores a broken JAA price', () => {
    for (const card of [{ price: null, price_date: '2026-12-18' }, { price: 0, price_date: '2026-12-18' }, { price: 218.6 }]) {
      expect(readPumpQuote(undefined, 'e10_87', { e10_87: card }).price).toBeNull();
    }
    expect(readPumpQuote({ e10_87: 230 }, 'e10_87', null).price).toBe(230);
  });

  it('does not invent a price', () => {
    expect(readPumpQuote(undefined, 'e10_87').price).toBeNull();
    expect(readPumpQuote({ e10_87: { confidence: 'low' } }, 'e10_87').price).toBeNull();
  });

  it('maps confidence tone and stitch labels from live quote fields', () => {
    const high = readPumpQuote({
      e10_87: { price: 229.2, confidence: 'high', reports: 3 },
    }, 'e10_87');
    expect(confidenceTone(high)).toBe('high');
    expect(confidenceLabel(high)).toBe('Confirmed by 3 drivers');

    const fleet = readPumpQuote({
      e10_87: { price: 231.5, fleet_count: 1, plug_count: 0, reports: 1 },
    }, 'e10_87');
    expect(confidenceTone(fleet)).toBe('medium');
    expect(confidenceLabel(fleet)).toBe('From a fleet driver');

    const outdated = readPumpQuote({
      e10_87: { price: 226.4, outdated: true, reports: 1 },
    }, 'e10_87');
    expect(confidenceTone(outdated)).toBe('outdated');
    expect(confidenceLabel(outdated)).toBe('May be outdated');
  });
});
