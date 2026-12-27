import {DeviceEventEmitter, NativeModules, PermissionsAndroid, Platform} from 'react-native';
import {realtimeListen} from 'chatkit';
import type {ChatServices, Microphone, RealtimeOptions} from 'chatkit';

type Native = {start: () => Promise<number>; stop: () => void; stopGen?: (gen: number) => void};
const native: Native | undefined = Platform.OS === 'android' ? NativeModules.ChatkitMic : undefined;

type Sub = {remove: () => void};

/** The one recording there is: its start's number, its listeners and its failure callback. */
let current: {id: number; subs: Sub[]; failed?: (why: string) => void} | null = null;
// Each start has a number; a stop moves it on, so a start still opening knows it was stopped.
let starts = 0;

const release = () => {
  for (const s of current?.subs ?? []) s.remove();
  current = null;
};
// An older native that has no stopGen stops whatever records.
const stopGen = (gen: number) => (native!.stopGen ? native!.stopGen(gen) : native!.stop());

/**
 * THE MICROPHONE on Android (undefined anywhere else, or in an app built without this
 * package): asks for the permission the first time, then hands over 100 ms chunks of
 * 16 kHz PCM until stopped. There is one microphone: a second start takes it, and the
 * first is told through its `failed`. `start` resolves to a stop for that recording
 * alone, so a listen that ends late never stops a newer one.
 */
export const mic: Microphone | undefined = native && {
  start: async (chunk, failed) => {
    const mine = ++starts;
    const allowed = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO);
    if (allowed !== PermissionsAndroid.RESULTS.GRANTED) throw new Error('Dictation needs the microphone. Allow it in the app’s settings.');
    // Stopped while the permission was asked: nothing is opened.
    if (mine !== starts) throw new Error('Stopped');
    const before = current;
    release();
    before?.failed?.('Dictation moved to another chat');
    let gen = -1;
    const early: {gen: number; data: string}[] = [];
    const endedEarly: {gen: number; error: string}[] = [];
    const subs = [
      DeviceEventEmitter.addListener('chatkitMicAudio', (e: {gen: number; data: string}) => {
        if (gen < 0) early.push(e);
        else if (e.gen === gen) chunk(e.data);
      }),
      DeviceEventEmitter.addListener('chatkitMicEnded', (e: {gen: number; error: string}) => {
        if (gen < 0) endedEarly.push(e);
        else if (e.gen === gen) failed?.(e.error);
      }),
    ];
    const me = {id: mine, subs, failed};
    current = me;
    try {
      gen = await native.start();
    } catch (e) {
      if (current === me) {
        release();
        // The start was refused before it took over: whatever recorded before stops too,
        // or it would go on with no one listening.
        if (before) native.stop();
      }
      throw e;
    }
    // Stopped while it opened: this recording, and only this one, is closed again.
    if (mine !== starts || current !== me) {
      stopGen(gen);
      if (current === me) release();
      throw new Error('Stopped');
    }
    for (const e of early) if (e.gen === gen) chunk(e.data);
    const ended = endedEarly.find(e => e.gen === gen);
    if (ended) failed?.(ended.error);
    // Stops this recording only. It does not move `starts` on: another start may be
    // opening, and it is not this stop's to cancel.
    return () => {
      if (current !== me) return;
      release();
      stopGen(gen);
    };
  },
  stop: () => {
    starts++;
    release();
    native.stop();
  },
};

/**
 * Dictation for chatkit's composer, ready to lend as `services.listen`: this microphone
 * streamed to a realtime transcriber at [url]. Undefined where there is no microphone,
 * so the mic is not shown there.
 */
export function micListen(url: string, options: Omit<RealtimeOptions, 'url' | 'mic'> = {}): ChatServices['listen'] {
  return mic && url ? realtimeListen({...options, url, mic}) : undefined;
}

export {pickPhotos, smallerPhoto} from './photos';
