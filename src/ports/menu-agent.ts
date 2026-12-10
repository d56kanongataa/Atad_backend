import type { DraftMenuItem } from '../domain/models.ts';

// Outbound port for the background menu digitizer (OCR / vision model).
// Runs only in the background pipeline, never in the order path.

export type MenuSource =
  | { kind: 'image'; mimeType: 'image/jpeg' | 'image/png' | 'image/webp'; data: Buffer }
  | { kind: 'url'; url: string };

export interface MenuExtraction {
  items: DraftMenuItem[];
  /** Raw text the OCR saw, kept for the reviewer. */
  rawText: string;
  engine: string; // e.g. "mock-vision@0.1"
}

export interface MenuAgent {
  extract(source: MenuSource): Promise<MenuExtraction>;
}
