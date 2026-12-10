import type { MenuAgent, MenuExtraction, MenuSource } from '../../ports/menu-agent.ts';

/**
 * Canned output standing in for an OCR / vision model. Confidence values are
 * deliberately mixed (one unreadable price) so the review path is exercised.
 * Replace with a real engine adapter; the pipeline doesn't change.
 */
export class MockVisionMenuAgent implements MenuAgent {
  async extract(source: MenuSource): Promise<MenuExtraction> {
    if (source.kind === 'image' && source.data.length === 0) throw new Error('Empty image');
    return {
      engine: 'mock-vision@0.1',
      rawText: 'CHICKEN INASAL 145\nPORK SISIG 165\nHALO-HALO 9?\nEXTRA RICE 25',
      items: [
        { name: { value: 'Chicken Inasal', confidence: 0.97 }, price: { value: 14500, confidence: 0.95 }, section: 'Mains' },
        { name: { value: 'Pork Sisig', confidence: 0.96 }, price: { value: 16500, confidence: 0.94 }, section: 'Mains',
          allergens: { value: ['EGG'], confidence: 0.55 } },
        { name: { value: 'Halo-Halo', confidence: 0.92 }, price: { value: null, confidence: 0.3 }, section: 'Desserts',
          allergens: { value: ['MILK'], confidence: 0.6 } },
        { name: { value: 'Extra Rice', confidence: 0.99 }, price: { value: 2500, confidence: 0.98 }, section: 'Add-ons' },
      ],
    };
  }
}
