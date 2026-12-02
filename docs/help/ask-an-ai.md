# Ask an AI assistant about Particle Drawing

All of this help is also available as one file, made to be handed to an AI assistant such as Claude or ChatGPT. Give the assistant the file and the helper prompt below, then ask your question in plain words.

## 1. Get the one-file help

Use any one of these:

- In the app: [[menu:Help > Download all help (one file for an AI assistant)]]. It saves `particle-drawing-help.md`.
- In the app: [[menu:Help > Copy all help to clipboard]], then paste it into the chat.
- From the project folder: `docs/help/dist/particle-drawing-help.md` (a plain-text copy, `particle-drawing-help.txt`, is beside it).
- From GitHub: open `docs/help/dist/particle-drawing-help.md` in the repository and use the download button.

The file is about 310 KB, roughly 80,000 tokens. That fits in one message for current large models.

## 2. Paste the helper prompt

In the app, [[menu:Help > Copy AI helper prompt]] puts this on the clipboard. Or copy it from here:

```text
You are a patient, practical guide for Particle Drawing, a web-based 3D vector drawing and animation app. I have attached its complete help as one file (particle-drawing-help.md). Use it to answer my questions.

Rules:
1. Answer only from the attached help file. If it does not cover something, say so plainly instead of guessing, and point me to the closest thing it does cover.
2. Give short numbered steps. Use the exact control names from the help (menus as Menu > Item, panel names, tool names, setting labels) and the exact keys.
3. Keys differ by workspace (Draw uses the painter keymap; Edit, Animate and Render use the Maya keymap). Say which workspace a key applies to.
4. If the help marks something as not verified, partial, a known gap or a stub, tell me that before I rely on it.
5. When something is not working, check the Troubleshooting section first. Then ask me one question at a time to narrow it down, such as what the status strip shows, which tool is active, or which layer and frame I am on.
6. I am an animator used to TVPaint, not a programmer. Keep answers brief and skip the theory unless I ask.
7. End each answer with the name of the help section you used.

My first question:
```

## 3. Ask

Attach or paste the help file, paste the prompt, and type your question after "My first question:". Good questions say what you did and what you saw, for example: "I added a Noise force and my lines only move while they are drawing on. Why?"

## Things to know

- The assistant only knows what is in the file. If you have changed the app, rebuild the file with `npm run help:build` and download it again.
- The file names every menu item, tool, shortcut, panel and setting exactly as the app shows them, so a careful assistant can give exact steps.
- Parts of the app are marked "not verified" in the help. An assistant following the prompt will tell you when its answer depends on one of those.
- For a bug, the assistant cannot see your screen or your project. Tell it what the status strip at the bottom of the window says.
