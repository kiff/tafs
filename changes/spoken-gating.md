- **Voice mode's server check:** a message or card answer marked `spoken: true` that would answer a question gating an
  action (a held call, a confirm, an approval, a sign-in, a drive) is refused with 409 `needs_your_phone`, and nothing
  is sent. Plain questions, new chats and typed words go as before. If the runs can't be read, the send is refused
  ([chat.md](docs/chat.md#spoken-sends)).
