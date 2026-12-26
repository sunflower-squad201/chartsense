import { useEffect, useState, useSyncExternalStore } from 'react';
import { checkBrowserMic, VoiceController } from './controller';
import { sdkDriver } from './driver';
import { trackLearning } from './events';
import { previewDriver } from './previewDriver';
import { DEFAULT_LIMITS, forgetGuestToken, getCapabilities, voiceHeaders, type Capabilities } from './session';

export type VoiceMode = 'checking' | 'live' | 'preview' | 'off';

/**
 * live: the server has every voice setting (capabilities.browser_voice).
 * preview: development build without them; a scripted, clearly labelled stand-in.
 * off: production without them; voice is hidden and the text instructor stays.
 */
export function useVoiceMode(): { mode: VoiceMode; caps: Capabilities | null } {
  const [caps, setCaps] = useState<Capabilities | null>(null);
  useEffect(() => { let on = true; void getCapabilities().then((c) => { if (on) setCaps(c); }); return () => { on = false; }; }, []);
  if (!caps) return { mode: 'checking', caps };
  return { mode: caps.browser_voice ? 'live' : import.meta.env.DEV ? 'preview' : 'off', caps };
}

/** One controller per open panel. Closing the panel stops the session and forgets the transcript. */
export function useVoiceController(mode: 'live' | 'preview', maxSeconds = DEFAULT_LIMITS.max_seconds) {
  const [controller] = useState(() => new VoiceController({
    driver: mode === 'live' ? sdkDriver : previewDriver,
    preview: mode === 'preview',
    maxSeconds: mode === 'preview' ? Math.min(maxSeconds, 75) : maxSeconds,
    headers: () => (mode === 'live' ? voiceHeaders(localStorage) : Promise.resolve({})),
    refreshGuest: () => forgetGuestToken(localStorage),
    checkMic: checkBrowserMic,
    track: trackLearning,
  }));
  useEffect(() => () => controller.dispose(), [controller]);
  const state = useSyncExternalStore(controller.subscribe, controller.getState, controller.getState);
  return { controller, state };
}
