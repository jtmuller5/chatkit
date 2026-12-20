import {DeviceEventEmitter, NativeModules, PermissionsAndroid, Platform} from 'react-native';
import {realtimeListen} from 'chatkit';
import type {ChatServices, Microphone, RealtimeOptions} from 'chatkit';

type Native = {start: () => Promise<number>; stop: () => void};
const native: Native | undefined = Platform.OS === 'android' ? NativeModules.ChatkitMic : undefined;

/**
 * THE MICROPHONE on Android (undefined anywhere else, or in an app built without this
 * package): asks for the permission the first time, then hands over 100 ms chunks of
 * 16 kHz PCM until stopped.
 */
export const mic: Microphone | undefined = native && {
  start: async (chunk, failed) => {
    const mine = ++starts;
    const allowed = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO);
    if (allowed !== PermissionsAndroid.RESULTS.GRANTED) throw new Error('Dictation needs the microphone. Allow it in the app’s settings.');
    // Stopped while the permission was asked: nothing is opened.
    if (mine !== starts) throw new Error('Stopped');
    stopListening();
    let gen = -1;
    const early: {gen: number; data: string}[] = [];
    audio = DeviceEventEmitter.addListener('chatkitMicAudio', (e: {gen: number; data: string}) => {
      if (gen < 0) early.push(e);
      else if (e.gen === gen) chunk(e.data);
    });
    ended = DeviceEventEmitter.addListener('chatkitMicEnded', (e: {gen: number; error: string}) => {
      if (e.gen === gen) failed?.(e.error);
    });
    try {
      gen = await native.start();
    } catch (e) {
      if (mine === starts) stopListening();
      throw e;
    }
    // Stopped while it opened: it is closed again.
    if (mine !== starts) {
      native.stop();
      throw new Error('Stopped');
    }
    for (const e of early) if (e.gen === gen) chunk(e.data);
  },
  stop: () => {
    starts++;
    stopListening();
    native.stop();
  },
};

// Each start has a number; a stop moves it on, so a start still opening knows it was stopped.
let starts = 0;
let audio: {remove: () => void} | null = null;
let ended: {remove: () => void} | null = null;
const stopListening = () => {
  audio?.remove();
  ended?.remove();
  audio = ended = null;
};

/**
 * Dictation for chatkit's composer, ready to lend as `services.listen`: this microphone
 * streamed to a realtime transcriber at [url]. Undefined where there is no microphone,
 * so the mic is not shown there.
 */
export function micListen(url: string, options: Omit<RealtimeOptions, 'url' | 'mic'> = {}): ChatServices['listen'] {
  return mic && url ? realtimeListen({...options, url, mic}) : undefined;
}
