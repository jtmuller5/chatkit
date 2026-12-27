import {NativeModules, Platform} from 'react-native';
import type {Attachment} from 'chatkit';

type Picked = {uri: string; thumb?: string; name?: string; mime?: string; size?: number};
type Native = {
  pick: () => Promise<Picked[]>;
  shrink: (uri: string, max: number, quality: number) => Promise<{uri: string; mime: string; size: number} | null>;
};
const native: Native | undefined = Platform.OS === 'android' ? NativeModules.ChatkitPhotos : undefined;

/**
 * ANDROID'S PHOTO PICKER, ready to lend as `services.pickImages` (undefined anywhere else,
 * or in an app built without this package). It answers with where the pictures are and
 * a thumbnail of each, reading no photo, so they are in the box as soon as the picker closes.
 */
export const pickPhotos: (() => Promise<Attachment[]>) | undefined =
  native && (async () => (await native.pick()).map((p, i) => ({kind: 'image', uri: p.uri, thumb: p.thumb, name: p.name || `photo-${i + 1}.jpg`, mime: p.mime, size: p.size})));

const QUALITY = 90;
const made = new Map<string, Promise<Attachment>>();

/**
 * A picture at most [max] px a side, for sending. Call it when the picture is staged, to
 * have the work done while the message is written, and again when sending, which waits for
 * that same work. The original comes back when it is small enough, is a GIF, is not a
 * picture, or cannot be made smaller.
 */
export function smallerPhoto(a: Attachment, max = 2000): Promise<Attachment> {
  if (!native?.shrink || a.kind !== 'image') return Promise.resolve(a);
  const key = `${max}:${a.uri}`;
  let p = made.get(key);
  if (!p) {
    p = native.shrink(a.uri, max, QUALITY).then(
      s => (s ? {...a, ...s, name: named(a.name, s.mime)} : a),
      () => a,
    );
    made.set(key, p);
    // The last few dozen are plenty: one is asked for again only until it is sent.
    if (made.size > 60) made.delete(made.keys().next().value!);
  }
  return p;
}

/** A HEIC made into a JPEG is named as one. */
const named = (name: string, mime: string) => {
  const ending = mime === 'image/png' ? /\.png$/i : /\.jpe?g$/i;
  return ending.test(name) ? name : `${name.replace(/\.[^.]*$/, '')}${mime === 'image/png' ? '.png' : '.jpg'}`;
};
