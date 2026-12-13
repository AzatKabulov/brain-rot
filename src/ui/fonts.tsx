/**
 * Loads the app's fonts (Nunito for text, Material Symbols for icons) before the first screen draws, and tells every
 * `Text` and `Icon` whether they are available. If loading ever fails the app still works: text falls back to the
 * system font (with real bold, since the weight is then passed through) and icons are simply left out.
 */
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import { createContext, useContext, useEffect, type ReactNode } from 'react';

import { font } from './theme';

export const FONT_FILES = {
  [font.regular]: require('../../assets/fonts/Nunito-Regular.ttf'),
  [font.semibold]: require('../../assets/fonts/Nunito-SemiBold.ttf'),
  [font.bold]: require('../../assets/fonts/Nunito-Bold.ttf'),
  [font.extrabold]: require('../../assets/fonts/Nunito-ExtraBold.ttf'),
  [font.icon]: require('../../assets/fonts/MaterialSymbols-Filled.ttf'),
};

const FontsContext = createContext(false);

/** True once the custom fonts are ready to use. */
export const useFontsLoaded = () => useContext(FontsContext);

SplashScreen.preventAutoHideAsync().catch(() => undefined);

/** Holds the splash screen until the fonts are ready (or have failed), then shows the app. */
export function FontGate({ children }: { children: ReactNode }) {
  const [loaded, error] = useFonts(FONT_FILES);
  const done = loaded || error !== null;

  useEffect(() => {
    if (done) SplashScreen.hideAsync().catch(() => undefined);
  }, [done]);

  useEffect(() => {
    // The app carries on with system fonts, but a failure should never be silent.
    if (error) console.warn('The app fonts did not load; using the system font.', error.message);
  }, [error]);

  if (!done) return null;
  return <FontsContext.Provider value={loaded}>{children}</FontsContext.Provider>;
}
