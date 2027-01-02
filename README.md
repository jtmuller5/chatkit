# chatkit

A chat screen for React Native, in one package every app uses: the conversation, the
composer (attachments, the model chip, Send that becomes Stop), and the long-press message
menu. Decided 2026-12-03, so the chat is built once and not again in each app.

It began as the chat in the Flutter Gus app (`gus/app/lib/chat_view.dart`,
`message_actions.dart`), which is the design reference.

## Use it

```tsx
// Once, around the app: the app's colours, what it lends, its safe area.
<ChatProvider theme={theme} services={{copy, share, pickFiles}} insets={insets}>
  <App />
</ChatProvider>

// A chat. The app owns the data; this draws it and reports what the person did.
<ChatView
  items={items}                    // messages, and anything the app draws between them
  busy={chat.busy}                 // Send becomes Stop, the working line shows
  onSend={({text, attachments}) => api.send(id, text, attachments)}   // throw to put the words back
  onStop={() => api.stop(id)}
  models={models} model={chat.model} onModel={id => api.setModel(chatId, id)}
  onRewind={m => api.rewind(id, m.id)}   // each one optional: left out, it is not offered
  onFork={m => openChat(api.fork(id, m.id))}
  messageActions={m => ({actions: [{icon: Lightbulb, label: 'Save as idea', onPress: () => save(m)}]})}
/>
```

| Piece | What |
|---|---|
| `ChatProvider` | the theme (`ChatTheme`), the services, the safe area; draws the overlays on the Mac |
| `ChatView` | the whole screen under the app's header |
| `Composer`, `MessageBubble`, `MessageMenu`, `ModelPicker`, `Sheet`, `Markdown` | its parts, for a screen that needs only some |
| `StepGroupTile`, `StepActivity`, `StepPanel`, `StepSheet`, `StepTile` | a turn's trail of tool calls and thoughts (below) |
| `WorkingBorder` | the highlight that runs round the composer while a turn runs; the composer already wears it |
| `gateway(baseUrl, app)`, `useGatewayChat` | the LLM gateway (`~/projects/gateway`): the model list, and a reply streamed from any model, for an app with no server of its own in between. Pictures and files sent from the composer go with the message (0.6.0): `messageContent` makes them OpenAI `image_url` and `file` parts, read with `readAttachment` (XMLHttpRequest + FileReader, no native module) or the app's own `read`; the gateway gives Claude the files to Read and a model server the pictures and text files |

### What the app lends (`ChatServices`)

The package has no native modules, so it builds wherever React Native does (the Mac
included). Anything that needs one is lent by the app, and a button whose service is
missing is not shown: `copy`, `share`, `haptic`, `pickImages`, `pickFiles`, `takePhoto`,
`openImage`.

`receiveContent(input, add)` is for what is put INTO the text box: a screenshot tapped on
the keyboard's strip, a GIF, a pasted picture. React Native's TextInput refuses those, so
the app listens on the native view (Android: `ViewCompat.setOnReceiveContentListener` on
the input) and calls `add` with what arrived; it returns how to stop.

### Thinking: `efforts`, `effort`, `onEffort`

Give the levels (`[{id: '', label: 'Default', short: ''}, {id: 'high', label: 'High'}]`)
and the model sheet gets a Thinking row of chips above the models; the level's short name
follows the model on the chip ("Opus · High"). Picking a level leaves the sheet open.

### The makers' marks: `ModelLogo`

The model chip and every row of the model sheet show the mark of the company behind the
model: Claude, Gemini, GPT, Qwen, GLM (Z.ai), DeepSeek, Mistral, Kimi. The maker is read
from the model's id and label (`modelMaker`), so the gateway's list needs nothing new; a
model can name it outright with `maker`. A model nothing names gets no mark. The SVGs are
LobeHub's (MIT), copied into `src/logos.ts` by `scripts/logos.js`.

### Questions from the model: `QuestionCard`

Claude Code's `AskUserQuestion` (one to four questions, options to tap, some taking
several answers, and Other for typed words), drawn as a card in the conversation. One
question with one answer is sent on the tap; anything more waits for Send answers.
`answered` draws it read-only afterwards.

```tsx
const qs = questionsFrom(step);           // null unless the step is an AskUserQuestion call
{kind: 'custom', key: `q-${step.id}`, render: () => (
  <QuestionCard questions={qs} answered={answers} onAnswer={a => api.send(id, answerText(qs, a))} />
)}
```

`claude -p` has the tool switched off ("AskUserQuestion is disabled for this session"), so
an app whose server runs `-p` needs its own way to get the question out of the turn.
Party and Loopland give each turn an `ask_user` MCP tool that takes the same input and
ends the turn; the server keeps the questions on the reply (`questions`, then `answers`),
and an answer is sent with `answer_to` (Party `server/party_server/ask_mcp.py`, Loopland
`server/core/ask_tool.py`).

### The model list: `useModelList(gatewayUrl, include?)`

One list of models for every app: the LLM gateway's (`GET /models`), so a model added
there shows in every picker. Claude, Codex and Gemini on your plans, the local servers and
the roles, under headings people read and in that order (`PROVIDER_GROUPS`). Read once for
the whole app and again every five minutes. `include` leaves out a kind this app cannot
run. Pass the result as `models` to `ChatView`.

### The long-press menu

Holding a message dims the page, lifts the message where it sat, and shows quick icons
above it and the actions under it (Samsung Messages' menu). Copy, Select text and Share
are built in; `messageActions` adds the app's own (save as a note).

**Rewind and fork are toggles**: give `onRewind` or `onFork` and "Rewind to here" or "Fork
from here" joins the menu; leave it out and it is not there. Each asks first in a sheet
saying what it does. Neither runs while a turn does ("Stop the running turn before…").
`canBranch(m)` leaves out messages the server cannot cut at (failed ones are left out
anyway). Cutting at your own message cuts before it, so it can be edited and resent: the
handler can return `{draft, attachments}` to put in the box, and a rewind that returns
nothing puts the message's own words there. A handler that throws shows "Could not
rewind this chat: …" above the box. The server does the cutting; the chat only asks.

### The mic in the box: `services.listen`, `realtimeListen`, `chatkit-mic`

Lend `listen` and a mic sits inside the text box. A tap turns the composer into a recorder
(0.15.0, after the Claude app's): the words show in grey as they are heard, over a row of
X, the waveform, Stop and Send.

- **Stop** waits for the last words and puts it all into the box, to be edited.
- **Send** waits for them too (1.5 s at most) and sends it, with what the box held.
- **X** throws the words away at any point; the box is as it was.

It listens until one of those, whatever else happens: scrolling the chat, a long-press menu.
Leaving the page or going to the background keeps the words, as Stop does.

```ts
import {micListen} from 'chatkit-mic';          // the microphone, Android only
services.listen = micListen('ws://host:port/realtime');
```

`realtimeListen({url, mic})` is the general form: any `Microphone` (16 kHz mono PCM as
base64 chunks) streamed to a transcriber speaking OpenAI's realtime transcription events
(`session.update`, `input_audio_buffer.append`, partial `...transcription.text`, final
`...transcription.completed`, `session.finish`). It does not stop at a pause.

`chatkit-mic` (in `mic/`) is the one native piece, kept out of chatkit so chatkit still
builds everywhere: a Java module recording with `AudioRecord`, the permission asked on
first use. Where it is missing (the Mac, iOS) `micListen` is undefined and there is no mic.
The screen stays on while it records (1.3.1): a screen that times out would put the app in
the background and end the listen. The power button still does.

### Sending and the keyboard (0.11.3)

- A new row glides in. The list does the gliding (`maintainVisibleContentPosition`), and
  ChatView scrolls only once the list is at rest. A streamed reply is followed to its end
  until the person drags the list.
- When the keyboard closes, the chat moves down with it. Android resizes the window in one
  frame, so `ChatkitKeyboard` (in `chatkit-mic`) holds the composer above the keyboard on
  every frame of the slide. It needs Android 11 and no setup. An app without `chatkit-mic`
  gets the jump.

### When a message was sent: `at` (0.12.0)

Give a message `at` (unix seconds). Pulling the chat to the left slides every row over and
shows each message's time at the right edge, with the day over the time when the message is
not from today. A tall message repeats its time down its side. Letting go slides the rows back. A chat where no message has `at` does not
move.

### Copying code (0.16.0)

Inline code in a reply opens a sheet with Copy code (and Share when the app lends it) when
tapped. A fenced code block has a copy icon at its top right, and its whole body opens the
same sheet; what is copied is the code alone, without the fences. An app that lends neither
`copy` nor `share` sees no icon, and the code stays plain text.

### Back to what you asked (0.14.0)

Scrolled up, "Previous message" sits over the top of the chat. A tap goes to the person's own
message above what is on screen, and the next tap to the one before it. There is nothing to set up.

### Attaching pictures (0.13.0, chatkit-mic 1.3.0)

```tsx
import {pickPhotos, smallerPhoto} from 'chatkit-mic';   // Android only
services={{pickImages: pickPhotos, ...}}
const small = await smallerPhoto(attachment);           // at most 2000 px, for sending
```

`pickPhotos` opens Android's own photo picker (a file browser before Android 13) and answers
with where the pictures are and a `thumb` of each, reading no photo, so they show as soon as it closes. A picker
that resizes first keeps the person waiting on every photo. An app that wants smaller uploads
calls `smallerPhoto` when a picture is staged, and again when sending, which waits for the same
work. GIFs and pictures already small enough are left alone.

The sheet's slide starts once Android has put it on screen, and choosing a picker drops the
sheet at once: native animations stop while another app is in front.

### GIFs (chatkit-mic 1.2.0)

A GIF plays wherever the app draws a picture with React Native's `Image`: in a message, in
the composer, under a step, and in the app's own viewer. On Android that needs a decoder
React Native leaves out, so `chatkit-mic` brings it. An app without `chatkit-mic` shows the
first frame.

### Links (0.11.2, in questions since 0.12.2)

An address written with its scheme (`https://…`, `http://100.64.0.1:3000`) is a link, in a
reply, in the person's own message, and in a question card's question and descriptions. Tapping a link opens it, and holding a link opens the
message's menu. `README.md` and `www.example.com` stay plain text, and so does an address in code.
`LinkedText` and `markdownParser` are exported, for the app's own text.

### What keeps it fast (0.10.0)

- Typing and dictating redraw the composer only: the conversation (`Feed`) is memoized,
  and every handler it gets is stable.
- A message is redrawn only when what it shows changes (`sameMessage`), so an app that
  polls and hands over fresh objects for the same words costs nothing.
- Markdown gets one shared parser and stable props: the library otherwise builds a parser
  and rebuilds every style on each render. A long reply is drawn in blocks
  (`markdownBlocks`), so a streamed reply parses only the block still growing.
- The list draws the newest screenful first and the rest in small batches.
- The working border moves 25 times a second, and not at all in the background.

Pass `ChatProvider` the same `theme` and `services` objects from render to render: a new
one redraws every message.

### Several voices: `author` (0.11.0)

In a chat with more than one other party (a team of agents, a checker beside them), give
each reply an `author`: `{name, color, avatar, avatarKey, tag, alert}`. The name and the
face go over the message, `tag` at the end of that line ("Result"), and `alert` marks a
warning with a bar down its side. `avatar` is a node of the app's own; change `avatarKey`
when its picture changes, since that is what decides whether the message is drawn again.
The person's own messages stay bubbles on the right. A completion takes an `avatar` too,
for tagging somebody with `@`.

### Whether it thinks: `modelThinking`

`modelThinking={true|false}` draws a brain after the model's name on the chip, struck through for off, in place of
words such as "thinking low" that a narrow chip cut short (0.17.0). Leave it out for a model with no such choice.

### Pictures in a reply

A reply shows a picture two ways: the app gives `images` on the message (thumbnails over
the text), or the text itself carries one as Markdown, `![sheet](http://…/sheet.jpg)`
(http, https or a data address; a path on some machine is not a picture the phone can
fetch). Since 0.18.0 a picture in the text opens full screen on a tap when the app lends
`openImage`, and a reply is drawn without a line that is only Claude Code's note about a
picture it read (`[Image: original 2560x960, displayed at 2000x750. Multiply coordinates
by 1.28 to map to original image.]`), which a local model may copy into its answer
(`withoutImageNotes`).

### While typing: `completions`, `onDraftChange`

`completions(draft)` returns what to offer. A completion with no `at` replaces the whole
draft (a slash command); with `at` it replaces the draft from there to its end, so a file
completes the `@` word the draft ends with. An app that asks its server for them listens
to `onDraftChange` and hands a new `completions` when the answer arrives.

### What is remembered: `chatKey`

Give the chat's id as `chatKey` and, while the app runs, the chat keeps what was typed
and not sent, and keeps a message that FAILED to send in the list, marked "Not sent"
with Retry and Delete (`ChatMessage.sendError`). Without a key a failed send goes back in
the box, as before. `initialDraft` and `initialAttachments` open a chat with a message
ready to edit (after a rewind).

### The steps of a turn

```tsx
// Between two messages: one row for the whole turn, and every step on a tap.
{kind: 'custom', key: `g-${steps[0].id}`, render: () => (
  <StepGroupTile steps={steps} running={false} endedAt={reply.at} onPress={() => setOpen(steps)} />
)}
// Under the newest message while the turn runs.
working={<><StepGroupTile steps={live} running onPress={...} /><StepActivity step={live.at(-1)} showThinking={show} /></>}
<StepSheet steps={open} openSteps={openIds} onClose={() => setOpen(null)} />
// On a wide screen, beside the chat instead: <StepPanel steps={group} onClose={...} scroll />
```

The app maps its server's rows to `ChatStep` and owns the fetching; nothing here does.

## Put a new version into an app

```bash
npm test && npx tsc --noEmit
scripts/install-into.sh ~/projects/loopland/app ~/projects/party/app
```

The app keeps a tarball in its own `vendor/` folder (not a link here, not a git address),
so it builds anywhere its repo is copied to and stays on the version it was tested with.
An app's Jest config needs `chatkit(-mic)?` in `transformIgnorePatterns`. The script
installs both packages.

## Rules

- **No native dependency, and no `Modal` on the Mac.** React Native's Modal takes a Mac
  app down when it opens; `Layer` is a Modal on a phone and a portal on the Mac.
- **Platform files share an extension.** Metro tries every `.ts` before any `.tsx`, so a
  `.macos.tsx` beside a `.ts` is never picked.
- **The app owns the data.** `ChatView` has no fetches in it. An app that polls its server
  and one that streams from the gateway use the same screen.
- **Nothing overflows.** Every text in a row is cut with an ellipsis; chips wrap.

## Who uses it

Party, Gus and Muller (each with the mic since 0.10.0); Loopland, retired into Party,
stays on 0.9.7.
