import type {ReactNode} from 'react';
import type {LucideIcon} from 'lucide-react-native';

/** Something sent with a message: a picture or a file. */
export type Attachment = {
  kind: 'image' | 'file';
  /** Where it is on the device (file://, content://) or the web. */
  uri: string;
  /** A small copy of a picture, drawn while it waits to be sent: a photo is slow to read. */
  thumb?: string;
  name: string;
  mime?: string;
  size?: number;
};

export type ChatImage = {uri: string; headers?: Record<string, string>};

/** Who wrote a message, in a chat with more than one other party in it (a team of agents). */
export type ChatAuthor = {
  name: string;
  /** The name's colour; the theme's text colour when left out. */
  color?: string;
  /** Drawn before the name, about 26 px square: a face, an icon. */
  avatar?: ReactNode;
  /** Names what the avatar shows. A message is drawn again only when what it shows
   * changes, and a node cannot be compared: change this when the picture changes. */
  avatarKey?: string;
  /** A word at the end of the line: "Result", "Flag". */
  tag?: string;
  /** The message is a warning: its tag is in the error colour, with a bar down its side. */
  alert?: boolean;
};

export type ChatMessage = {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  images?: ChatImage[];
  files?: {name: string}[];
  /** Who wrote it, over a reply. Left out in a chat with one model. */
  author?: ChatAuthor;
  /** When it was sent, in unix seconds: shown when the conversation is pulled left. */
  at?: number;
  /** A small line under the message: the model that answered, a time. */
  caption?: string;
  /** The turn failed; the text says why. */
  failed?: boolean;
  /** Sent from here and not yet shown back by the server. */
  pending?: boolean;
  /** It never reached the server, and this is why. Drawn outlined, marked "Not sent",
   * with Retry and Delete under it. */
  sendError?: string;
};

/**
 * One step of a turn's trail: a tool call, or what the model said or thought on the way.
 * The app maps its server's rows to this; the step group (`Steps.tsx`) draws them.
 */
export type ChatStep = {
  id: number;
  kind: 'text' | 'thinking' | 'tool';
  /** The tool's name: Bash, Read, Edit. */
  name: string;
  /** What the call was about, in a line: the command, the file. */
  title: string;
  /** A tool's input, or the words said or thought. */
  body: string;
  /** What a tool answered. */
  output: string;
  done: boolean;
  error: boolean;
  /** When it began, in unix seconds: a group's elapsed time is counted from these. */
  at?: number;
  /** The picture behind an image read, drawn under the row without opening it. */
  image?: ChatImage;
};

/** One row of the conversation: a message, or anything the app draws between them
 * (a run's steps, a session break). */
export type ChatItem =
  | {kind: 'message'; message: ChatMessage}
  | {kind: 'custom'; key: string; render: () => ReactNode};

/** A model to choose from, as the LLM gateway's `GET /models` lists them. */
export type ChatModel = {
  id: string;
  label: string;
  short?: string;
  /** The heading it is listed under: "Claude plan", "Local servers". */
  group?: string;
  /** Why it cannot be picked now; shown under the label and the row is disabled. */
  unavailable?: string;
  /** Whose mark to show: anthropic, google, openai, qwen, zai, deepseek, mistral, kimi.
   * Left out, it is read from the id and label ("Opus" is Anthropic's, "GLM" Z.ai's). */
  maker?: string;
};

/** How hard the model thinks before it answers: a level to choose beside the model. */
export type ChatEffort = {
  id: string;
  label: string;
  /** On the composer's chip, after the model: "High". Defaults to the label. */
  short?: string;
};

/** A question the model asks, with answers to tap: Claude Code's `AskUserQuestion`. */
export type ChatQuestion = {
  question: string;
  /** A word or two over it: "Auth method". */
  header?: string;
  options: {label: string; description?: string}[];
  /** Several answers may be chosen. */
  multiSelect?: boolean;
};

/** Answers keyed by question; several answers to one question are joined with ", ". */
export type QuestionAnswers = Record<string, string>;

/** One thing the long-press menu can do. */
/** What a rewind or a fork hands back to the chat: words and files to put in the box, to
 * edit and send again. Left out, a rewind to your own message puts its words back. */
export type Branched = {draft?: string; attachments?: Attachment[]} | void;

export type MessageAction = {icon: LucideIcon; label: string; onPress: () => void; danger?: boolean};

/** What the app lends the chat: things that need a native module, so the package needs
 * none. Leave one out and its button is not shown. */
export type ChatServices = {
  copy?: (text: string) => void;
  share?: (text: string) => void;
  /** A light tap, when the long-press menu opens. */
  haptic?: () => void;
  pickImages?: () => Promise<Attachment[]>;
  pickFiles?: () => Promise<Attachment[]>;
  takePhoto?: () => Promise<Attachment[]>;
  /** Open a message's picture full screen. */
  openImage?: (image: ChatImage) => void;
  /**
   * Pictures and files put INTO the text box: a screenshot tapped on the keyboard's
   * strip, a GIF from the keyboard, a pasted image. A plain TextInput refuses those, so
   * the app listens natively. Called with the composer's input (its ref's current value)
   * once it is shown; `add` stages what arrived; the return value stops listening.
   */
  receiveContent?: (input: unknown, add: (attachments: Attachment[]) => void) => () => void;
  /**
   * DICTATION: the mic in the text box. Start listening and report the words as they
   * come: [heard.partial] is the sentence under way (each one replaces the last), and
   * [heard.final] a finished sentence to keep. [heard.ended] says the listen is over,
   * with why when it failed. Resolves to a stop function once the mic is open; throw
   * (or reject) when it cannot open. `realtimeListen` makes one from a microphone and
   * a realtime transcriber; `chatkit-mic` lends the microphone on Android.
   */
  listen?: (heard: ListenEvents) => Promise<() => void>;
};

export type ListenEvents = {
  partial: (text: string) => void;
  /** A sentence finished (empty when it came to nothing: it still ends the sentence). */
  final: (text: string) => void;
  ended: (error?: string) => void;
  /** How loud it is right now, 0 to 1, about ten times a second: the waveform. Optional
   * for the app to call; without it the line stays flat. */
  level?: (loud: number) => void;
};

/**
 * Something the composer offers while typing: a slash command, a file to mention.
 * Tapping it puts [insert] in place of what is typed from [at] to the end, so a file
 * completes the `@` word the draft ends with and leaves the sentence before it alone.
 * With no [at] the whole draft is replaced (a slash command).
 */
export type Completion = {
  label: string;
  detail?: string;
  insert: string;
  /** Where in the draft the completed word starts. */
  at?: number;
  icon?: LucideIcon;
  /** Drawn in place of the icon: a face, for a person to tag. */
  avatar?: ReactNode;
};
