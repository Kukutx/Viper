/**
 * The dist/ folder, where `npm run build` writes the view. This module sits in src/, and the bundle in dist/, so the
 * same relative URL finds dist/ whether the sources or the bundle are running.
 */
export const DIST = new URL('../dist/', import.meta.url);
