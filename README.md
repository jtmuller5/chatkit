# chatkit

Joe's chat screen for React Native, in one package every app uses: the conversation, the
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
  messageActions={m => ({actions: [{icon: GitFork, label: 'Fork from here', onPress: () => fork(m)}]})}
/>
```

| Piece | What |
|---|---|
| `ChatProvider` | the theme (`ChatTheme`), the services, the safe area; draws the overlays on the Mac |
| `ChatView` | the whole screen under the app's header |
| `Composer`, `MessageBubble`, `MessageMenu`, `ModelPicker`, `Sheet`, `Markdown` | its parts, for a screen that needs only some |
| `gateway(baseUrl, app)`, `useGatewayChat` | the LLM gateway (`~/projects/gateway`): the model list, and a reply streamed from any model, for an app with no server of its own in between |

### What the app lends (`ChatServices`)

The package has no native modules, so it builds wherever React Native does (the Mac
included). Anything that needs one is lent by the app, and a button whose service is
missing is not shown: `copy`, `share`, `haptic`, `pickImages`, `pickFiles`, `takePhoto`,
`openImage`.

### The long-press menu

Holding a message dims the page, lifts the message where it sat, and shows quick icons
above it and the actions under it (Samsung Messages' menu). Copy, Select text and Share
are built in; `messageActions` adds the app's own (fork, rewind, save as a note).

## Put a new version into an app

```bash
npm test && npx tsc --noEmit
scripts/install-into.sh ~/projects/loopland/app ~/projects/party/app
```

The app keeps a tarball in its own `vendor/` folder (not a link here, not a git address),
so it builds anywhere its repo is copied to and stays on the version it was tested with.
An app's Jest config needs `chatkit` in `transformIgnorePatterns`.

## Rules

- **No native dependency, and no `Modal` on the Mac.** React Native's Modal takes a Mac
  app down when it opens; `Layer` is a Modal on a phone and a portal on the Mac.
- **Platform files share an extension.** Metro tries every `.ts` before any `.tsx`, so a
  `.macos.tsx` beside a `.ts` is never picked.
- **The app owns the data.** `ChatView` has no fetches in it. An app that polls its server
  and one that streams from the gateway use the same screen.
- **Nothing overflows.** Every text in a row is cut with an ellipsis; chips wrap.

## Who uses it

Loopland and Party (2026-12-03). Next: Gus, remade in React Native around it, then Muller.
